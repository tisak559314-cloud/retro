// Состояние доски и связь с сервером.
import { io, type Socket } from 'socket.io-client';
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
  RoomsState,
  TimerAction,
  TimerState,
  ViewTarget,
  VoteSettings,
  VoteView,
} from '../../shared/types.ts';
import { ERR_USER_KEY } from '../../shared/types.ts';
import { getUserKey, resetUserId, saveUserKey } from '../lib/identity.ts';
import { createStore } from './createStore.ts';
import { announce, toast, ui } from './ui.ts';
import { fitRect, flyTo } from './view.ts';
import { voteScopeRects } from '../../shared/vote.ts';

export type Status = 'idle' | 'connecting' | 'ready' | 'reconnecting' | 'error' | 'deleted';

const emptyRooms: RoomsState = {
  status: 'idle', openedAt: null, endsAt: null, durationMin: 13, allowSelfSelect: false, autoMove: false, rooms: [],
};
const emptyTimer: TimerState = { status: 'idle', durationMs: 300_000, endsAt: null, remainingMs: 300_000 };

export const board = createStore({
  status: 'idle' as Status,
  error: null as string | null,
  boardId: null as string | null,
  myId: null as string | null,
  title: '',
  /** Мигают ли гирлянды — общее для всех участников. */
  blinking: true,
  elements: {} as Record<string, BoardElement>,
  participants: {} as Record<string, Participant>,
  rooms: emptyRooms,
  vote: null as VoteView | null,
  timer: emptyTimer,
  chat: [] as ChatMessage[],
  /** serverNow − clientNow */
  serverOffset: 0,
});

/** Курсоры других участников — отдельно, чтобы не перерисовывать доску. */
export const cursors = createStore({ map: {} as Record<string, { x: number; y: number; t: number }> });

let socket: Socket | null = null;
let joinPayload: JoinPayload | null = null;
let maxZ = 0;

export function getSocket(): Socket | null {
  return socket;
}

export const me = (): Participant | null => {
  const s = board.get();
  return s.myId ? s.participants[s.myId] || null : null;
};

export function useMe(): Participant | null {
  return board.use((s) => (s.myId ? s.participants[s.myId] || null : null));
}

export const serverNow = () => Date.now() + board.get().serverOffset;

function emitAck<T = unknown>(event: string, payload: unknown, timeout = 8000): Promise<Ack<T>> {
  return new Promise((resolve) => {
    if (!socket || !socket.connected) {
      resolve({ ok: false, error: 'Нет связи с сервером' });
      return;
    }
    socket.timeout(timeout).emit(event, payload, (err: Error | null, res: Ack<T>) => {
      if (err) resolve({ ok: false, error: 'Сервер не ответил, попробуйте ещё раз' });
      else resolve(res);
    });
  });
}

async function action<T = unknown>(event: string, payload: unknown): Promise<Ack<T>> {
  const res = await emitAck<T>(event, payload);
  if (!res.ok && res.error) toast(res.error, 'error');
  return res;
}

/** Копит работу и выполняет её раз за кадр (в фоновой вкладке кадров нет — по таймеру). */
function oncePerFrame(run: () => void) {
  let raf = 0;
  let timer = 0;
  const flush = () => {
    if (!raf) return;
    cancelAnimationFrame(raf);
    clearTimeout(timer);
    raf = 0;
    run();
  };
  const schedule = () => {
    if (raf) return;
    raf = requestAnimationFrame(flush);
    timer = window.setTimeout(flush, 120);
  };
  return { schedule, flush };
}

// Когда несколько человек двигают стикеры, правки приходят сотнями в секунду.
let remotePatches: ElementPatch[] = [];
const remoteFrame = oncePerFrame(() => {
  const list = remotePatches;
  remotePatches = [];
  if (list.length) mergePatches(list);
});

let remoteCursors = new Map<string, { x: number; y: number; t: number } | null>();
const cursorFrame = oncePerFrame(() => {
  const list = remoteCursors;
  remoteCursors = new Map();
  if (!list.size) return;
  cursors.set((st) => {
    const map = { ...st.map };
    for (const [id, c] of list) {
      if (c) map[id] = c;
      else delete map[id];
    }
    return { map };
  });
});

function applySnapshot(b: BoardSnapshot, myId: string) {
  remotePatches = []; // снимок новее накопленных правок
  maxZ = Object.values(b.elements).reduce((m, e) => Math.max(m, e.z), 0);
  board.set({
    status: 'ready',
    error: null,
    boardId: b.id,
    myId,
    title: b.title,
    blinking: b.blinking !== false,
    elements: b.elements,
    participants: b.participants,
    rooms: b.rooms,
    vote: b.vote,
    timer: b.timer,
    chat: b.chat,
    serverOffset: b.serverNow - Date.now(),
  });
  // Выделение могло указывать на удалённые за время разрыва элементы.
  const sel = ui.get().selection.filter((id) => b.elements[id]);
  ui.set({ selection: sel, editingId: ui.get().editingId && b.elements[ui.get().editingId!] ? ui.get().editingId : null });
}

function doJoin(onDone?: (err: string | null) => void, retried = false) {
  if (!socket || !joinPayload) return;
  const payload: JoinPayload = { ...joinPayload, userKey: getUserKey(joinPayload.boardId) };
  socket.timeout(10000).emit('join', payload, (err: Error | null, res: Ack<JoinResult>) => {
    if (!err && res && !res.ok && res.error === ERR_USER_KEY && !retried && joinPayload) {
      // id занят другим человеком (например, скопирован) — входим под новым.
      const userId = resetUserId(payload.boardId);
      joinPayload = { ...joinPayload, userId };
      board.set({ myId: userId });
      doJoin(onDone, true);
      return;
    }
    if (err || !res?.ok || !res.data) {
      const msg = err ? 'Сервер не отвечает' : res?.error || 'Не удалось войти';
      board.set({ status: 'error', error: msg });
      onDone?.(msg);
      return;
    }
    saveUserKey(payload.boardId, res.data.userKey);
    applySnapshot(res.data.board, payload.userId);
    replayOutbox();
    onDone?.(null);
  });
}

// ── правки, сделанные без связи: отправляем после повторного входа ──
type OutOp = { t: 'add'; els: BoardElement[] } | { t: 'patch'; patches: ElementPatch[] } | { t: 'del'; ids: string[] };
let outbox: OutOp[] = [];

const online = () => !!socket?.connected && board.get().status === 'ready';

function send(op: OutOp) {
  if (online()) {
    if (op.t === 'add') socket!.emit('el:add', { elements: op.els });
    else if (op.t === 'patch') socket!.emit('el:update', { patches: op.patches });
    else socket!.emit('el:delete', { ids: op.ids });
  } else {
    outbox.push(op);
  }
}

/** Снимок с сервера затёр локальные правки — накладываем их заново и отправляем. */
function replayOutbox() {
  const q = outbox;
  outbox = [];
  for (const op of q) {
    if (op.t === 'add') addElements(op.els.filter((e) => !board.get().elements[e.id]), false);
    else if (op.t === 'patch') patchElements(op.patches, { record: false });
    else deleteElements(op.ids, false);
  }
}

export function connect(payload: JoinPayload): Promise<string | null> {
  disconnect();
  joinPayload = payload;
  board.set({ status: 'connecting', error: null, boardId: payload.boardId, myId: payload.userId });
  return new Promise((resolve) => {
    let first = true;
    // Если прокси хостинга не пропустит WebSocket, связь пойдёт через обычные запросы.
    const s = io({ transports: ['websocket', 'polling'], tryAllTransports: true, reconnection: true, reconnectionDelayMax: 4000 });
    socket = s;
    s.on('connect', () => {
      if (first) {
        first = false;
        doJoin(resolve);
      } else {
        doJoin();
      }
    });
    s.on('connect_error', () => {
      if (first) board.set({ status: 'connecting' });
    });
    s.on('disconnect', (reason) => {
      if (reason === 'io client disconnect') return;
      board.set({ status: 'reconnecting' });
    });

    s.on('el:add', (els: BoardElement[]) => {
      remoteFrame.flush();
      board.set((st) => {
        const next = { ...st.elements };
        for (const e of els) {
          next[e.id] = e;
          maxZ = Math.max(maxZ, e.z);
        }
        return { elements: next };
      });
    });
    s.on('el:update', (patches: ElementPatch[]) => {
      remotePatches.push(...patches);
      remoteFrame.schedule();
    });
    s.on('el:replace', (els: BoardElement[]) => {
      remoteFrame.flush();
      board.set((st) => {
        const next = { ...st.elements };
        for (const e of els) next[e.id] = e;
        return { elements: next };
      });
      toast('Этот элемент нельзя изменить', 'error');
    });
    s.on('el:delete', (ids: string[]) => {
      remoteFrame.flush();
      removeLocal(ids);
    });
    s.on('participants', (p: Record<string, Participant>) => board.set({ participants: p }));
    s.on('rooms', (r: RoomsState, now: number) => board.set({ rooms: r, serverOffset: now - Date.now() }));
    s.on('vote', (v: VoteView | null) => board.set({ vote: v }));
    s.on('timer', (t: TimerState, now: number) => board.set({ timer: t, serverOffset: now - Date.now() }));
    s.on('chat', (m: ChatMessage) => onChat(m));
    s.on('chat:history', (list: ChatMessage[]) => {
      board.set((st) => {
        const ids = new Set(st.chat.map((m) => m.id));
        const add = list.filter((m) => !ids.has(m.id));
        return add.length ? { chat: [...st.chat, ...add].sort((a, b) => a.ts - b.ts) } : {};
      });
    });
    s.on('cursor', (c: { userId: string; x: number | null; y: number | null }) => {
      remoteCursors.set(c.userId, c.x === null || c.y === null ? null : { x: c.x, y: c.y, t: Date.now() });
      cursorFrame.schedule();
    });
    s.on('board:meta', (m: { title: string }) => board.set({ title: m.title }));
    s.on('board:blinking', (on: boolean) => board.set({ blinking: on }));
    s.on('board:deleted', () => board.set({ status: 'deleted' }));
    s.on('summon', (t: ViewTarget & { by: string }) => {
      flyTo(t, 700);
      toast(`${t.by} показывает всем этот участок доски`);
    });
    s.on('rooms:opened', () => {
      ui.set({ inviteDismissed: null });
      const m = me();
      if (m?.isHost) toast('Комнаты открыты', 'success');
    });
    s.on('rooms:closed', () => {
      if (!me()?.isHost) toast('Комнаты закрыты — вы снова в общей комнате');
      else toast('Все вернулись в общую комнату', 'success');
    });
    s.on('rooms:broadcast', (m: { text: string; by: string }) => announce(m.by, m.text));
    s.on('vote:started', () => {
      if (me()?.isHost) return;
      const v = board.get().vote;
      toast('Голосование началось — нажимайте на стикеры, за которые голосуете', 'info', 5000);
      // Участника ведём к месту голосования и показываем, сколько у него голосов.
      const rects = v ? voteScopeRects(v.settings, board.get().elements) : null;
      if (rects?.length) {
        const x = Math.min(...rects.map((r) => r.x));
        const y = Math.min(...rects.map((r) => r.y));
        fitRect({ x, y, w: Math.max(...rects.map((r) => r.x + r.w)) - x, h: Math.max(...rects.map((r) => r.y + r.h)) - y }, { padding: 60, maxZoom: 1.5 });
      }
      if (window.innerWidth > 760) ui.set({ panel: 'vote' });
    });
    s.on('vote:ended', () => {
      toast('Голосование завершено — смотрите итоги', 'success', 5000);
      ui.set({ panel: 'vote' });
    });
  });
}

export function disconnect() {
  if (socket) {
    socket.removeAllListeners();
    socket.disconnect();
  }
  socket = null;
  joinPayload = null;
  outbox = [];
  remotePatches = [];
  remoteCursors.clear();
  pending.clear();
  history.undo = [];
  history.redo = [];
  cursors.set({ map: {} });
}

function onChat(m: ChatMessage) {
  board.set((st) => ({ chat: [...st.chat, m] }));
  const myId = board.get().myId;
  if (m.authorId === myId && m.kind !== 'broadcast') return;
  const u = ui.get();
  const isRoom = m.roomId !== null;
  const visible = u.panel === 'chat' && (isRoom ? u.chatTab === 'room' : u.chatTab === 'main');
  if (visible) return;
  if (isRoom) ui.set({ unreadRoom: u.unreadRoom + 1 });
  else ui.set({ unread: u.unread + 1 });
}

function mergePatches(patches: ElementPatch[]) {
  board.set((st) => {
    const next = { ...st.elements };
    let changed = false;
    for (const p of patches) {
      const cur = next[p.id];
      if (!cur) continue;
      next[p.id] = { ...cur, ...p };
      if (typeof p.z === 'number') maxZ = Math.max(maxZ, p.z);
      changed = true;
    }
    return changed ? { elements: next } : {};
  });
}

function removeLocal(ids: string[]) {
  if (!ids.length) return;
  const set = new Set(ids);
  board.set((st) => {
    const next = { ...st.elements };
    for (const id of ids) delete next[id];
    return { elements: next };
  });
  const u = ui.get();
  if (u.selection.some((id) => set.has(id)) || (u.editingId && set.has(u.editingId))) {
    ui.set({ selection: u.selection.filter((id) => !set.has(id)), editingId: u.editingId && set.has(u.editingId) ? null : u.editingId });
  }
}

export function nextZ(): number {
  return ++maxZ;
}

// ───────────────────────── права ─────────────────────────

export function canEdit(el: BoardElement | undefined, p: Participant | null = me()): boolean {
  if (!el || !p) return false;
  if (p.isHost) return true;
  if (el.locked) return false;
  if (el.type === 'frame' || el.type === 'dispenser') return false;
  if (el.type === 'dot') return el.authorId === p.id;
  return true;
}

// ───────────────────────── изменения и история ─────────────────────────

type Op = { t: 'add'; els: BoardElement[] } | { t: 'del'; ids: string[] } | { t: 'patch'; patches: ElementPatch[] };
interface Entry {
  undo: Op[];
  redo: Op[];
}
const history = { undo: [] as Entry[], redo: [] as Entry[] };

function record(e: Entry) {
  history.undo.push(e);
  if (history.undo.length > 200) history.undo.shift();
  history.redo = [];
}

const pending = new Map<string, ElementPatch>();
let flushTimer = 0;

function flushPatches() {
  flushTimer = 0;
  if (!pending.size || !socket) return;
  const patches = [...pending.values()];
  pending.clear();
  send({ t: 'patch', patches });
}

function queuePatches(patches: ElementPatch[], immediate: boolean) {
  for (const p of patches) pending.set(p.id, { ...(pending.get(p.id) || {}), ...p });
  if (immediate) {
    if (flushTimer) clearTimeout(flushTimer);
    flushPatches();
  } else if (!flushTimer) {
    flushTimer = window.setTimeout(flushPatches, 45);
  }
}

export function addElements(els: BoardElement[], rec = true) {
  if (!els.length) return;
  board.set((st) => {
    const next = { ...st.elements };
    for (const e of els) {
      next[e.id] = e;
      maxZ = Math.max(maxZ, e.z);
    }
    return { elements: next };
  });
  if (socket) send({ t: 'add', els });
  if (rec) record({ undo: [{ t: 'del', ids: els.map((e) => e.id) }], redo: [{ t: 'add', els }] });
}

/** Снимок нужных полей до изменения — для отмены. */
export function snapshotFields(patches: ElementPatch[]): ElementPatch[] {
  const els = board.get().elements;
  return patches
    .filter((p) => els[p.id])
    .map((p) => {
      const cur = els[p.id] as unknown as Record<string, unknown>;
      const prev: Record<string, unknown> = { id: p.id };
      // Поля не было — при отмене сбрасываем к умолчанию (locked → false, остальное → null).
      for (const k of Object.keys(p)) if (k !== 'id') prev[k] = cur[k] ?? (k === 'locked' ? false : null);
      return prev as unknown as ElementPatch;
    });
}

/**
 * Изменить элементы. live — промежуточный шаг (перетаскивание): отправляется пачкой и не пишется в историю.
 * prev — состояние до начала жеста, чтобы отмена вернула исходное положение.
 */
export function patchElements(patches: ElementPatch[], opts: { live?: boolean; prev?: ElementPatch[]; record?: boolean } = {}) {
  // Сначала чужие правки, пришедшие раньше, — иначе они легли бы поверх своей.
  remoteFrame.flush();
  const valid = patches.filter((p) => board.get().elements[p.id]);
  if (!valid.length) return;
  const before = opts.prev ?? snapshotFields(valid);
  mergePatches(valid);
  queuePatches(valid, !opts.live);
  if (!opts.live && opts.record !== false) record({ undo: [{ t: 'patch', patches: before }], redo: [{ t: 'patch', patches: valid }] });
}

export function deleteElements(ids: string[], rec = true) {
  remoteFrame.flush();
  const els = board.get().elements;
  const victims = ids.map((id) => els[id]).filter((e): e is BoardElement => !!e && canEdit(e));
  if (!victims.length) return;
  removeLocal(victims.map((e) => e.id));
  if (socket) send({ t: 'del', ids: victims.map((e) => e.id) });
  if (rec) record({ undo: [{ t: 'add', els: victims }], redo: [{ t: 'del', ids: victims.map((e) => e.id) }] });
}

function applyOp(op: Op) {
  if (op.t === 'add') {
    const els = board.get().elements;
    addElements(op.els.filter((e) => !els[e.id]), false);
  } else if (op.t === 'del') {
    deleteElements(op.ids, false);
  } else {
    patchElements(op.patches, { record: false });
  }
}

export function undo() {
  const e = history.undo.pop();
  if (!e) return;
  e.undo.forEach(applyOp);
  history.redo.push(e);
}

export function redo() {
  const e = history.redo.pop();
  if (!e) return;
  e.redo.forEach(applyOp);
  history.undo.push(e);
}

// ───────────────────────── курсор ─────────────────────────

let lastCursor = 0;
let cursorTimer = 0;
let cursorPos: { x: number; y: number } | null = null;

export function sendCursor(x: number, y: number) {
  cursorPos = { x, y };
  const now = performance.now();
  const send = () => {
    cursorTimer = 0;
    lastCursor = performance.now();
    if (cursorPos) socket?.volatile.emit('cursor', cursorPos);
  };
  if (now - lastCursor > 50) send();
  else if (!cursorTimer) cursorTimer = window.setTimeout(send, 50);
}

export function hideCursor() {
  cursorPos = null;
  socket?.volatile.emit('cursor', null);
}

// ───────────────────────── действия ─────────────────────────

export const api = {
  rename: (title: string) => action('board:rename', { title }),
  setBlinking: (on: boolean) => action('board:blinking', { on }),
  profile: (name: string, color: string) => {
    // После разрыва связи входим уже с новым именем, а не возвращаем старое.
    if (joinPayload) joinPayload = { ...joinPayload, name, color };
    return action('profile', { name, color });
  },
  chat: (text: string, roomId: string | null) => action('chat:send', { text, roomId }),
  rooms: (a: RoomsAction) => action('rooms:action', a),
  enterRoom: (roomId: string | null) => {
    // Вышел сам — не зовём обратно до следующего открытия комнат.
    if (roomId === null) ui.set({ inviteDismissed: board.get().rooms.openedAt });
    return action('rooms:enter', { roomId });
  },
  timer: (a: TimerAction) => action('timer:action', a),
  voteStart: (s: VoteSettings) => action('vote:start', s),
  voteCast: (elementId: string, delta: 1 | -1) => action('vote:cast', { elementId, delta }),
  voteEnd: () => action('vote:end', {}),
  voteClear: () => action('vote:clear', {}),
  voteExtend: (minutes: number) => action('vote:extend', { minutes }),
  summon: (t: ViewTarget) => socket?.emit('summon', t),
  setHost: (userId: string, isHost: boolean) => action('host:set', { userId, isHost }),
};
