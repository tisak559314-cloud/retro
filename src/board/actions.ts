// Действия над выделением: дублировать, удалить, копировать, порядок, закрепление.
import type { BoardElement } from '../../shared/types.ts';
import { randomId } from '../lib/identity.ts';
import { addElements, board, canEdit, deleteElements, nextZ, patchElements } from '../state/board.ts';
import { toast, ui } from '../state/ui.ts';
import { screenToWorld, view } from '../state/view.ts';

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

export function copySelection() {
  clipboard = editable().map((e) => ({ ...e }));
  if (clipboard.length) toast(clipboard.length === 1 ? 'Скопировано' : `Скопировано: ${clipboard.length}`);
}

export function pasteClipboard() {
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
