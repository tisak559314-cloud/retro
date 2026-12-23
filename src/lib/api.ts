// REST: список досок, создание, удаление.
import type { BoardListItem } from '../../shared/types.ts';

/** retro — ретро из 8 шагов, retro2 — новогоднее «Ретро 2», quest — «Ретро · Квест», blank — пустая доска. */
export type TemplateId = 'retro' | 'retro2' | 'quest' | 'blank';

async function json<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || `Ошибка ${res.status}`);
  return data as T;
}

export const rest = {
  list: (ids: string[]) =>
    ids.length ? fetch(`/api/boards?ids=${ids.map(encodeURIComponent).join(',')}`).then((r) => json<BoardListItem[]>(r)) : Promise.resolve([]),
  meta: (id: string) => fetch(`/api/boards/${encodeURIComponent(id)}`).then((r) => json<{ id: string; title: string; online: { id: string; name: string; color: string }[]; requireName: boolean }>(r)),
  create: (title: string, template: TemplateId, requireName: boolean) =>
    fetch('/api/boards', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title, template, requireName }) }).then((r) =>
      json<{ id: string; hostKey: string }>(r),
    ),
  remove: (id: string, hostKey: string) =>
    fetch(`/api/boards/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { 'x-host-key': hostKey } }).then((r) => json<{ ok: true }>(r)),
};
