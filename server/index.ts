// Сервер доски: REST для списка досок и Socket.IO для совместной работы.
import express from 'express';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Server, type Socket } from 'socket.io';
import type {
  Ack,
  BoardElement,
  BoardSnapshot,
  ChatMessage,
  ElementPatch,
  JoinPayload,
  JoinResult,
  Participant,
  RoomsAction,
  TimerAction,
  VoteSettings,
  VoteView,
} from '../shared/types.ts';
import { ROOM_COLORS, USER_COLORS, roomLetter } from '../shared/palette.ts';
import {
  MAX_CHAT,
  createBoard,
  deleteBoard,
  flushAll,
  getBoard,
  listBoards,
  loadAll,
  touch,
  type StoredBoard,
} from './store.ts';
import { ERR_USER_KEY } from '../shared/types.ts';
import { clampStr, isId, newId, num, shuffle } from './util.ts';
import { hasVoteText, isVoteTarget, normalizeVoteSettings } from '../shared/vote.ts';
import { ART_KINDS } from '../shared/art.ts';
import { center, hasPoint, isOnce, questionAt, questionOf } from '../shared/once.ts';
import { normalizeUrl } from '../shared/link.ts';
import { anonymousName } from './names.ts';

const PORT = Number(process.env.PORT || 3001);
const PROD = process.env.NODE_ENV === 'production';
const MAX_ELEMENTS = 5000;
const MAX_PARTICIPANTS = 300;

/** Участник доски по id из запроса — только свои ключи объекта. */
function personOf(b: StoredBoard, id: unknown): Participant | undefined {
  return isId(id) && Object.hasOwn(b.participants, id) ? b.participants[id] : undefined;
}

loadAll();

const app = express();
app.use(express.json({ limit: '1mb' }));

// Проверка хостинга: сервер запущен и отвечает.
app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

// Только доски, которые этот браузер уже знает: общий список всех досок не отдаём никому.
app.get('/api/boards', (req, res) => {
  const ids = new Set(String(req.query.ids || '').split(',').filter(isId).slice(0, 200));
  res.json(listBoards().filter((b) => ids.has(b.id)));
});

app.post('/api/boards', (req, res) => {
  const title = clampStr(req.body?.title, 120).trim() || 'Ретроспектива';
  const t = req.body?.template;
  const template = t === 'blank' || t === 'retro2' || t === 'quest' ? t : 'retro';
  const b = createBoard(title, template, req.body?.requireName !== false);
  res.json({ id: b.id, hostKey: b.hostKey });
});

app.get('/api/boards/:id', (req, res) => {
  const b = getBoard(req.params.id);
  if (!b) return res.status(404).json({ error: 'Доска не найдена' });
  const online = Object.values(b.participants)
    .filter((p) => p.online)
    .map((p) => ({ name: p.name, color: p.color }));
  res.json({ id: b.id, title: b.title, online, requireName: b.requireName });
});

app.delete('/api/boards/:id', (req, res) => {
  const b = getBoard(req.params.id);
  if (!b) return res.status(404).json({ error: 'Доска не найдена' });
  if (req.get('x-host-key') !== b.hostKey) return res.status(403).json({ error: 'Удалить может только фасилитатор' });
  io.to(roomOf(b.id)).emit('board:deleted');
  deleteBoard(b.id);
  res.json({ ok: true });
});

app.get('/api/config', (_req, res) => {
  const iceServers: { urls: string | string[]; username?: string; credential?: string }[] = [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  ];
  if (process.env.TURN_URL) {
    iceServers.push({ urls: process.env.TURN_URL.split(','), username: process.env.TURN_USER, credential: process.env.TURN_PASS });
  }
  res.json({ iceServers });
});

if (PROD) {
  const dist = join(process.cwd(), 'dist');
  if (existsSync(dist)) {
    app.use(express.static(dist, { index: false, maxAge: '1h' }));
    app.get(/^\/(?!api|socket\.io).*/, (_req, res) => res.sendFile(join(dist, 'index.html')));
  }
}

const http = createServer(app);
const io = new Server(http, {
  cors: PROD ? undefined : { origin: true },
  maxHttpBufferSize: 2e6,
  pingInterval: 10000,
  pingTimeout: 15000,
});

// ───────────────────────── учёт подключений ─────────────────────────

interface SocketData {
  boardId?: string;
  userId?: string;
  rtc?: string | null;
}
type S = Socket<any, any, any, SocketData>;

/** boardId → сокеты доски */
const boardSockets = new Map<string, Set<S>>();

const roomOf = (boardId: string) => `b:${boardId}`;

function socketsOf(boardId: string): Set<S> {
  let s = boardSockets.get(boardId);
  if (!s) boardSockets.set(boardId, (s = new Set()));
  return s;
}

function userSockets(boardId: string, userId: string): S[] {
  return [...socketsOf(boardId)].filter((s) => s.data.userId === userId);
}

// ───────────────────────── представления ─────────────────────────

function voteView(b: StoredBoard, userId: string): VoteView | null {
  const v = b.vote;
  if (!v) return null;
  const showTotals = v.status === 'ended' || !v.settings.hideResults;
  let totals: Record<string, number> | null = null;
  if (showTotals) {
    totals = {};
    for (const per of Object.values(v.votes)) {
      for (const [el, n] of Object.entries(per)) totals[el] = (totals[el] || 0) + n;
    }
  }
  const voters = Object.values(v.votes).filter((per) => Object.values(per).some((n) => n > 0)).length;
  // Отдали все голоса — считаем только голоса за то, что ещё есть на доске.
  const done = Object.values(v.votes).filter(
    (per) => Object.entries(per).reduce((s, [id, n]) => s + (Object.hasOwn(b.elements, id) ? n : 0), 0) >= v.settings.votesPerUser,
  ).length;
  return {
    id: v.id,
    status: v.status,
    settings: v.settings,
    startedAt: v.startedAt,
    endedAt: v.endedAt,
    endsAt: v.endsAt ?? null,
    mine: { ...(v.votes[userId] || {}) },
    totals,
    voters,
    done,
  };
}

function canSeeChat(b: StoredBoard, p: Participant, m: ChatMessage): boolean {
  if (m.roomId === null) return true;
  if (p.isHost) return true;
  if (p.roomId === m.roomId) return true;
  return b.rooms.rooms.some((r) => r.id === m.roomId && r.memberIds.includes(p.id));
}

function snapshot(b: StoredBoard, p: Participant): BoardSnapshot {
  return {
    id: b.id,
    title: b.title,
    blinking: b.blinking,
    createdAt: b.createdAt,
    updatedAt: b.updatedAt,
    elements: b.elements,
    participants: b.participants,
    rooms: b.rooms,
    vote: voteView(b, p.id),
    timer: b.timer,
    chat: b.chat.filter((m) => canSeeChat(b, p, m)),
    serverNow: Date.now(),
  };
}

function emitParticipants(b: StoredBoard) {
  io.to(roomOf(b.id)).emit('participants', b.participants);
}

function emitRooms(b: StoredBoard) {
  io.to(roomOf(b.id)).emit('rooms', b.rooms, Date.now());
}

function emitVote(b: StoredBoard) {
  for (const s of socketsOf(b.id)) {
    if (s.data.userId) s.emit('vote', voteView(b, s.data.userId));
  }
}

function emitTimer(b: StoredBoard) {
  io.to(roomOf(b.id)).emit('timer', b.timer, Date.now());
}

function pushChat(b: StoredBoard, m: ChatMessage) {
  b.chat.push(m);
  if (b.chat.length > MAX_CHAT) b.chat.splice(0, b.chat.length - MAX_CHAT);
  for (const s of socketsOf(b.id)) {
    const p = s.data.userId ? b.participants[s.data.userId] : undefined;
    if (p && canSeeChat(b, p, m)) s.emit('chat', m);
  }
  touch(b);
}

// ───────────────────────── проверка элементов ─────────────────────────

const TYPES = new Set(['frame', 'sticky', 'text', 'shape', 'dot', 'dispenser', 'garland', 'art']);
const COLOR_RE = /^#[0-9A-Fa-f]{3,8}$/;
const NUM_KEYS = ['x', 'y', 'w', 'h', 'z', 'fontSize', 'fontWeight', 'radius', 'borderWidth', 'padding', 'timerMin'] as const;
const COLOR_KEYS = ['color', 'textColor', 'borderColor', 'stickyColor'] as const;
const OPTIONAL_KEYS = ['color', 'fontSize', 'fontWeight', 'radius', 'borderWidth', 'padding', 'textColor', 'borderColor', 'align', 'vAlign', 'link', 'blink'] as const;

function cleanFields(raw: any): Partial<BoardElement> {
  const out: Partial<BoardElement> = {};
  if (!raw || typeof raw !== 'object') return out;
  // Только собственные поля: унаследованные свойства объекта в доску не попадают.
  const src: Record<string, any> = Object.fromEntries(Object.entries(raw));
  // null у необязательного поля — «вернуть как было по умолчанию» (так приходит отмена правки).
  const reset = out as Record<string, unknown>;
  for (const k of [...OPTIONAL_KEYS]) if (src[k] === null) reset[k] = null;
  if (src.locked === null) out.locked = false;
  for (const k of NUM_KEYS) {
    if (!(k in src)) continue;
    const v = src[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    if (k === 'w' || k === 'h') out[k] = num(v, 4, 50000, 100);
    else if (k === 'x' || k === 'y') out[k] = num(v, -1e6, 1e6, 0);
    else if (k === 'z') out[k] = num(v, -1e9, 1e9, 0);
    else out[k] = num(v, 0, 1000, 0);
  }
  for (const k of COLOR_KEYS) {
    if (k in src && typeof src[k] === 'string' && COLOR_RE.test(src[k])) out[k] = src[k];
  }
  if ('text' in src) out.text = clampStr(src.text, 5000);
  if ('placeholder' in src) out.placeholder = clampStr(src.placeholder, 200);
  if ('title' in src) out.title = clampStr(src.title, 200);
  if ('roomKey' in src) out.roomKey = clampStr(src.roomKey, 8);
  if ('align' in src && ['left', 'center', 'right'].includes(src.align)) out.align = src.align;
  if ('vAlign' in src && ['top', 'middle', 'bottom'].includes(src.vAlign)) out.vAlign = src.vAlign;
  if ('locked' in src && typeof src.locked === 'boolean') out.locked = src.locked;
  if ('link' in src && src.link !== null) {
    const link = normalizeUrl(src.link);
    if (link) out.link = link;
  }
  if ([0, 1, 2, 3].includes(src.blink)) out.blink = src.blink;
  if ((ART_KINDS as readonly string[]).includes(src.art)) out.art = src.art;
  if (src.spawn === 'sticky') out.spawn = 'sticky';
  if (src.look === 'row') out.look = 'row';
  if (typeof src.once === 'boolean') out.once = src.once;
  return out;
}

function canModify(p: Participant, el: BoardElement, fields: Partial<BoardElement>): boolean {
  if (p.isHost) return true;
  if (el.locked) return false;
  if (Object.hasOwn(fields, 'locked')) return false;
  if (el.type === 'frame' || el.type === 'dispenser') return false;
  if (el.type === 'dot') return el.authorId === p.id;
  return true;
}

/**
 * Кружок на вопрос, где можно поставить только один. Возвращает null, если ставить нельзя,
 * иначе — прежние кружки этого человека, которые новый заменяет.
 */
function claimDot(b: StoredBoard, p: Participant, dot: BoardElement, from: unknown): string[] | null {
  const src = isId(from) && Object.hasOwn(b.elements, from) ? b.elements[from] : undefined;
  const q = isOnce(src) ? questionOf(src, b.elements) : questionAt(center(dot), b.elements);
  if (!q) return [];
  if (!hasPoint(q.card, center(dot))) return null;
  dot.from = q.src.id;
  const prev = Object.values(b.elements).filter((e) => e.type === 'dot' && e.from === dot.from && e.authorId === dot.authorId);
  // Ведущий отменил удаление чужого кружка, а человек уже поставил новый — его выбор важнее.
  if (prev.length && dot.authorId !== p.id) return null;
  return prev.map((e) => e.id);
}

/** Участник двигает кружок: из карточки вопроса и в чужую карточку нельзя. */
function dotMayMove(b: StoredBoard, el: BoardElement, f: Partial<BoardElement>): boolean {
  const c = center({ ...el, ...f });
  const src = el.from && Object.hasOwn(b.elements, el.from) ? b.elements[el.from] : undefined;
  if (!isOnce(src)) return !questionAt(c, b.elements);
  const q = questionOf(src, b.elements);
  return !q || hasPoint(q.card, c);
}

// ───────────────────────── комнаты ─────────────────────────

function nextRoomName(b: StoredBoard): string {
  const used = new Set(b.rooms.rooms.map((r) => r.name));
  for (let i = 0; i < 52; i++) {
    const n = `Группа ${roomLetter(i)}`;
    if (!used.has(n)) return n;
  }
  return `Группа ${b.rooms.rooms.length + 1}`;
}

function makeRoom(b: StoredBoard, name?: string) {
  const i = b.rooms.rooms.length;
  const room = {
    id: newId(),
    name: clampStr(name, 60).trim() || nextRoomName(b),
    color: ROOM_COLORS[i % ROOM_COLORS.length],
    memberIds: [] as string[],
    areaId: null as string | null,
  };
  b.rooms.rooms.push(room);
  return room;
}

function unassign(b: StoredBoard, userId: string) {
  for (const r of b.rooms.rooms) r.memberIds = r.memberIds.filter((id) => id !== userId);
}

function moveAllToAssigned(b: StoredBoard) {
  for (const r of b.rooms.rooms) {
    for (const uid of r.memberIds) {
      const p = b.participants[uid];
      if (p) p.roomId = r.id;
    }
  }
}

function applyRoomsAction(b: StoredBoard, a: RoomsAction): string | null {
  const st = b.rooms;
  const room = 'roomId' in a && a.roomId ? st.rooms.find((r) => r.id === a.roomId) : undefined;
  switch (a.type) {
    case 'create':
      if (st.rooms.length >= 50) return 'Слишком много комнат';
      makeRoom(b, a.name);
      return null;
    case 'rename':
      if (!room) return 'Комната не найдена';
      room.name = clampStr(a.name, 60).trim() || room.name;
      return null;
    case 'delete':
      if (!room) return 'Комната не найдена';
      st.rooms = st.rooms.filter((r) => r.id !== room.id);
      for (const p of Object.values(b.participants)) if (p.roomId === room.id) p.roomId = null;
      return null;
    case 'assign': {
      if (!room) return 'Комната не найдена';
      const p = personOf(b, a.userId);
      if (!p) return 'Участник не найден';
      unassign(b, p.id);
      room.memberIds.push(p.id);
      // Уже в комнате — переводим сразу; в общей — только при автоперемещении.
      if (st.status === 'open' && !p.isHost && (p.roomId !== null || st.autoMove)) p.roomId = room.id;
      return null;
    }
    case 'unassign': {
      const p = personOf(b, a.userId);
      if (!p) return 'Участник не найден';
      unassign(b, p.id);
      if (p && p.roomId && !p.isHost) p.roomId = null;
      return null;
    }
    case 'distribute': {
      const count = Math.round(num(a.count, 1, 26, 2));
      while (st.rooms.length < count) makeRoom(b);
      const target = st.rooms.slice(0, count);
      for (const r of st.rooms) r.memberIds = [];
      const people = shuffle(Object.values(b.participants).filter((p) => p.online && !p.isHost));
      people.forEach((p, i) => target[i % count].memberIds.push(p.id));
      for (const p of Object.values(b.participants)) {
        if (p.isHost) continue;
        if (st.status === 'open') p.roomId = null;
      }
      if (st.status === 'open' && st.autoMove) moveAllToAssigned(b);
      return null;
    }
    case 'clearAssignments':
      for (const r of st.rooms) r.memberIds = [];
      return null;
    case 'setArea':
      if (!room) return 'Комната не найдена';
      room.areaId = isId(a.areaId) && Object.hasOwn(b.elements, a.areaId) ? a.areaId : null;
      return null;
    case 'options':
      if (typeof a.allowSelfSelect === 'boolean') st.allowSelfSelect = a.allowSelfSelect;
      if (typeof a.autoMove === 'boolean') st.autoMove = a.autoMove;
      if (typeof a.durationMin === 'number') st.durationMin = Math.round(num(a.durationMin, 1, 180, 13));
      return null;
    case 'open': {
      if (st.rooms.length === 0) return 'Сначала создайте комнаты';
      const minutes = Math.round(num(a.durationMin, 1, 180, st.durationMin));
      st.status = 'open';
      st.durationMin = minutes;
      st.openedAt = Date.now();
      st.endsAt = st.openedAt + minutes * 60_000;
      if (st.autoMove) moveAllToAssigned(b);
      return null;
    }
    case 'extend':
      if (st.status !== 'open' || !st.endsAt) return 'Комнаты не открыты';
      st.endsAt = Math.max(st.endsAt, Date.now()) + Math.round(num(a.minutes, 1, 60, 1)) * 60_000;
      return null;
    case 'close':
      st.status = 'idle';
      st.openedAt = null;
      st.endsAt = null;
      for (const p of Object.values(b.participants)) p.roomId = null;
      return null;
    case 'moveUser': {
      const p = personOf(b, a.userId);
      if (!p) return 'Участник не найден';
      if (a.roomId === null) {
        p.roomId = null;
        return null;
      }
      const r = st.rooms.find((x) => x.id === a.roomId);
      if (!r) return 'Комната не найдена';
      if (st.status !== 'open') return 'Сначала откройте комнаты';
      if (!r.memberIds.includes(p.id)) {
        unassign(b, p.id);
        r.memberIds.push(p.id);
      }
      p.roomId = r.id;
      return null;
    }
    case 'broadcast':
      return null;
    default:
      return 'Неизвестное действие';
  }
}

// ───────────────────────── таймер ─────────────────────────

function applyTimer(b: StoredBoard, a: TimerAction, by: string): string | null {
  const t = b.timer;
  const now = Date.now();
  switch (a.type) {
    case 'start': {
      const d = Math.round(num(a.durationMs, 1000, 6 * 3600_000, 300_000));
      b.timer = { status: 'running', durationMs: d, endsAt: now + d, remainingMs: d, by };
      return null;
    }
    case 'pause':
      if (t.status !== 'running' || !t.endsAt) return null;
      b.timer = { ...t, status: 'paused', remainingMs: Math.max(0, t.endsAt - now), endsAt: null };
      return null;
    case 'resume':
      if (t.status !== 'paused') return null;
      b.timer = { ...t, status: 'running', endsAt: now + t.remainingMs };
      return null;
    case 'reset':
      b.timer = { status: 'idle', durationMs: t.durationMs, endsAt: null, remainingMs: t.durationMs };
      return null;
    case 'add': {
      const ms = Math.round(num(a.ms, -3600_000, 3600_000, 60_000));
      if (t.status === 'running' && t.endsAt) b.timer = { ...t, endsAt: Math.max(now, t.endsAt + ms), durationMs: Math.max(1000, t.durationMs + ms) };
      else if (t.status === 'paused') b.timer = { ...t, remainingMs: Math.max(0, t.remainingMs + ms) };
      else {
        const d = Math.max(60_000, t.durationMs + ms);
        b.timer = { ...t, durationMs: d, remainingMs: d };
      }
      return null;
    }
    default:
      return 'Неизвестное действие';
  }
}

// ───────────────────────── голосование ─────────────────────────

function cleanVoteSettings(s: unknown, b: StoredBoard): VoteSettings {
  const v = normalizeVoteSettings(s, isId, (t) => clampStr(t, 120).trim());
  // Выбранные рамки и объекты — только те, что есть на доске.
  const exists = (id: string) => Object.hasOwn(b.elements, id);
  const frameIds = v.frameIds.filter(exists);
  const itemIds = v.itemIds.filter(exists);
  return normalizeVoteSettings({ ...v, frameIds, itemIds, scopeFrameId: undefined }, isId, (t) => clampStr(t, 120).trim());
}

/** Закончить голосование: вручную, по таймеру или когда истекло время. */
function endVote(b: StoredBoard) {
  const v = b.vote;
  if (!v || v.status !== 'active') return false;
  v.status = 'ended';
  v.endedAt = Date.now();
  v.endsAt = null;
  touch(b);
  emitVote(b);
  io.to(roomOf(b.id)).emit('vote:ended');
  return true;
}

// ───────────────────────── сокеты ─────────────────────────

function ok<T>(cb: unknown, data?: T) {
  if (typeof cb === 'function') (cb as (a: Ack<T>) => void)({ ok: true, data });
}
function fail(cb: unknown, error: string) {
  if (typeof cb === 'function') (cb as (a: Ack) => void)({ ok: false, error });
}

function rtcPeers(boardId: string, channel: string, except: S) {
  return [...socketsOf(boardId)].filter((s) => s !== except && s.data.rtc === channel);
}

function leaveRtc(s: S) {
  const { boardId, rtc } = s.data;
  if (!boardId || !rtc) return;
  for (const peer of rtcPeers(boardId, rtc, s)) peer.emit('rtc:peer-left', { socketId: s.id });
  s.data.rtc = null;
}

function refreshCallFlags(b: StoredBoard, userId: string) {
  const p = b.participants[userId];
  if (!p) return;
  const ss = userSockets(b.id, userId);
  p.inCall = ss.some((s) => !!s.data.rtc);
  if (!p.inCall) p.micOn = false;
}

/** Освобождает место: убирает самого давнего участника не в сети, без комнаты и не ведущего. */
function evictOne(b: StoredBoard): boolean {
  const inRooms = new Set(b.rooms.rooms.flatMap((r) => r.memberIds));
  const victim = Object.values(b.participants)
    .filter((p) => !p.online && !p.isHost && !inRooms.has(p.id))
    .sort((x, y) => x.lastSeen - y.lastSeen)[0];
  if (!victim) return false;
  delete b.participants[victim.id];
  delete b.userKeys[victim.id];
  return true;
}

/** Кто сменил комнату — выходит из голосового канала прежней комнаты (клиент войдёт в новый сам). */
function enforceRtc(b: StoredBoard) {
  for (const s of socketsOf(b.id)) {
    const uid = s.data.userId;
    if (!s.data.rtc || !uid) continue;
    const p = personOf(b, uid);
    if (p && s.data.rtc === (p.roomId || 'main')) continue;
    leaveRtc(s);
    if (p) refreshCallFlags(b, p.id);
  }
}

// Голосование со временем заканчивается само. Доски без подключённых людей проверяем при входе.
function expireVote(b: StoredBoard) {
  const v = b.vote;
  if (v && v.status === 'active' && v.endsAt && Date.now() >= v.endsAt) endVote(b);
}
setInterval(() => {
  for (const id of boardSockets.keys()) {
    const b = getBoard(id);
    if (b) expireVote(b);
  }
}, 1000).unref();

io.on('connection', (socket: S) => {
  const ctx = (): { b: StoredBoard; p: Participant } | null => {
    const { boardId, userId } = socket.data;
    if (!boardId || !userId) return null;
    const b = getBoard(boardId);
    const p = b?.participants[userId];
    return b && p ? { b, p } : null;
  };

  socket.on('join', (raw: JoinPayload, cb: unknown) => {
    const boardId = raw?.boardId;
    const userId = raw?.userId;
    if (!isId(boardId) || !isId(userId)) return fail(cb, 'Неверные данные');
    const b = getBoard(boardId);
    if (!b) return fail(cb, 'Доска не найдена');
    const typed = clampStr(raw.name, 40).trim();
    if (!typed && b.requireName) return fail(cb, 'Введите имя');
    const color = typeof raw.color === 'string' && COLOR_RE.test(raw.color) ? raw.color : USER_COLORS[0];

    if (socket.data.boardId) {
      leaveRtc(socket);
      socketsOf(socket.data.boardId).delete(socket);
      socket.leave(roomOf(socket.data.boardId));
    }

    const now = Date.now();
    const existing = personOf(b, userId);
    const known = Object.hasOwn(b.userKeys, userId) ? b.userKeys[userId] : undefined;
    // Чужой id без его секрета не принимаем: иначе можно войти под ведущим или под соседом.
    if (existing && known && raw.userKey !== known) return fail(cb, ERR_USER_KEY);
    if (!existing && Object.keys(b.participants).length >= MAX_PARTICIPANTS && !evictOne(b)) {
      return fail(cb, 'На доске слишком много участников');
    }
    // Без имени: вернувшийся остаётся под прежним именем, новичку даём свободное из списка.
    const name = typed || existing?.name || anonymousName(Object.values(b.participants).map((x) => x.name));
    const userKey = known || newId(24);
    // Старая версия страницы ключ не присылает и не хранит — не закрепляем за ней ключ,
    // иначе после обновления страницы человек стал бы новым участником.
    if (known || Object.hasOwn(raw, 'userKey')) b.userKeys[userId] = userKey;
    const byKey = raw.hostKey === b.hostKey && !b.hostRevoked[userId];
    const isHost = byKey || !!existing?.isHost;
    const p: Participant = existing
      ? { ...existing, name, color, online: true, isHost, lastSeen: now }
      : { id: userId, name, color, online: true, isHost, roomId: null, inCall: false, micOn: false, joinedAt: now, lastSeen: now };
    if (p.roomId && !b.rooms.rooms.some((r) => r.id === p.roomId)) p.roomId = null;
    if (b.rooms.status !== 'open') p.roomId = null;
    b.participants[userId] = p;

    socket.data.boardId = boardId;
    socket.data.userId = userId;
    socket.data.rtc = null;
    socketsOf(boardId).add(socket);
    socket.join(roomOf(boardId));
    refreshCallFlags(b, userId);
    touch(b);

    expireVote(b);
    const res: JoinResult = { me: p, board: snapshot(b, p), userKey };
    ok(cb, res);
    emitParticipants(b);
  });

  socket.on('profile', (raw: { name?: string; color?: string }, cb: unknown) => {
    const c = ctx();
    if (!c) return fail(cb, 'Нет подключения к доске');
    const name = clampStr(raw?.name, 40).trim();
    if (name) c.p.name = name;
    if (typeof raw?.color === 'string' && COLOR_RE.test(raw.color)) c.p.color = raw.color;
    touch(c.b);
    emitParticipants(c.b);
    ok(cb);
  });

  // ── элементы ──
  socket.on('el:add', (raw: { elements?: unknown[] }, cb: unknown) => {
    const c = ctx();
    if (!c) return fail(cb, 'Нет подключения к доске');
    const list = Array.isArray(raw?.elements) ? raw.elements.slice(0, 500) : [];
    // Кружки — последними: карточка, на которой они стоят, могла вернуться той же операцией.
    list.sort((a: any, z: any) => Number(a?.type === 'dot') - Number(z?.type === 'dot'));
    const added: BoardElement[] = [];
    const replaced: string[] = [];
    const refused: string[] = [];
    for (const r of list as any[]) {
      if (!isId(r?.id) || Object.hasOwn(c.b.elements, r.id) || !TYPES.has(r?.type)) continue;
      if (Object.keys(c.b.elements).length >= MAX_ELEMENTS) break;
      if (!c.p.isHost && (r.type === 'frame' || r.type === 'dispenser')) continue;
      const f = cleanFields(r);
      if (r.type === 'art' && !f.art) continue;
      if (!c.p.isHost) f.locked = false;
      // Ведущий, отменяя удаление, возвращает элемент прежнему автору.
      const authorId = c.p.isHost && personOf(c.b, r.authorId) ? (r.authorId as string) : c.p.id;
      const el: BoardElement = {
        x: 0, y: 0, w: 100, h: 100, z: 0, ...f, id: r.id, type: r.type, authorId, updatedAt: Date.now(),
      };
      if (el.type === 'dot') {
        const prev = claimDot(c.b, c.p, el, r.from);
        if (!prev) {
          refused.push(el.id);
          continue;
        }
        for (const id of prev) delete c.b.elements[id];
        replaced.push(...prev);
      }
      c.b.elements[el.id] = el;
      added.push(el);
    }
    if (refused.length || replaced.length) socket.emit('el:delete', [...refused, ...replaced]);
    if (replaced.length) socket.to(roomOf(c.b.id)).emit('el:delete', replaced);
    if (added.length) {
      // Два кружка одного человека в одной операции: остаётся последний.
      socket.to(roomOf(c.b.id)).emit('el:add', added.filter((e) => Object.hasOwn(c.b.elements, e.id)));
      touch(c.b);
    }
    ok(cb, added.length);
  });

  socket.on('el:update', (raw: { patches?: unknown[] }) => {
    const c = ctx();
    if (!c) return;
    const list = Array.isArray(raw?.patches) ? raw.patches.slice(0, 1000) : [];
    const applied: ElementPatch[] = [];
    const rejected: BoardElement[] = [];
    for (const r of list as any[]) {
      const el = isId(r?.id) && Object.hasOwn(c.b.elements, r.id) ? c.b.elements[r.id] : undefined;
      if (!el) continue;
      const f = cleanFields(r);
      if (!canModify(c.p, el, f) || (el.type === 'dot' && !c.p.isHost && ('x' in f || 'y' in f) && !dotMayMove(c.b, el, f))) {
        rejected.push(el);
        continue;
      }
      Object.assign(el, f, { updatedAt: Date.now() });
      applied.push({ ...f, id: el.id });
    }
    if (applied.length) {
      socket.to(roomOf(c.b.id)).emit('el:update', applied);
      touch(c.b);
    }
    // Отклонённые правки откатываем у автора.
    if (rejected.length) socket.emit('el:replace', rejected);
  });

  socket.on('el:delete', (raw: { ids?: unknown[] }) => {
    const c = ctx();
    if (!c) return;
    const ids = Array.isArray(raw?.ids) ? raw.ids.slice(0, 2000) : [];
    const removed: string[] = [];
    const rejected: BoardElement[] = [];
    for (const id of ids) {
      const el = isId(id) && Object.hasOwn(c.b.elements, id) ? c.b.elements[id] : undefined;
      if (!el) continue;
      if (!canModify(c.p, el, {})) {
        rejected.push(el);
        continue;
      }
      delete c.b.elements[el.id];
      removed.push(el.id);
    }
    if (removed.length) {
      socket.to(roomOf(c.b.id)).emit('el:delete', removed);
      // Комнаты, привязанные к удалённой области, теряют привязку.
      let roomsChanged = false;
      for (const r of c.b.rooms.rooms) {
        if (r.areaId && removed.includes(r.areaId)) {
          r.areaId = null;
          roomsChanged = true;
        }
      }
      if (roomsChanged) emitRooms(c.b);
      // Голоса за удалённые стикеры возвращаются людям.
      const v = c.b.vote;
      if (v) {
        let changed = false;
        for (const per of Object.values(v.votes)) {
          for (const id of removed) {
            if (Object.hasOwn(per, id)) {
              delete per[id];
              changed = true;
            }
          }
        }
        if (changed) emitVote(c.b);
      }
      touch(c.b);
    }
    if (rejected.length) socket.emit('el:add', rejected);
  });

  socket.on('cursor', (raw: { x?: number; y?: number } | null) => {
    const c = ctx();
    if (!c) return;
    if (raw === null) {
      socket.volatile.to(roomOf(c.b.id)).emit('cursor', { userId: c.p.id, x: null, y: null });
      return;
    }
    const x = num(raw?.x, -1e6, 1e6, 0);
    const y = num(raw?.y, -1e6, 1e6, 0);
    socket.volatile.to(roomOf(c.b.id)).emit('cursor', { userId: c.p.id, x, y });
  });

  socket.on('board:rename', (raw: { title?: string }, cb: unknown) => {
    const c = ctx();
    if (!c) return fail(cb, 'Нет подключения к доске');
    if (!c.p.isHost) return fail(cb, 'Переименовать может только фасилитатор');
    const title = clampStr(raw?.title, 120).trim();
    if (!title) return fail(cb, 'Название не может быть пустым');
    c.b.title = title;
    touch(c.b);
    io.to(roomOf(c.b.id)).emit('board:meta', { title });
    ok(cb);
  });

  socket.on('board:blinking', (raw: { on?: boolean }, cb: unknown) => {
    const c = ctx();
    if (!c) return fail(cb, 'Нет подключения к доске');
    if (!c.p.isHost) return fail(cb, 'Гирлянды включает фасилитатор');
    if (typeof raw?.on !== 'boolean') return fail(cb, 'Неверные данные');
    c.b.blinking = raw.on;
    touch(c.b);
    io.to(roomOf(c.b.id)).emit('board:blinking', raw.on);
    ok(cb);
  });

  socket.on('summon', (raw: { cx?: number; cy?: number; zoom?: number }) => {
    const c = ctx();
    if (!c || !c.p.isHost) return;
    socket.to(roomOf(c.b.id)).emit('summon', {
      cx: num(raw?.cx, -1e6, 1e6, 0),
      cy: num(raw?.cy, -1e6, 1e6, 0),
      zoom: num(raw?.zoom, 0.02, 4, 1),
      by: c.p.name,
    });
  });

  socket.on('host:set', (raw: { userId?: string; isHost?: boolean }, cb: unknown) => {
    const c = ctx();
    if (!c) return fail(cb, 'Нет подключения к доске');
    if (!c.p.isHost) return fail(cb, 'Только для фасилитатора');
    const target = personOf(c.b, raw?.userId);
    if (!target) return fail(cb, 'Участник не найден');
    if (target.id === c.p.id && !raw.isHost) {
      const hosts = Object.values(c.b.participants).filter((p) => p.isHost);
      if (hosts.length <= 1) return fail(cb, 'Нельзя снять права с единственного фасилитатора');
    }
    target.isHost = !!raw.isHost;
    if (target.isHost) {
      unassign(c.b, target.id);
      delete c.b.hostRevoked[target.id];
    } else {
      c.b.hostRevoked[target.id] = true;
    }
    touch(c.b);
    emitParticipants(c.b);
    emitRooms(c.b);
    for (const s of userSockets(c.b.id, target.id)) s.emit('vote', voteView(c.b, target.id));
    ok(cb);
  });

  // ── чат ──
  socket.on('chat:send', (raw: { text?: string; roomId?: string | null }, cb: unknown) => {
    const c = ctx();
    if (!c) return fail(cb, 'Нет подключения к доске');
    const text = clampStr(raw?.text, 2000).trim();
    if (!text) return fail(cb, 'Пустое сообщение');
    let roomId: string | null = null;
    if (raw?.roomId) {
      if (raw.roomId !== c.p.roomId && !c.p.isHost) return fail(cb, 'Вы не в этой комнате');
      if (!c.b.rooms.rooms.some((r) => r.id === raw.roomId)) return fail(cb, 'Комната не найдена');
      roomId = raw.roomId;
    }
    pushChat(c.b, { id: newId(), roomId, authorId: c.p.id, authorName: c.p.name, color: c.p.color, text, ts: Date.now() });
    ok(cb);
  });

  // ── комнаты ──
  socket.on('rooms:action', (a: RoomsAction, cb: unknown) => {
    const c = ctx();
    if (!c) return fail(cb, 'Нет подключения к доске');
    if (!c.p.isHost) return fail(cb, 'Только фасилитатор управляет комнатами');
    if (!a || typeof a !== 'object' || typeof a.type !== 'string') return fail(cb, 'Неверное действие');
    const wasOpen = c.b.rooms.status === 'open';
    const err = applyRoomsAction(c.b, a);
    if (err) return fail(cb, err);
    if (a.type === 'broadcast') {
      const text = clampStr(a.text, 500).trim();
      if (!text) return fail(cb, 'Пустое сообщение');
      pushChat(c.b, { id: newId(), roomId: null, authorId: c.p.id, authorName: c.p.name, color: c.p.color, text, ts: Date.now(), kind: 'broadcast' });
      io.to(roomOf(c.b.id)).emit('rooms:broadcast', { text, by: c.p.name });
      return ok(cb);
    }
    enforceRtc(c.b);
    touch(c.b);
    emitRooms(c.b);
    emitParticipants(c.b);
    if (a.type === 'open' && !wasOpen) io.to(roomOf(c.b.id)).emit('rooms:opened');
    if (a.type === 'close' && wasOpen) io.to(roomOf(c.b.id)).emit('rooms:closed');
    ok(cb);
  });

  socket.on('rooms:enter', (raw: { roomId?: string | null }, cb: unknown) => {
    const c = ctx();
    if (!c) return fail(cb, 'Нет подключения к доске');
    const st = c.b.rooms;
    if (!raw?.roomId) {
      c.p.roomId = null;
    } else {
      const r = st.rooms.find((x) => x.id === raw.roomId);
      if (!r) return fail(cb, 'Комната не найдена');
      if (st.status !== 'open') return fail(cb, 'Комнаты ещё не открыты');
      const assigned = r.memberIds.includes(c.p.id);
      if (!assigned && !st.allowSelfSelect && !c.p.isHost) return fail(cb, 'Фасилитатор распределил вас в другую комнату');
      if (!assigned && !c.p.isHost) {
        unassign(c.b, c.p.id);
        r.memberIds.push(c.p.id);
      }
      c.p.roomId = r.id;
    }
    enforceRtc(c.b);
    touch(c.b);
    emitParticipants(c.b);
    emitRooms(c.b);
    // История чата комнаты для того, кто вошёл.
    if (c.p.roomId) {
      const roomId = c.p.roomId;
      socket.emit('chat:history', c.b.chat.filter((m) => m.roomId === roomId));
    }
    ok(cb);
  });

  // ── таймер ──
  socket.on('timer:action', (a: TimerAction, cb: unknown) => {
    const c = ctx();
    if (!c) return fail(cb, 'Нет подключения к доске');
    if (!c.p.isHost) return fail(cb, 'Таймером управляет фасилитатор');
    if (!a || typeof a !== 'object') return fail(cb, 'Неверное действие');
    const err = applyTimer(c.b, a, c.p.name);
    if (err) return fail(cb, err);
    touch(c.b);
    emitTimer(c.b);
    ok(cb);
  });

  // ── голосование ──
  socket.on('vote:start', (raw: VoteSettings, cb: unknown) => {
    const c = ctx();
    if (!c) return fail(cb, 'Нет подключения к доске');
    if (!c.p.isHost) return fail(cb, 'Голосование запускает фасилитатор');
    const settings = cleanVoteSettings(raw, c.b);
    const now = Date.now();
    c.b.vote = {
      id: newId(), status: 'active', settings, startedAt: now, endedAt: null,
      endsAt: settings.durationMin ? now + settings.durationMin * 60_000 : null, votes: {},
    };
    touch(c.b);
    emitVote(c.b);
    io.to(roomOf(c.b.id)).emit('vote:started', { by: c.p.name });
    ok(cb);
  });

  socket.on('vote:cast', (raw: { elementId?: string; delta?: number }, cb: unknown) => {
    const c = ctx();
    if (!c) return fail(cb, 'Нет подключения к доске');
    const v = c.b.vote;
    if (!v || v.status !== 'active') return fail(cb, 'Голосование не идёт');
    const id = raw?.elementId;
    if (!isId(id)) return fail(cb, 'Неверные данные');
    const mine = (v.votes[c.p.id] ||= {});
    const cur = Object.hasOwn(mine, id) ? mine[id] : 0;
    if (raw?.delta === -1) {
      // Забрать голос можно всегда — даже если стикер удалили или унесли из зоны.
      if (cur <= 0) return ok(cb);
      if (cur === 1) delete mine[id];
      else mine[id] = cur - 1;
    } else {
      const el = Object.hasOwn(c.b.elements, id) ? c.b.elements[id] : undefined;
      if (!el) return fail(cb, 'Этого уже нет на доске');
      if (!isVoteTarget(el, v.settings, c.b.elements)) return fail(cb, 'Этот объект не участвует в голосовании');
      if (!hasVoteText(el)) return fail(cb, 'Здесь пусто — сначала напишите текст');
      // Голоса за стикеры, которых больше нет, не считаются.
      const used = Object.entries(mine).reduce((s, [eid, n]) => s + (Object.hasOwn(c.b.elements, eid) ? n : 0), 0);
      if (used >= v.settings.votesPerUser) return fail(cb, 'Голоса закончились');
      if (cur >= 1 && !v.settings.allowMultiple) return fail(cb, 'За одну идею — один голос');
      mine[id] = cur + 1;
    }
    touch(c.b);
    emitVote(c.b);
    ok(cb);
  });

  socket.on('vote:end', (_raw: unknown, cb: unknown) => {
    const c = ctx();
    if (!c) return fail(cb, 'Нет подключения к доске');
    if (!c.p.isHost) return fail(cb, 'Только для фасилитатора');
    if (!endVote(c.b)) return fail(cb, 'Голосование не идёт');
    ok(cb);
  });

  socket.on('vote:extend', (raw: { minutes?: number }, cb: unknown) => {
    const c = ctx();
    if (!c) return fail(cb, 'Нет подключения к доске');
    if (!c.p.isHost) return fail(cb, 'Только для фасилитатора');
    const v = c.b.vote;
    if (!v || v.status !== 'active') return fail(cb, 'Голосование не идёт');
    const ms = Math.round(num(raw?.minutes, 1, 30, 1)) * 60_000;
    // Без ограничения — время появляется; с ограничением — добавляется к оставшемуся.
    v.endsAt = Math.max(v.endsAt ?? Date.now(), Date.now()) + ms;
    touch(c.b);
    emitVote(c.b);
    ok(cb);
  });

  socket.on('vote:clear', (_raw: unknown, cb: unknown) => {
    const c = ctx();
    if (!c) return fail(cb, 'Нет подключения к доске');
    if (!c.p.isHost) return fail(cb, 'Только для фасилитатора');
    c.b.vote = null;
    touch(c.b);
    emitVote(c.b);
    ok(cb);
  });

  // ── звонок (WebRTC: сервер только передаёт сигналы) ──
  socket.on('rtc:join', (raw: { channel?: string }, cb: unknown) => {
    const c = ctx();
    if (!c) return fail(cb, 'Нет подключения к доске');
    const channel = raw?.channel === 'main' ? 'main' : raw?.channel;
    const expected = c.p.roomId || 'main';
    if (channel !== expected) return fail(cb, 'Вы сейчас в другой комнате');
    if (socket.data.rtc && socket.data.rtc !== channel) leaveRtc(socket);
    socket.data.rtc = channel;
    const peers = rtcPeers(c.b.id, channel, socket).map((s) => ({ socketId: s.id, userId: s.data.userId }));
    refreshCallFlags(c.b, c.p.id);
    emitParticipants(c.b);
    ok(cb, { peers });
  });

  socket.on('rtc:leave', () => {
    const c = ctx();
    leaveRtc(socket);
    if (c) {
      refreshCallFlags(c.b, c.p.id);
      emitParticipants(c.b);
    }
  });

  socket.on('rtc:signal', (raw: { to?: string; data?: unknown }) => {
    const c = ctx();
    if (!c || !socket.data.rtc || typeof raw?.to !== 'string') return;
    const target = [...socketsOf(c.b.id)].find((s) => s.id === raw.to);
    if (!target || target.data.rtc !== socket.data.rtc) return;
    target.emit('rtc:signal', { from: socket.id, userId: c.p.id, data: raw.data });
  });

  socket.on('rtc:mic', (raw: { on?: boolean }) => {
    const c = ctx();
    if (!c) return;
    c.p.micOn = !!raw?.on && !!socket.data.rtc;
    emitParticipants(c.b);
  });

  socket.on('disconnect', () => {
    const c = ctx();
    leaveRtc(socket);
    const { boardId } = socket.data;
    if (boardId) socketsOf(boardId).delete(socket);
    if (!c) return;
    const still = userSockets(c.b.id, c.p.id).length > 0;
    if (!still) {
      c.p.online = false;
      c.p.lastSeen = Date.now();
      socket.to(roomOf(c.b.id)).emit('cursor', { userId: c.p.id, x: null, y: null });
    }
    refreshCallFlags(c.b, c.p.id);
    touch(c.b);
    emitParticipants(c.b);
  });
});

http.listen(PORT, () => {
  console.log(`[server] http://localhost:${PORT}`);
});

function shutdown() {
  try {
    flushAll();
  } finally {
    process.exit(0);
  }
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
