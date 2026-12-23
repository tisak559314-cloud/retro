// Действия над выделением: дублировать, удалить, копировать, порядок, закрепление.
import type { BoardElement } from '../../shared/types.ts';
import { DEFAULT_STICKY, STICKY_SIZE } from '../../shared/palette.ts';
import { normalizeUrl, splitLinks } from '../../shared/link.ts';
import { randomId } from '../lib/identity.ts';
import { addElements, board, canEdit, deleteElements, nextZ, patchElements } from '../state/board.ts';
import { toast, ui } from '../state/ui.ts';
import { askText } from '../ui/Dialogs.tsx';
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
    .slice()
    .sort((a, b) => a.z - b.z)
    .map((e) => ({ ...e, id: randomId(), x: Math.round(e.x + dx), y: Math.round(e.y + dy), z: nextZ(), authorId: myId, locked: false }));
}

export function duplicateSelection() {
  const items = editable().filter((e) => e.type !== 'dispenser' || board.get().participants[board.get().myId || '']?.isHost);
  if (!items.length) return;
  const clones = cloneAll(items, 24, 24);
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
  const isLink = parts.length === 1 && !!parts[0].href;
  const base = { id: randomId(), z: nextZ(), text, authorId: board.get().myId || undefined };
  let el: BoardElement;
  if (isLink) {
    const w = Math.min(640, Math.max(160, Math.round(text.length * 11.5)));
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

/** Прикрепить ссылку к выделенному; пустое поле — убрать. */
export async function editLink() {
  const items = editable().filter(canLink);
  if (!items.length) return;
  const had = items.some((e) => e.link);
  const raw = await askText({ title: 'Ссылка', value: items.find((e) => e.link)?.link || '', placeholder: 'https://…', ok: 'Сохранить', allowEmpty: had });
  if (raw === null) return;
  const link = raw.trim() ? normalizeUrl(raw) : null;
  if (raw.trim() && !link) {
    toast('Это не похоже на ссылку. Пример: https://site.uz/page', 'error');
    return;
  }
  // null — убрать поле: сервер понимает его как «вернуть по умолчанию».
  patchElements(items.map((e) => ({ id: e.id, link: link as string })));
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
  patchElements(items.map((e) => ({ id: e.id, x: e.x + dx, y: e.y + dy })));
}
