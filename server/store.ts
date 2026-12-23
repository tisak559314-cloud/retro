// Хранение досок: в памяти + JSON-файл на доску (data/boards/<id>.json).
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { normalizeVoteSettings } from '../shared/vote.ts';
import { clampStr } from './util.ts';
import type {
  BoardElement,
  BoardListItem,
  ChatMessage,
  Participant,
  RoomsState,
  TimerState,
  VoteSettings,
} from '../shared/types.ts';
import { buildRetroTemplate, type TemplateResult } from './template.ts';
import { buildRetro2Template } from './retro2.ts';
import { buildQuestTemplate } from './quest.ts';
import { isId, newId } from './util.ts';

export interface VoteRecord {
  id: string;
  status: 'active' | 'ended';
  settings: VoteSettings;
  startedAt: number;
  endedAt: number | null;
  /** Когда голосование закончится само; null — без ограничения. */
  endsAt?: number | null;
  /** userId → elementId → голосов */
  votes: Record<string, Record<string, number>>;
}

export interface StoredBoard {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  hostKey: string;
  elements: Record<string, BoardElement>;
  participants: Record<string, Participant>;
  rooms: RoomsState;
  vote: VoteRecord | null;
  timer: TimerState;
  chat: ChatMessage[];
  /** userId → секрет участника. Только на сервере, клиентам не отправляется. */
  userKeys: Record<string, string>;
  /** Кому ведущий снял права: ключ доски им права больше не возвращает. */
  hostRevoked: Record<string, true>;
  /** Нужно ли имя при входе. Нет — вошедшему без имени даём имя сами (Visitor, Creator…). */
  requireName: boolean;
  /** Мигают ли гирлянды: переключает ведущий, действует для всех. */
  blinking: boolean;
}

export const MAX_CHAT = 500;

// На хостинге постоянный диск передают в DATA_DIR (Livops: /app/data); локально — папка data в проекте.
const DATA_DIR =
  process.env.RETRO_DATA_DIR || join(process.env.DATA_DIR || join(process.cwd(), 'data'), 'boards');
mkdirSync(DATA_DIR, { recursive: true });

const boards = new Map<string, StoredBoard>();
const saveTimers = new Map<string, NodeJS.Timeout>();

function emptyRooms(): RoomsState {
  return { status: 'idle', openedAt: null, endsAt: null, durationMin: 13, allowSelfSelect: false, autoMove: false, rooms: [] };
}

function emptyTimer(): TimerState {
  return { status: 'idle', durationMs: 5 * 60_000, endsAt: null, remainingMs: 5 * 60_000 };
}

function fileOf(id: string) {
  return join(DATA_DIR, `${id}.json`);
}

/** Приводит загруженную доску к текущей схеме: старые файлы не должны ронять сервер. */
function normalize(raw: Partial<StoredBoard> & { id: string }): StoredBoard {
  const now = Date.now();
  const participants: Record<string, Participant> = {};
  for (const [k, p] of Object.entries(raw.participants || {})) {
    if (!isId(k) || !p || typeof p !== 'object') continue;
    participants[k] = { ...p, id: k, online: false, inCall: false, micOn: false };
  }
  const userKeys: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw.userKeys || {})) if (isId(k) && typeof v === 'string') userKeys[k] = v;
  const hostRevoked: Record<string, true> = {};
  for (const k of Object.keys(raw.hostRevoked || {})) if (isId(k)) hostRevoked[k] = true;
  return {
    id: raw.id,
    title: raw.title || 'Без названия',
    createdAt: raw.createdAt || now,
    updatedAt: raw.updatedAt || now,
    hostKey: raw.hostKey || newId(24),
    elements: raw.elements || {},
    participants,
    rooms: { ...emptyRooms(), ...(raw.rooms || {}) },
    // Голосование старого формата (одна рамка) переводим в новый — список рамок, типы объектов.
    vote: raw.vote ? { ...raw.vote, endsAt: typeof raw.vote.endsAt === 'number' ? raw.vote.endsAt : null, settings: normalizeVoteSettings(raw.vote.settings, isId, (v) => clampStr(v, 120).trim()) } : null,
    // Идущий таймер переживает перезапуск сервера: время окончания абсолютное.
    timer: raw.timer && (raw.timer.status !== 'running' || typeof raw.timer.endsAt === 'number') ? raw.timer : emptyTimer(),
    chat: Array.isArray(raw.chat) ? raw.chat.slice(-MAX_CHAT) : [],
    userKeys,
    hostRevoked,
    requireName: raw.requireName !== false,
    blinking: raw.blinking !== false,
  };
}

export function loadAll() {
  for (const f of readdirSync(DATA_DIR)) {
    if (!f.endsWith('.json')) continue;
    const id = f.slice(0, -5);
    if (!isId(id)) continue;
    try {
      const raw = JSON.parse(readFileSync(join(DATA_DIR, f), 'utf8'));
      boards.set(id, normalize({ ...raw, id }));
    } catch (err) {
      console.error(`[store] не удалось прочитать ${f}:`, err);
    }
  }
  console.log(`[store] загружено досок: ${boards.size}`);
}

export function getBoard(id: string): StoredBoard | undefined {
  return isId(id) ? boards.get(id) : undefined;
}

export function listBoards(): BoardListItem[] {
  return [...boards.values()]
    .map((b) => {
      const ps = Object.values(b.participants);
      return {
        id: b.id,
        title: b.title,
        createdAt: b.createdAt,
        updatedAt: b.updatedAt,
        participants: ps.length,
        online: ps.filter((p) => p.online).length,
      };
    })
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export type TemplateId = 'retro' | 'retro2' | 'quest' | 'blank';

function buildTemplate(template: TemplateId, title: string): TemplateResult {
  if (template === 'retro') return buildRetroTemplate(title);
  if (template === 'retro2') return buildRetro2Template();
  if (template === 'quest') return buildQuestTemplate(title);
  return { elements: {}, rooms: [] };
}

export function createBoard(title: string, template: TemplateId, requireName = true): StoredBoard {
  const now = Date.now();
  const id = newId(10);
  const t = buildTemplate(template, title);
  const board: StoredBoard = {
    id,
    title,
    createdAt: now,
    updatedAt: now,
    hostKey: newId(24),
    elements: t.elements,
    participants: {},
    rooms: { ...emptyRooms(), rooms: t.rooms },
    vote: null,
    timer: emptyTimer(),
    chat: [],
    userKeys: {},
    hostRevoked: {},
    requireName,
    blinking: true,
  };
  boards.set(id, board);
  saveNow(board);
  return board;
}

export function deleteBoard(id: string): boolean {
  const b = getBoard(id);
  if (!b) return false;
  boards.delete(id);
  const t = saveTimers.get(id);
  if (t) clearTimeout(t);
  saveTimers.delete(id);
  const f = fileOf(id);
  if (existsSync(f)) rmSync(f);
  return true;
}

function saveNow(b: StoredBoard) {
  const f = fileOf(b.id);
  const tmp = `${f}.tmp`;
  writeFileSync(tmp, JSON.stringify(b));
  renameSync(tmp, f);
}

/** Отложенная запись: частые правки (перетаскивание) не пишут файл на каждый шаг. */
export function touch(b: StoredBoard) {
  b.updatedAt = Date.now();
  if (saveTimers.has(b.id)) return;
  saveTimers.set(
    b.id,
    setTimeout(() => {
      saveTimers.delete(b.id);
      if (!boards.has(b.id)) return;
      try {
        saveNow(b);
      } catch (err) {
        console.error(`[store] ошибка записи ${b.id}:`, err);
      }
    }, 800),
  );
}

export function flushAll() {
  for (const [id, t] of saveTimers) {
    clearTimeout(t);
    const b = boards.get(id);
    if (b) saveNow(b);
  }
  saveTimers.clear();
}
