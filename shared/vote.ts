// Правила голосования, общие для сервера и клиента: где голосуем и за что.
import type { BoardElement, VoteRect, VoteScope, VoteSettings, VoteTarget } from './types.ts';

export const VOTE_TARGETS: VoteTarget[] = ['sticky', 'shape', 'text'];

const SCOPES: VoteScope[] = ['board', 'frames', 'area', 'items'];

export function defaultVoteSettings(): VoteSettings {
  return {
    title: '',
    votesPerUser: 3,
    allowMultiple: false,
    scope: 'board',
    frameIds: [],
    area: null,
    itemIds: [],
    targets: ['sticky'],
    hideResults: true,
    durationMin: 0,
    scopeFrameId: null,
  };
}

const num = (v: unknown, min: number, max: number, def: number) => {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : def;
  return Math.min(max, Math.max(min, n));
};

const idList = (v: unknown, isId: (x: unknown) => x is string, max = 500): string[] =>
  Array.isArray(v) ? [...new Set(v.filter(isId))].slice(0, max) : [];

function cleanRect(r: unknown): VoteRect | null {
  if (!r || typeof r !== 'object') return null;
  const o = r as Record<string, unknown>;
  const ok = (k: string) => typeof o[k] === 'number' && Number.isFinite(o[k] as number) && Math.abs(o[k] as number) < 1e7;
  if (!ok('x') || !ok('y') || !ok('w') || !ok('h')) return null;
  const w = o.w as number;
  const h = o.h as number;
  if (w < 20 || h < 20) return null;
  return { x: Math.round(o.x as number), y: Math.round(o.y as number), w: Math.round(w), h: Math.round(h) };
}

/**
 * Настройки из любого источника (клиент, старая запись на диске) — в полный и безопасный вид.
 * Старые голосования хранили одну рамку в scopeFrameId — переводим её в список рамок.
 */
export function normalizeVoteSettings(s: unknown, isId: (x: unknown) => x is string, clampTitle: (v: unknown) => string): VoteSettings {
  const o = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
  const d = defaultVoteSettings();
  let scope: VoteScope = SCOPES.includes(o.scope as VoteScope) ? (o.scope as VoteScope) : 'board';
  let frameIds = idList(o.frameIds, isId, 50);
  if (!o.scope && isId(o.scopeFrameId)) {
    scope = 'frames';
    frameIds = [o.scopeFrameId];
  }
  const area = cleanRect(o.area);
  const itemIds = idList(o.itemIds, isId);
  // Пустой выбор — голосуем по всей доске, а не «ни за что».
  if (scope === 'frames' && !frameIds.length) scope = 'board';
  if (scope === 'area' && !area) scope = 'board';
  if (scope === 'items' && !itemIds.length) scope = 'board';
  const targets = Array.isArray(o.targets) ? VOTE_TARGETS.filter((t) => (o.targets as unknown[]).includes(t)) : d.targets;
  return {
    title: clampTitle(o.title),
    votesPerUser: Math.round(num(o.votesPerUser, 1, 20, d.votesPerUser)),
    allowMultiple: !!o.allowMultiple,
    scope,
    frameIds: scope === 'frames' ? frameIds : [],
    area: scope === 'area' ? area : null,
    itemIds: scope === 'items' ? itemIds : [],
    targets: targets.length ? targets : d.targets,
    hideResults: o.hideResults !== false,
    durationMin: Math.round(num(o.durationMin, 0, 120, 0)),
    scopeFrameId: scope === 'frames' && frameIds.length === 1 ? frameIds[0] : null,
  };
}

/** Прямоугольники зоны голосования; null — вся доска. */
export function voteScopeRects(s: VoteSettings, elements: Record<string, BoardElement>): VoteRect[] | null {
  if (s.scope === 'area') return s.area ? [s.area] : null;
  if (s.scope === 'frames') {
    const rects = s.frameIds.map((id) => (Object.hasOwn(elements, id) ? elements[id] : undefined)).filter((e): e is BoardElement => !!e);
    // Все выбранные рамки удалили — голосуем по всей доске, чтобы голосование не встало.
    return rects.length ? rects.map(({ x, y, w, h }) => ({ x, y, w, h })) : null;
  }
  if (s.scope === 'items') {
    const pad = 14;
    return s.itemIds
      .map((id) => (Object.hasOwn(elements, id) ? elements[id] : undefined))
      .filter((e): e is BoardElement => !!e)
      // У текста кнопки голоса — под строкой: окно делаем ниже, чтобы они не оказались в тени.
      .map(({ type, x, y, w, h }) => ({ x: x - pad, y: y - pad, w: w + pad * 2, h: h + pad * 2 + (type === 'text' ? 40 : 0) }));
  }
  return null;
}

const centerIn = (el: BoardElement, r: VoteRect) => {
  const cx = el.x + el.w / 2;
  const cy = el.y + el.h / 2;
  return cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h;
};

/** Можно ли голосовать за элемент (текст на нём проверяется отдельно). */
export function isVoteTarget(el: BoardElement, s: VoteSettings, elements: Record<string, BoardElement>): boolean {
  if (el.type !== 'sticky' && el.type !== 'shape' && el.type !== 'text') return false;
  if (el.timerMin) return false;
  if (s.scope === 'items') return s.itemIds.includes(el.id);
  if (!s.targets.includes(el.type)) return false;
  // Сама зона голосования (фигура-колонка с заголовком) — не идея.
  if (s.scope === 'frames' && s.frameIds.includes(el.id)) return false;
  // Закреплённые подписи и фон шаблона — не идеи: за них голосовать нельзя. Стикеры — можно всегда.
  if (el.locked && el.type !== 'sticky') return false;
  const rects = voteScopeRects(s, elements);
  return !rects || rects.some((r) => centerIn(el, r));
}

/** Есть ли на элементе текст — пустые заготовки в голосовании не участвуют. */
export function hasVoteText(el: BoardElement): boolean {
  return !!(el.text || '').replace(/\*\*/g, '').trim();
}

/** Сколько элементов сейчас подходит под настройки — для подсказки ведущему. */
export function countVoteTargets(s: VoteSettings, elements: Record<string, BoardElement>): number {
  let n = 0;
  for (const el of Object.values(elements)) if (isVoteTarget(el, s, elements) && hasVoteText(el)) n++;
  return n;
}
