// Действия над выделением: дублировать, удалить, копировать, порядок, закрепление.
import type { BoardElement, ElementPatch } from '../../shared/types.ts';
import { DEFAULT_STICKY, STICKY_SIZE } from '../../shared/palette.ts';
import { linkMarkup, normalizeUrl, plainText, splitLinks, textLinks } from '../../shared/link.ts';
import { isOnce, keepIn, questionOf } from '../../shared/once.ts';
import { randomId } from '../lib/identity.ts';
import { addElements, board, canEdit, deleteElements, nextZ, patchElements } from '../state/board.ts';
import { toast, ui } from '../state/ui.ts';
import { askLink } from '../ui/Dialogs.tsx';
import { screenToWorld, view } from '../state/view.ts';
import { measureHeight } from '../lib/text.tsx';

function selected(): BoardElement[] {
  const els = board.get().elements;
  return ui.get().selection.map((id) => els[id]).filter((e): e is BoardElement => !!e);
}

function editable(): BoardElement[] {
  return selected().filter((e) => canEdit(e));
}

function cloneAll(items: BoardElement[], dx: number, dy: number): BoardElement[] {
  const myId = board.get().myId || undefined;
  return items
    // Ответ на вопрос не копируем: там один кружок на человека.
    .filter((e) => !(e.type === 'dot' && e.from))
    .sort((a, b) => a.z - b.z)
    .map((e) => ({ ...e, id: randomId(), x: Math.round(e.x + dx), y: Math.round(e.y + dy), z: nextZ(), authorId: myId, locked: false }));
}

const oneDotOnly = () => toast('На этот вопрос можно поставить только один кружок');

export function duplicateSelection() {
  const items = editable().filter((e) => e.type !== 'dispenser' || board.get().participants[board.get().myId || '']?.isHost);
  if (!items.length) return;
  const clones = cloneAll(items, 24, 24);
  if (!clones.length) return oneDotOnly();
  addElements(clones);
  ui.set({ selection: clones.map((c) => c.id) });
}

export function deleteSelection() {
  // Закреплённое не удаляем: рамкой легко захватить доски целиком.
  const items = editable().filter((e) => !e.locked);
  if (!items.length) {
    if (selected().length) toast('Закреплено — сначала открепите', 'error');
    return;
  }
  deleteElements(items.map((e) => e.id));
  ui.set({ selection: [] });
}

let clipboard: BoardElement[] = [];

let clipboardKey = '';
/** Метка в системном буфере: «последними скопировали элементы этой доски». */
const CLIP_TYPE = 'application/x-retro-board';

export function copySelection(data: DataTransfer): boolean {
  const items = editable().map((e) => ({ ...e }));
  if (!items.length) return false;
  clipboard = items;
  clipboardKey = randomId();
  data.setData(CLIP_TYPE, clipboardKey);
  data.setData('text/plain', items.map((e) => e.text || '').filter(Boolean).join('\n'));
  toast(items.length === 1 ? 'Скопировано' : `Скопировано: ${items.length}`);
  return true;
}

/** ⌘V: элементы доски, если скопировали их, иначе — текст или ссылка из буфера. */
export function pasteFrom(data: DataTransfer) {
  const key = data.getData(CLIP_TYPE);
  const text = data.getData('text/plain').trim().slice(0, 5000);
  if ((key && key === clipboardKey) || !text) pasteClipboard();
  else pasteText(text);
}

/** Ссылка вставляется строкой текста, всё остальное — стикером. */
function pasteText(text: string) {
  const { width, height } = view.get();
  const c = screenToWorld(width / 2, height / 2);
  const parts = splitLinks(text);
  const shown = plainText(text);
  const isLink = parts.length === 1 && !!parts[0].href;
  const base = { id: randomId(), z: nextZ(), text, authorId: board.get().myId || undefined };
  let el: BoardElement;
  if (isLink) {
    const w = Math.min(640, Math.max(160, Math.round(shown.length * 11.5)));
    const h = Math.ceil(measureHeight(text, w, 20));
    el = { ...base, type: 'text', x: Math.round(c.x - w / 2), y: Math.round(c.y - h / 2), w, h, fontSize: 20, textColor: '#4262FF' };
  } else {
    // Длинный текст на маленьком стикере не прочитать — берём побольше.
    const s = text.length > 80 ? STICKY_SIZE * 2 : STICKY_SIZE;
    el = { ...base, type: 'sticky', x: Math.round(c.x - s / 2), y: Math.round(c.y - s / 2), w: s, h: s, color: ui.get().stickyColor || DEFAULT_STICKY };
  }
  addElements([el]);
  ui.set({ selection: [el.id], tool: 'select' });
}

function pasteClipboard() {
  if (!clipboard.length) return;
  const { width, height } = view.get();
  const center = screenToWorld(width / 2, height / 2);
  const minX = Math.min(...clipboard.map((e) => e.x));
  const minY = Math.min(...clipboard.map((e) => e.y));
  const maxX = Math.max(...clipboard.map((e) => e.x + e.w));
  const maxY = Math.max(...clipboard.map((e) => e.y + e.h));
  const clones = cloneAll(clipboard, center.x - (minX + maxX) / 2, center.y - (minY + maxY) / 2);
  if (!clones.length) return oneDotOnly();
  addElements(clones);
  ui.set({ selection: clones.map((c) => c.id) });
}

export function bringToFront() {
  const items = editable().sort((a, b) => a.z - b.z);
  if (!items.length) return;
  patchElements(items.map((e) => ({ id: e.id, z: nextZ() })));
}

export function sendToBack() {
  const items = editable().sort((a, b) => b.z - a.z);
  if (!items.length) return;
  const minZ = Math.min(...Object.values(board.get().elements).filter((e) => e.type !== 'frame').map((e) => e.z));
  patchElements(items.map((e, i) => ({ id: e.id, z: minZ - 1 - i })));
}

export function setLocked(locked: boolean) {
  const items = editable();
  if (!items.length) return;
  patchElements(items.map((e) => ({ id: e.id, locked })));
  if (locked) ui.set({ selection: [] });
}

export function setColor(color: string) {
  const items = editable().filter((e) => e.type === 'sticky' || e.type === 'shape' || e.type === 'dot');
  if (!items.length) return;
  patchElements(items.map((e) => ({ id: e.id, color })));
  if (items.some((e) => e.type === 'sticky')) ui.set({ stickyColor: color });
}

export const canLink = (e: BoardElement) => e.type === 'sticky' || e.type === 'shape' || e.type === 'text';
export const canBlink = (e: BoardElement) => e.type === 'shape' || e.type === 'dot';

/** Меняет текст элемента; у надписи без фона высота идёт за текстом. */
function textPatch(e: BoardElement, text: string): ElementPatch {
  if (e.type !== 'text') return { id: e.id, text };
  const pad = e.padding || 0;
  const fs = e.fontSize || 16;
  return { id: e.id, text, h: Math.max(Math.round(fs * 1.4), Math.ceil(measureHeight(text, e.w - pad * 2, fs, e.fontWeight || 400)) + pad * 2) };
}

// null — убрать поле: сервер понимает его как «вернуть по умолчанию».
const NO_LINK = null as unknown as string;
const join = (text: string | undefined, add: string) => (text?.trim() ? `${text.replace(/\s+$/, '')} ${add}` : add);

/** Кнопка «Ссылка» на панели: правит ссылку выделенного или добавляет новую. */
export async function editLink() {
  const items = editable().filter(canLink);
  if (!items.length) return;
  if (items.length === 1) {
    const e = items[0];
    return editLinkAt(e.id, !e.link && textLinks(e.text || '').length ? 0 : -1);
  }
  const old = items.find((e) => e.link)?.link;
  const a = await askLink({ href: old, exists: !!old, addressOnly: true });
  if (a) patchElements(items.map((e) => ({ id: e.id, link: a.remove ? NO_LINK : normalizeUrl(a.href)! })));
}

/** Правит ссылку элемента: index — её номер в тексте, −1 — значок в углу (или новая ссылка). */
export async function editLinkAt(id: string, index: number) {
  const el = board.get().elements[id];
  if (!el || !canEdit(el)) return;
  const link = index >= 0 ? textLinks(el.text || '')[index] : undefined;
  const bare = !!link && link.text === link.raw;
  const a = await askLink(link ? { text: bare ? '' : link.text, href: bare ? link.raw : link.href, exists: true } : { href: el.link, exists: !!el.link });
  if (!a) return;
  // Пока окно было открыто, элемент могли изменить.
  const now = board.get().elements[id];
  if (!now || !canEdit(now)) return toast('Этот элемент уже нельзя изменить', 'error');
  const text = now.text || '';
  if (!link) {
    if (a.remove) return patchElements([{ id, link: NO_LINK }]);
    // Без своего текста ссылка на заполненном элементе — значок в углу.
    if (!a.text && text.trim()) return patchElements([{ id, link: normalizeUrl(a.href)! }]);
    const patch = textPatch(now, join(text, linkMarkup(a.text, a.href)));
    return patchElements([now.link ? { ...patch, link: NO_LINK } : patch]);
  }
  const all = textLinks(text);
  const cur = all[index]?.raw === link.raw ? all[index] : all.find((l) => l.raw === link.raw);
  if (!cur) return toast('Ссылку уже изменили — попробуйте ещё раз', 'error');
  // Убрали ссылку: своё название остаётся текстом, голый адрес стираем.
  const next = a.remove ? (bare ? '' : link.text) : linkMarkup(a.text, a.href);
  if (next !== cur.raw) patchElements([textPatch(now, text.slice(0, cur.start) + next + text.slice(cur.start + cur.raw.length))]);
}

/** Включить или выключить мигание; соседние фигуры мигают по очереди, как гирлянда. */
export function toggleBlink() {
  const items = editable().filter(canBlink).sort((a, b) => a.x - b.x || a.y - b.y);
  if (!items.length) return;
  const on = items.every((e) => e.blink);
  patchElements(items.map((e, i) => ({ id: e.id, blink: on ? 0 : (i % 3) + 1 })));
}

const SIZES = [12, 14, 16, 18, 20, 24, 32, 40, 48, 64, 80];

export function stepFontSize(dir: 1 | -1) {
  const items = editable().filter((e) => e.type === 'text' || e.type === 'shape');
  if (!items.length) return;
  patchElements(
    items.map((e) => {
      const cur = e.fontSize || 16;
      const next = dir > 0 ? SIZES.find((s) => s > cur) ?? cur : [...SIZES].reverse().find((s) => s < cur) ?? cur;
      const patch: Partial<BoardElement> & { id: string } = { id: e.id, fontSize: next };
      if (e.type === 'text') patch.h = Math.round(Math.max(e.h * (next / cur), next * 1.4));
      return patch;
    }),
  );
}

export function selectAll() {
  const ids = Object.values(board.get().elements)
    .filter((e) => !e.locked && canEdit(e) && e.type !== 'frame')
    .map((e) => e.id);
  ui.set({ selection: ids });
}

export function nudge(dx: number, dy: number) {
  const items = editable().filter((e) => !e.locked);
  if (!items.length) return;
  const els = board.get().elements;
  patchElements(
    items.map((e) => {
      const at = { x: e.x + dx, y: e.y + dy };
      const src = e.type === 'dot' && e.from ? els[e.from] : undefined;
      const q = isOnce(src) ? questionOf(src, els) : null;
      return { id: e.id, ...(q ? keepIn(q.card, { ...at, w: e.w, h: e.h }) : at) };
    }),
  );
}
