// Состояние интерфейса: инструмент, выделение, панели, уведомления.
import type { ArtKind } from '../../shared/art.ts';
import { DEFAULT_STICKY } from '../../shared/palette.ts';
import { defaultVoteSettings } from '../../shared/vote.ts';
import { createStore } from './createStore.ts';

export type Tool = 'select' | 'hand' | 'sticky' | 'text' | 'shape' | 'garland' | 'art' | 'frame';
export type Panel = 'chat' | 'rooms' | 'vote' | 'people' | null;

export interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'success' | 'error';
}

export const ui = createStore({
  tool: 'select' as Tool,
  stickyColor: DEFAULT_STICKY,
  /** Выбранный рисунок-смайлик. */
  artKind: 'smile' as ArtKind,
  selection: [] as string[],
  editingId: null as string | null,
  panel: null as Panel,
  chatTab: 'main' as 'main' | 'room',
  unread: 0,
  unreadRoom: 0,
  toasts: [] as Toast[],
  spaceDown: false,
  timerOpen: false,
  /** Фасилитатор выбирает область на доске для комнаты. */
  linkingRoomId: null as string | null,
  /** Черновик настроек голосования: живёт, пока ведущий выбирает зону на доске. */
  voteDraft: defaultVoteSettings(),
  /** Ведущий выбирает на доске зону голосования: кликает рамки или обводит область. */
  votePick: null as null | 'frames' | 'area',
  /** Приглашение в комнату закрыто «позже» — для этой сессии комнат. */
  inviteDismissed: null as number | null,
  /** Карточка вопроса, за которую не выходит кружок в руке, — обводим её красным. */
  dotCard: null as null | { x: number; y: number; w: number; h: number },
  /** Кружок, взятый из лотка «один на человека»: прежний на это время бледнеет. */
  heldDot: null as null | { id: string; from: string },
  /** Нажали на лоток, где кружок уже поставлен, — показываем, где он. */
  foundDot: null as null | { id: string; n: number },
  /** Карандаш у ссылки под мышкой: номер ссылки в тексте (−1 — значок в углу) и место на доске. */
  linkPen: null as null | { id: string; index: number; x: number; y: number },
  /** Объявление ведущего во все комнаты — крупная плашка сверху. */
  announcement: null as { id: number; by: string; text: string } | null,
});

let announceSeq = 0;
export function announce(by: string, text: string, ms = 15000) {
  const id = ++announceSeq;
  ui.set({ announcement: { id, by, text } });
  setTimeout(() => {
    if (ui.get().announcement?.id === id) ui.set({ announcement: null });
  }, ms);
}

let toastSeq = 0;

export function toast(text: string, kind: Toast['kind'] = 'info', ms = 3600) {
  const id = ++toastSeq;
  ui.set((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, kind }] }));
  setTimeout(() => ui.set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), ms);
}

export function setSelection(ids: string[]) {
  ui.set({ selection: ids });
}

export function openPanel(p: Panel) {
  ui.set((s) => {
    const next = s.panel === p ? null : p;
    const patch: Partial<typeof s> = { panel: next };
    if (next === 'chat') {
      if (s.chatTab === 'main') patch.unread = 0;
      else patch.unreadRoom = 0;
    }
    return patch;
  });
}
