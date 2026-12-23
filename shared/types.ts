// Типы, общие для сервера и клиента.
import type { ArtKind } from './art.ts';

export type ElementType = 'frame' | 'sticky' | 'text' | 'shape' | 'dot' | 'dispenser' | 'garland' | 'art';

export interface BoardElement {
  id: string;
  type: ElementType;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  text?: string;
  /** Подсказка в пустом стикере или фигуре. */
  placeholder?: string;
  /** Заливка: стикер, фигура, точка. */
  color?: string;
  textColor?: string;
  fontSize?: number;
  fontWeight?: number;
  align?: 'left' | 'center' | 'right';
  vAlign?: 'top' | 'middle' | 'bottom';
  radius?: number;
  borderColor?: string;
  borderWidth?: number;
  padding?: number;
  locked?: boolean;
  authorId?: string;
  /** Рамка: заголовок над рамкой. */
  title?: string;
  /** Зона: стикеры, созданные внутри, получают этот цвет. */
  stickyColor?: string;
  /** Плашка таймера: фасилитатор нажимает — таймер стартует на N минут. */
  timerMin?: number;
  /** Лоток: что из него берут — кружки (по умолчанию) или стикеры. */
  spawn?: 'sticky';
  /** Лоток кружков: стопкой (по умолчанию) или рядом во всю ширину. */
  look?: 'row';
  /** Лоток кружков: один кружок на человека. */
  once?: boolean;
  /** Кружок: из какого лотка его взяли (если там один на человека). */
  from?: string;
  /** Ссылка, прикреплённая к элементу (http или https). */
  link?: string;
  /** Мигание: 1–3 — в какой такт гаснет лампочка; 0 или пусто — не мигает. */
  blink?: number;
  /** Какой рисунок-смайлик показывает элемент art. */
  art?: ArtKind;
  /** Ключ комнаты (A, B…) — область групповой работы. */
  roomKey?: string;
  updatedAt?: number;
}

export type ElementPatch = Partial<BoardElement> & { id: string };

export interface Participant {
  id: string;
  name: string;
  color: string;
  online: boolean;
  isHost: boolean;
  /** Комната, где человек сейчас (null — общая). */
  roomId: string | null;
  inCall: boolean;
  micOn: boolean;
  joinedAt: number;
  lastSeen: number;
}

export interface Room {
  id: string;
  name: string;
  color: string;
  memberIds: string[];
  /** Элемент доски — область комнаты. */
  areaId: string | null;
}

export interface RoomsState {
  status: 'idle' | 'open';
  openedAt: number | null;
  endsAt: number | null;
  durationMin: number;
  allowSelfSelect: boolean;
  autoMove: boolean;
  rooms: Room[];
}

/** Где голосуем: вся доска, выбранные рамки и зоны, своя область или выбранные объекты. */
export type VoteScope = 'board' | 'frames' | 'area' | 'items';
/** За что можно голосовать. */
export type VoteTarget = 'sticky' | 'shape' | 'text';

export interface VoteRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface VoteSettings {
  title: string;
  votesPerUser: number;
  allowMultiple: boolean;
  scope: VoteScope;
  /** scope 'frames': рамки и зоны доски. */
  frameIds: string[];
  /** scope 'area': область, которую ведущий обвёл на доске. */
  area: VoteRect | null;
  /** scope 'items': выбранные стикеры и фигуры. */
  itemIds: string[];
  /** Типы объектов, за которые голосуем (кроме scope 'items'). */
  targets: VoteTarget[];
  hideResults: boolean;
  /** Время на голосование в минутах; 0 — без ограничения. */
  durationMin: number;
  /** Старый формат: одна рамка. Оставлен для совместимости. */
  scopeFrameId: string | null;
}

export interface VoteView {
  id: string;
  status: 'active' | 'ended';
  settings: VoteSettings;
  startedAt: number;
  endedAt: number | null;
  /** Когда голосование закончится само (серверные мс); null — без ограничения. */
  endsAt: number | null;
  /** Мои голоса: элемент → число. */
  mine: Record<string, number>;
  /** Итоги: элемент → число. null, пока скрыты. */
  totals: Record<string, number> | null;
  /** Сколько человек уже проголосовало. */
  voters: number;
  /** Сколько человек отдали все свои голоса. */
  done: number;
}

export interface TimerState {
  status: 'idle' | 'running' | 'paused';
  durationMs: number;
  /** Для running — время окончания (серверные мс). */
  endsAt: number | null;
  /** Для paused — сколько осталось. */
  remainingMs: number;
  /** Кто запустил (имя): «Set by …». */
  by?: string;
}

export interface ChatMessage {
  id: string;
  /** null — общий чат. */
  roomId: string | null;
  authorId: string;
  authorName: string;
  color: string;
  text: string;
  ts: number;
  kind?: 'system' | 'broadcast';
}

export interface BoardMeta {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
}

export interface BoardSnapshot extends BoardMeta {
  /** Мигают ли гирлянды. */
  blinking: boolean;
  elements: Record<string, BoardElement>;
  participants: Record<string, Participant>;
  rooms: RoomsState;
  vote: VoteView | null;
  timer: TimerState;
  chat: ChatMessage[];
  serverNow: number;
}

export interface BoardListItem extends BoardMeta {
  participants: number;
  online: number;
}

export type RoomsAction =
  | { type: 'create'; name?: string }
  | { type: 'rename'; roomId: string; name: string }
  | { type: 'delete'; roomId: string }
  | { type: 'assign'; roomId: string; userId: string }
  | { type: 'unassign'; userId: string }
  | { type: 'distribute'; count: number }
  | { type: 'clearAssignments' }
  | { type: 'setArea'; roomId: string; areaId: string | null }
  | { type: 'options'; allowSelfSelect?: boolean; autoMove?: boolean; durationMin?: number }
  | { type: 'open'; durationMin: number }
  | { type: 'close' }
  | { type: 'extend'; minutes: number }
  | { type: 'moveUser'; userId: string; roomId: string | null }
  | { type: 'broadcast'; text: string };

export type TimerAction =
  | { type: 'start'; durationMs: number }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'reset' }
  | { type: 'add'; ms: number };

export interface Ack<T = unknown> {
  ok: boolean;
  error?: string;
  data?: T;
}

export interface JoinPayload {
  boardId: string;
  userId: string;
  name: string;
  color: string;
  hostKey?: string | null;
  /** Секрет участника: без него нельзя войти под чужим id. */
  userKey?: string | null;
}

export interface JoinResult {
  me: Participant;
  board: BoardSnapshot;
  userKey: string;
}

/** Ошибка входа, когда id занят другим человеком: клиент заводит себе новый id. */
export const ERR_USER_KEY = 'Ключ участника не подходит';

/** Куда смотреть: центр в координатах доски и масштаб. */
export interface ViewTarget {
  cx: number;
  cy: number;
  zoom: number;
}
