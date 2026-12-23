// Шаблон «Ретро 2»: новогоднее ретро из 7 шагов. Раскладка снята с готовой доски и лежит в retro2.json.
import { readFileSync } from 'node:fs';
import type { BoardElement } from '../shared/types.ts';
import type { TemplateResult } from './template.ts';
import { newId } from './util.ts';

interface Source {
  /** area — номер элемента в списке, который служит областью комнаты. */
  rooms: { name: string; color: string; area: number | null }[];
  elements: Omit<BoardElement, 'id'>[];
}

let source: Source | null = null;

export function buildRetro2Template(): TemplateResult {
  source ??= JSON.parse(readFileSync(new URL('./retro2.json', import.meta.url), 'utf8')) as Source;
  const now = Date.now();
  const list: BoardElement[] = source.elements.map((e) => ({ ...e, id: newId(), updatedAt: now }));
  return {
    elements: Object.fromEntries(list.map((e) => [e.id, e])),
    rooms: source.rooms.map((r) => ({ id: newId(), name: r.name, color: r.color, memberIds: [], areaId: r.area === null ? null : list[r.area].id })),
  };
}
