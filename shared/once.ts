// Вопрос «один кружок на человека»: карточка с лотком кружков и колонками-ответами.
import type { BoardElement } from './types.ts';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Answer extends Rect {
  id: string;
}
export interface Question {
  /** Лоток, из которого берут кружок. */
  src: BoardElement;
  /** Карточка вопроса: за неё кружок не выходит. */
  card: BoardElement;
  answers: Answer[];
}

/** Фигуры меньше этой площади — украшения, а не ответы. */
const MIN_ANSWER = 5000;

const inside = (o: Rect, i: Rect) => i.x >= o.x && i.y >= o.y && i.x + i.w <= o.x + o.w && i.y + i.h <= o.y + o.h;
export const center = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
export const hasPoint = (r: Rect, p: { x: number; y: number }) => p.x >= r.x && p.y >= r.y && p.x <= r.x + r.w && p.y <= r.y + r.h;

export const isOnce = (e: BoardElement | undefined): e is BoardElement => e?.type === 'dispenser' && !!e.once && e.spawn !== 'sticky';

/** Карточка — самая маленькая фигура вокруг лотка, внутри которой есть хотя бы два ответа. */
export function questionOf(src: BoardElement, els: Record<string, BoardElement>): Question | null {
  const shapes = Object.values(els).filter((e) => e.type === 'shape' && e.w * e.h >= MIN_ANSWER);
  const cards = shapes.filter((e) => inside(e, src)).sort((a, b) => a.w * a.h - b.w * b.h);
  for (const card of cards) {
    const answers = shapes.filter((e) => e.id !== card.id && inside(card, e) && !inside(e, src));
    if (answers.length >= 2) return { src, card, answers };
  }
  return null;
}

/** Вопрос, в карточку которого попадает точка. */
export function questionAt(p: { x: number; y: number }, els: Record<string, BoardElement>): Question | null {
  for (const e of Object.values(els)) {
    if (!isOnce(e)) continue;
    const q = questionOf(e, els);
    if (q && hasPoint(q.card, p)) return q;
  }
  return null;
}

/** Кружок человека на этот вопрос. */
export function dotOf(srcId: string, authorId: string | null | undefined, els: Record<string, BoardElement>): BoardElement | undefined {
  if (!authorId) return undefined;
  for (const id in els) {
    const e = els[id];
    if (e.type === 'dot' && e.from === srcId && e.authorId === authorId) return e;
  }
  return undefined;
}

/** Не даёт кружку выйти за карточку. */
export function keepIn(card: Rect, d: Rect): { x: number; y: number } {
  return {
    x: Math.round(Math.min(card.x + card.w - d.w, Math.max(card.x, d.x))),
    y: Math.round(Math.min(card.y + card.h - d.h, Math.max(card.y, d.y))),
  };
}

/** Куда лёг кружок: обратно в лоток, на ответ (рядом с краем — сдвигаем внутрь) или мимо. */
export function landing(q: Question, d: Rect): 'back' | { x: number; y: number } | null {
  const c = center(d);
  if (hasPoint(q.src, c)) return 'back';
  const SNAP = 24;
  const gap = (a: Rect) => Math.hypot(Math.max(a.x - c.x, 0, c.x - a.x - a.w), Math.max(a.y - c.y, 0, c.y - a.y - a.h));
  const best = q.answers.reduce((a, b) => (gap(b) < gap(a) ? b : a));
  return gap(best) <= SNAP ? keepIn(best, d) : null;
}

/** Название ответа — надпись в его колонке: «3 · Тучи» → «Тучи». */
export function answerName(q: Question, d: Rect, els: Record<string, BoardElement>): string {
  const a = q.answers.find((r) => hasPoint(r, center(d)));
  if (!a) return '';
  const label = Object.values(els)
    .filter((e) => e.type === 'text' && e.locked && (e.text || '').trim() && hasPoint(a, center(e)))
    .sort((x, y) => x.y - y.y)[0];
  return (label?.text || '').replace(/\*/g, '').replace(/^\s*\d+\s*·\s*/, '').trim().slice(0, 14);
}
