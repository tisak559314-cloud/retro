// Экран доски: холст, панели, горячие клавиши, приглашение в комнату.
import { useEffect, useRef } from 'react';
import { DoorOpen, WifiOff, X } from 'lucide-react';
import { api, board, canEdit, redo, undo, useMe } from '../state/board.ts';
import { ui, type Panel } from '../state/ui.ts';
import { boundsOf, fitRect, view, zoomAt } from '../state/view.ts';
import { leaveCall, syncChannel } from '../rtc/call.ts';
import { ArtDefs } from './Art.tsx';
import { Canvas } from './Canvas.tsx';
import { Toolbar } from './Toolbar.tsx';
import { TopLeft, TopRight } from './TopBar.tsx';
import { TopCenter } from './TopCenter.tsx';
import { FramesNav, ZoomControls, fitAll } from './BottomBars.tsx';
import { copySelection, deleteSelection, duplicateSelection, nudge, pasteFrom, selectAll } from './actions.ts';
import { ChatPanel } from '../panels/ChatPanel.tsx';
import { RoomsPanel, showRoomArea } from '../panels/RoomsPanel.tsx';
import { VotePanel } from '../panels/VotePanel.tsx';
import { PeoplePanel } from '../panels/PeoplePanel.tsx';
import { Toasts } from '../ui/Toasts.tsx';
import { Modal } from '../ui/Modal.tsx';
import { Avatar } from '../ui/Avatar.tsx';

const PANEL_TITLES: Record<Exclude<Panel, null>, string> = {
  chat: 'Чат',
  rooms: 'Комнаты',
  vote: 'Голосование',
  people: 'Участники',
};

type Cam = { x: number; y: number; zoom: number };

function readCamera(boardId: string | null): Cam | null {
  if (!boardId) return null;
  try {
    const c = JSON.parse(sessionStorage.getItem(`retro:cam:${boardId}`) || 'null') as Cam | null;
    return c && Number.isFinite(c.x) && Number.isFinite(c.y) && Number.isFinite(c.zoom) && c.zoom > 0 ? c : null;
  } catch {
    return null;
  }
}

function saveCamera(boardId: string, c: Cam) {
  try {
    sessionStorage.setItem(`retro:cam:${boardId}`, JSON.stringify({ x: Math.round(c.x), y: Math.round(c.y), zoom: c.zoom }));
  } catch {
    /* приватный режим */
  }
}

function isTyping(t: EventTarget | null) {
  const el = t as HTMLElement | null;
  if (!el) return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable;
}

export function BoardView() {
  const status = board.use((s) => s.status);
  const panel = ui.use((s) => s.panel);
  const linking = ui.use((s) => s.linkingRoomId);
  const votePick = ui.use((s) => s.votePick);
  const voteFrames = ui.use((s) => s.voteDraft.frameIds.length);
  const meP = useMe();
  const roomId = meP?.roomId ?? null;
  const rooms = board.use((s) => s.rooms);
  const fitted = useRef(false);

  // Доска закрылась (удалена, вход не удался) — звонок без кнопок не должен продолжаться.
  useEffect(() => () => leaveCall(), []);

  // Первый вход: показать первый шаг ретро (или всю доску).
  useEffect(() => {
    if (status !== 'ready' || fitted.current) return;
    fitted.current = true;
    const els = Object.values(board.get().elements);
    const frames = els.filter((e) => e.type === 'frame').sort((a, b) => a.x - b.x || a.y - b.y);
    const myRoom = roomId ? board.get().rooms.rooms.find((r) => r.id === roomId) : null;
    if (myRoom) ui.set({ chatTab: 'room' });
    // После обновления страницы возвращаем человека туда, где он смотрел.
    const saved = readCamera(board.get().boardId);
    if (saved) {
      view.set({ camera: saved });
      return;
    }
    if (myRoom?.areaId && board.get().elements[myRoom.areaId]) {
      showRoomArea(myRoom);
      return;
    }
    if (frames[0]) {
      const f = frames[0];
      fitRect({ x: f.x, y: f.y, w: f.w, h: f.h }, { padding: 40, maxZoom: 2, animate: false });
    } else {
      const b = boundsOf(els);
      if (b) fitRect(b, { animate: false, maxZoom: 1 });
      else view.set({ camera: { x: view.get().width / 2, y: view.get().height / 2, zoom: 1 } });
    }
  }, [status]); // eslint-disable-line react-hooks/exhaustive-deps

  // Запоминаем, куда смотрит человек (в пределах вкладки).
  useEffect(() => {
    const id = board.get().boardId;
    if (!id) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const unsub = view.subscribe(() => {
      clearTimeout(t);
      t = setTimeout(() => saveCamera(id, view.get().camera), 400);
    });
    return () => {
      unsub();
      clearTimeout(t);
    };
  }, []);

  // Переход в комнату: камера летит к её области, звонок переезжает в канал комнаты.
  const prevRoom = useRef<string | null>(roomId);
  useEffect(() => {
    if (status !== 'ready') return;
    if (prevRoom.current !== roomId) {
      const entered = roomId ? board.get().rooms.rooms.find((r) => r.id === roomId) : null;
      if (entered) showRoomArea(entered);
      if (roomId) ui.set({ chatTab: 'room' });
      else ui.set({ chatTab: 'main' });
      prevRoom.current = roomId;
    }
    void syncChannel();
  }, [roomId, status]);

  // Горячие клавиши (по физическим клавишам — работают и в русской раскладке).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return;
      // Пока открыто окно, клавиши доски (Delete, Escape, стрелки) не трогают то, что под ним.
      if (document.querySelector('.modal-back')) return;
      const mod = e.metaKey || e.ctrlKey;
      const code = e.code;
      if (code === 'Space') {
        if (!e.repeat) ui.set({ spaceDown: true });
        e.preventDefault();
        return;
      }
      if (mod && code === 'KeyZ') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && code === 'KeyY') {
        e.preventDefault();
        redo();
        return;
      }
      if (mod && code === 'KeyD') {
        e.preventDefault();
        duplicateSelection();
        return;
      }
      if (mod && code === 'KeyA') {
        e.preventDefault();
        selectAll();
        return;
      }
      if (mod) return;
      if (code === 'Delete' || code === 'Backspace') {
        e.preventDefault();
        deleteSelection();
        return;
      }
      if (code === 'Escape') {
        const u = ui.get();
        if (u.linkingRoomId) ui.set({ linkingRoomId: null });
        else if (u.votePick) ui.set({ votePick: null });
        else if (u.timerOpen) ui.set({ timerOpen: false });
        else if (u.selection.length) ui.set({ selection: [] });
        else if (u.tool !== 'select') ui.set({ tool: 'select' });
        else if (u.panel) ui.set({ panel: null });
        return;
      }
      if (code === 'Enter') {
        const sel = ui.get().selection;
        const el = sel.length === 1 ? board.get().elements[sel[0]] : undefined;
        if (el && (el.type === 'sticky' || el.type === 'text' || el.type === 'shape') && canEdit(el) && !el.locked) {
          e.preventDefault();
          ui.set({ editingId: el.id });
        }
        return;
      }
      if (e.shiftKey && code === 'Digit1') {
        fitAll();
        return;
      }
      if (e.shiftKey && code === 'Digit2') {
        const els = ui.get().selection.map((id) => board.get().elements[id]).filter(Boolean);
        const b = boundsOf(els);
        if (b) fitRect(b, { maxZoom: 2 });
        return;
      }
      if (code === 'Equal' || code === 'NumpadAdd') {
        zoomAt(view.get().width / 2, view.get().height / 2, 1.25);
        return;
      }
      if (code === 'Minus' || code === 'NumpadSubtract') {
        zoomAt(view.get().width / 2, view.get().height / 2, 0.8);
        return;
      }
      const step = e.shiftKey ? 20 : 2;
      if (code === 'ArrowLeft') return void (e.preventDefault(), nudge(-step, 0));
      if (code === 'ArrowRight') return void (e.preventDefault(), nudge(step, 0));
      if (code === 'ArrowUp') return void (e.preventDefault(), nudge(0, -step));
      if (code === 'ArrowDown') return void (e.preventDefault(), nudge(0, step));
      const tools: Record<string, Parameters<typeof ui.set>[0]> = {
        KeyV: { tool: 'select' },
        KeyH: { tool: 'hand', selection: [] },
        KeyN: { tool: 'sticky', selection: [] },
        KeyS: { tool: 'sticky', selection: [] },
        KeyT: { tool: 'text', selection: [] },
        KeyR: { tool: 'shape', selection: [] },
        KeyG: { tool: 'garland', selection: [] },
        KeyE: { tool: 'art', selection: [] },
      };
      if (tools[code]) {
        ui.set(tools[code]);
        return;
      }
      if (code === 'KeyF' && meP?.isHost) ui.set({ tool: 'frame', selection: [] });
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') ui.set({ spaceDown: false });
    };
    const onBlur = () => ui.set({ spaceDown: false });
    // ⌘C и ⌘V — через события буфера: так видно и ссылку, скопированную в другой вкладке.
    const boardBusy = (e: Event) => isTyping(e.target) || isTyping(document.activeElement) || !!document.querySelector('.modal-back');
    const onCopy = (e: ClipboardEvent) => {
      // Выделен обычный текст (например, в чате) — копируется он, а не элементы доски.
      if (boardBusy(e) || !e.clipboardData || !window.getSelection()?.isCollapsed) return;
      if (copySelection(e.clipboardData)) e.preventDefault();
    };
    const onPaste = (e: ClipboardEvent) => {
      if (boardBusy(e) || !e.clipboardData) return;
      e.preventDefault();
      pasteFrom(e.clipboardData);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    window.addEventListener('copy', onCopy);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('copy', onCopy);
      window.removeEventListener('paste', onPaste);
    };
  }, [meP?.isHost]);

  return (
    <div className="board-screen">
      <ArtDefs />
      <Canvas />
      <TopLeft />
      <TopCenter />
      <TopRight />
      <Toolbar />
      <FramesNav />
      <ZoomControls />
      {panel && (
        <aside className={`ui-layer panel side-panel${votePick ? ' is-picking' : ''}`} onPointerDown={(e) => e.stopPropagation()}>
          <div className="side-head">
            <h2>{PANEL_TITLES[panel]}</h2>
            <button type="button" className="icon-btn" onClick={() => ui.set({ panel: null })} aria-label="Закрыть панель">
              <X size={18} />
            </button>
          </div>
          <div className="side-body no-canvas-wheel">
            {panel === 'chat' && <ChatPanel />}
            {panel === 'rooms' && <RoomsPanel />}
            {panel === 'vote' && <VotePanel />}
            {panel === 'people' && <PeoplePanel />}
          </div>
        </aside>
      )}
      {votePick && (
        <div className="ui-layer link-banner">
          {votePick === 'area'
            ? 'Зажмите и обведите место для голосования'
            : `Кликайте по рамкам и зонам, где голосуем${voteFrames ? ` · выбрано ${voteFrames}` : ''}`}
          <button type="button" className="pill-link" onClick={() => ui.set({ votePick: null })}>
            {votePick === 'frames' ? 'Готово' : 'Отмена'}
          </button>
        </div>
      )}
      {linking && (
        <div className="ui-layer link-banner">
          Кликните по области на доске для «{rooms.rooms.find((r) => r.id === linking)?.name}»
          <button type="button" className="pill-link" onClick={() => ui.set({ linkingRoomId: null })}>
            Отмена
          </button>
        </div>
      )}
      {status === 'reconnecting' && (
        <div className="ui-layer offline-banner">
          <WifiOff size={16} /> Нет связи с сервером — переподключаюсь…
        </div>
      )}
      <RoomInvite />
      <Toasts />
    </div>
  );
}

/** Приглашение в комнату, когда ведущий открыл комнаты (если не переносит автоматически). */
function RoomInvite() {
  const rooms = board.use((s) => s.rooms);
  const participants = board.use((s) => s.participants);
  const dismissed = ui.use((s) => s.inviteDismissed);
  const meP = useMe();
  if (!meP || meP.isHost || rooms.status !== 'open' || meP.roomId) return null;
  const room = rooms.rooms.find((r) => r.memberIds.includes(meP.id));
  if (!room || dismissed === rooms.openedAt) return null;
  const members = room.memberIds.map((id) => participants[id]).filter(Boolean);
  return (
    <Modal onClose={() => ui.set({ inviteDismissed: rooms.openedAt })} width={400}>
      <div className="invite" style={{ ['--room' as string]: room.color }}>
        <div className="invite-icon">
          <DoorOpen size={28} />
        </div>
        <h2>Вас пригласили в «{room.name}»</h2>
        <p className="muted">Обсудите задание группой. Вернуться в общую комнату можно в любой момент.</p>
        <div className="invite-people">
          {members.map((p) => (
            <Avatar key={p.id} p={p} size={30} ring />
          ))}
        </div>
        <button type="button" className="btn btn-primary btn-block btn-lg" onClick={() => void api.enterRoom(room.id)}>
          Присоединиться
        </button>
        <button type="button" className="btn btn-ghost btn-block" onClick={() => ui.set({ inviteDismissed: rooms.openedAt })}>
          Позже
        </button>
      </div>
    </Modal>
  );
}

