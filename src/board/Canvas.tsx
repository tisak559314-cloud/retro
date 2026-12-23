// Бесконечная доска: панорама, масштаб, выделение, перетаскивание, создание элементов.
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { BoardElement, ElementPatch, Participant, RoomsState } from '../../shared/types.ts';
import { Pencil } from 'lucide-react';
import { artSize } from './Art.tsx';
import { editLinkAt } from './actions.ts';
import { dotOf, isOnce, keepIn, landing, questionOf, type Question } from '../../shared/once.ts';
import { DEFAULT_STICKY, DOT_SIZE, ROOM_COLORS, STICKY_SIZE } from '../../shared/palette.ts';
import { randomId } from '../lib/identity.ts';
import {
  addElements,
  api,
  board,
  canEdit,
  deleteElements,
  hideCursor,
  nextZ,
  patchElements,
  sendCursor,
  useMe,
} from '../state/board.ts';
import { toast, ui } from '../state/ui.ts';
import { cancelFly, panBy, screenToWorld, setCamera, view, zoomAt, type Camera } from '../state/view.ts';
import { ElementView, type VoteProps } from './ElementView.tsx';
import { Cursors } from './Cursors.tsx';
import { askText } from '../ui/Dialogs.tsx';
import { ContextToolbar } from './ContextToolbar.tsx';
import { hasVoteText, isVoteTarget, voteScopeRects } from '../../shared/vote.ts';
import type { VoteRect } from '../../shared/types.ts';

type Handle = 'nw' | 'ne' | 'sw' | 'se';

type Gesture =
  | { kind: 'pan'; sx: number; sy: number; cam: Camera }
  | { kind: 'pending'; sx: number; sy: number; cam: Camera; elId: string | null }
  | { kind: 'marquee'; wx: number; wy: number; base: string[]; before: string[] }
  | { kind: 'voteArea'; wx: number; wy: number }
  | { kind: 'votePickTap'; sx: number; sy: number; cam: Camera; areaId: string | null }
  | {
      kind: 'move';
      ids: string[];
      start: Map<string, { x: number; y: number }>;
      wx: number;
      wy: number;
      sx: number;
      sy: number;
      moved: boolean;
      prev: ElementPatch[];
      dot: BoardElement | null;
      clickId: string;
      wasSelected: boolean;
      shift: boolean;
      /** Кружки-ответы: каждый не выходит за карточку своего вопроса. */
      holds?: Map<string, Question>;
    }
  | { kind: 'resize'; id: string; handle: Handle; orig: BoardElement; wx: number; wy: number; prev: ElementPatch[] }
  | { kind: 'pinch'; d0: number; cam: Camera; mx: number; my: number };

const DRAG_THRESHOLD = 4;

function contains(outer: BoardElement, inner: BoardElement) {
  return inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;
}

function rectFrom(ax: number, ay: number, bx: number, by: number) {
  return { x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay) };
}

/**
 * Что попало под рамку выделения: всё, чего она коснулась.
 * Начали внутри доски — выбираем то, что на ней лежит (без самой доски и закреплённого фона).
 * Начали снаружи — доски берём целиком, их содержимое отдельно не выделяем.
 */
function pickInMarquee(els: Record<string, BoardElement>, sx: number, sy: number, r: VoteRect): string[] {
  const all = Object.values(els);
  const inside = all.some((f) => f.type === 'frame' && sx >= f.x && sx <= f.x + f.w && sy >= f.y && sy <= f.y + f.h);
  const hit = all.filter(
    (e) =>
      e.x <= r.x + r.w && e.x + e.w >= r.x && e.y <= r.y + r.h && e.y + e.h >= r.y &&
      canEdit(e) && !(inside && (e.locked || e.type === 'frame')),
  );
  const frames = hit.filter((e) => e.type === 'frame');
  return hit.filter((e) => e.type === 'frame' || !frames.some((f) => contains(f, e))).map((e) => e.id);
}

/** Порядок отрисовки: рамки снизу, затем по z. */
function sortElements(els: Record<string, BoardElement>): BoardElement[] {
  return Object.values(els).sort((a, b) => (a.type === 'frame' ? 0 : 1) - (b.type === 'frame' ? 0 : 1) || a.z - b.z);
}

export function Canvas() {
  const ref = useRef<HTMLDivElement>(null);
  const elements = board.use((s) => s.elements);
  const vote = board.use((s) => s.vote);
  const rooms = board.use((s) => s.rooms);
  const participants = board.use((s) => s.participants);
  const meP = useMe();
  const isHost = !!meP?.isHost;
  const selection = ui.use((s) => s.selection);
  const editingId = ui.use((s) => s.editingId);
  const tool = ui.use((s) => s.tool);
  const spaceDown = ui.use((s) => s.spaceDown);
  const linkingRoomId = ui.use((s) => s.linkingRoomId);
  const votePick = ui.use((s) => s.votePick);
  const voteDraft = ui.use((s) => s.voteDraft);
  const panel = ui.use((s) => s.panel);

  const gesture = useRef<Gesture | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [panning, setPanning] = useState(false);
  /** Ссылка под нажатием: откроется, если отпустили без движения. */
  const pressedLink = useRef<{ href: string; x: number; y: number } | null>(null);
  const openTimer = useRef(0);
  const lastOpen = useRef({ href: '', at: 0 });

  const sorted = useMemo(() => sortElements(elements), [elements]);
  const selSet = useMemo(() => new Set(selection), [selection]);

  // ── голосование: за что можно голосовать и сколько голосов ──
  const voteFor = useMemo(() => {
    if (!vote) return null;
    return (el: BoardElement): VoteProps | null => {
      if (el.type !== 'sticky' && el.type !== 'shape' && el.type !== 'text') return null;
      const total0 = vote.totals ? vote.totals[el.id] || 0 : 0;
      const mine = vote.mine[el.id] || 0;
      // Пустые заготовки и объекты вне зоны не участвуют — если голосов на них уже нет.
      const eligible = isVoteTarget(el, vote.settings, elements) && hasVoteText(el);
      if (!eligible && !total0 && !mine) return null;
      const total = vote.totals ? vote.totals[el.id] || 0 : null;
      if (vote.status === 'ended' && !total) return null;
      return { active: vote.status === 'active', canAdd: eligible, mine, total, ended: vote.status === 'ended' };
    };
  }, [vote, elements]);

  // ── зона голосования: идёт голосование или ведущий его настраивает ──
  const voteSpot = useMemo((): { rects: VoteRect[]; preview: boolean } | null => {
    if (vote?.status === 'active') {
      const rects = voteScopeRects(vote.settings, elements);
      return rects ? { rects, preview: false } : null;
    }
    if (!vote && isHost && (panel === 'vote' || votePick)) {
      const rects = voteScopeRects(voteDraft, elements);
      return rects?.length ? { rects, preview: true } : null;
    }
    return null;
  }, [vote, elements, isHost, panel, votePick, voteDraft]);

  const local = (e: { clientX: number; clientY: number }) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  // ── создание элементов ──
  const zoneColorAt = useCallback((wx: number, wy: number): string | null => {
    const els = sortElements(board.get().elements);
    for (let i = els.length - 1; i >= 0; i--) {
      const e = els[i];
      if (e.stickyColor && wx >= e.x && wx <= e.x + e.w && wy >= e.y && wy <= e.y + e.h) return e.stickyColor;
    }
    return null;
  }, []);

  const createAt = useCallback(
    (kind: 'sticky' | 'text' | 'shape' | 'garland' | 'art' | 'frame', wx: number, wy: number) => {
      const myId = board.get().myId || undefined;
      let el: BoardElement;
      if (kind === 'sticky') {
        el = {
          id: randomId(), type: 'sticky', x: Math.round(wx - STICKY_SIZE / 2), y: Math.round(wy - STICKY_SIZE / 2), w: STICKY_SIZE, h: STICKY_SIZE, z: nextZ(),
          color: zoneColorAt(wx, wy) || ui.get().stickyColor || DEFAULT_STICKY, text: '', authorId: myId,
        };
      } else if (kind === 'text') {
        el = { id: randomId(), type: 'text', x: Math.round(wx), y: Math.round(wy - 17), w: 360, h: 34, z: nextZ(), text: '', fontSize: 24, textColor: '#050038', authorId: myId };
      } else if (kind === 'shape') {
        el = {
          id: randomId(), type: 'shape', x: Math.round(wx - 120), y: Math.round(wy - 80), w: 240, h: 160, z: nextZ(), text: '', color: '#E9EEFF',
          radius: 16, fontSize: 18, align: 'center', vAlign: 'middle', authorId: myId,
        };
      } else if (kind === 'garland') {
        el = { id: randomId(), type: 'garland', x: Math.round(wx - 300), y: Math.round(wy - 28), w: 600, h: 56, z: nextZ(), authorId: myId };
      } else if (kind === 'art') {
        const art = ui.get().artKind;
        const { w, h } = artSize(art, STICKY_SIZE);
        el = { id: randomId(), type: 'art', art, x: Math.round(wx - w / 2), y: Math.round(wy - h / 2), w, h, z: nextZ(), authorId: myId };
      } else {
        const n = Object.values(board.get().elements).filter((e) => e.type === 'frame').length + 1;
        el = { id: randomId(), type: 'frame', x: Math.round(wx - 800), y: Math.round(wy - 470), w: 1600, h: 940, z: nextZ(), color: '#FFFFFF', title: `Рамка ${n}` };
      }
      addElements([el]);
      ui.set({ selection: [el.id], editingId: kind === 'frame' || kind === 'garland' || kind === 'art' ? null : el.id, tool: 'select' });
    },
    [zoneColorAt],
  );

  // Браузер может прокрутить контейнер доски, когда фокус уходит на поле или кнопку у края.
  // Тогда клики попадают мимо — возвращаем прокрутку на место.
  useEffect(() => {
    const node = ref.current!;
    const reset = () => {
      if (node.scrollLeft || node.scrollTop) {
        node.scrollLeft = 0;
        node.scrollTop = 0;
      }
    };
    node.addEventListener('scroll', reset);
    return () => node.removeEventListener('scroll', reset);
  }, []);

  // ── колесо и жесты трекпада ──
  useEffect(() => {
    const node = ref.current!;
    const onWheel = (e: WheelEvent) => {
      if ((e.target as HTMLElement).closest('.no-canvas-wheel')) return;
      e.preventDefault();
      const p = local(e);
      if (e.ctrlKey || e.metaKey) {
        const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
        zoomAt(p.x, p.y, Math.exp(-delta * 0.0045));
      } else {
        const k = e.deltaMode === 1 ? 16 : 1;
        if (e.shiftKey && !e.deltaX) panBy(-e.deltaY * k, 0);
        else panBy(-e.deltaX * k, -e.deltaY * k);
      }
    };
    let gScale = 1;
    const onGestureStart = (e: Event) => {
      e.preventDefault();
      gScale = 1;
    };
    const onGestureChange = (e: Event) => {
      e.preventDefault();
      const ge = e as Event & { scale: number; clientX: number; clientY: number };
      const p = local(ge);
      zoomAt(p.x, p.y, ge.scale / gScale);
      gScale = ge.scale;
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    node.addEventListener('gesturestart', onGestureStart);
    node.addEventListener('gesturechange', onGestureChange);
    return () => {
      node.removeEventListener('wheel', onWheel);
      node.removeEventListener('gesturestart', onGestureStart);
      node.removeEventListener('gesturechange', onGestureChange);
    };
  }, []);

  // ── указатель ──
  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('.ui-layer')) return;
    const node = ref.current!;
    const p = local(e);
    pointers.current.set(e.pointerId, p);
    cancelFly();
    if (ui.get().linkPen) ui.set({ linkPen: null });

    // Два пальца на сенсорном экране — масштаб.
    if (pointers.current.size === 2) {
      // Первый палец что-то тянул — отменяем это, иначе останется полуготовое действие.
      const g0 = gesture.current;
      if (g0?.kind === 'move' && g0.dot) {
        const id = g0.dot.id;
        board.set((st) => {
          const n = { ...st.elements };
          delete n[id];
          return { elements: n };
        });
      } else if ((g0?.kind === 'move' && g0.moved) || g0?.kind === 'resize') {
        patchElements(g0.prev, { record: false });
      }
      if (g0?.kind === 'marquee') ui.set({ selection: g0.before });
      releaseDot();
      if (g0?.kind === 'marquee' || g0?.kind === 'voteArea') setMarquee(null);
      setPanning(false);
      const [a, b] = [...pointers.current.values()];
      gesture.current = { kind: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), cam: view.get().camera, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
      return;
    }
    if (pointers.current.size > 2) return;

    try {
      node.setPointerCapture(e.pointerId);
    } catch {
      /* указатель уже отпущен */
    }
    const linkEl = (e.target as HTMLElement).closest('[data-link]') as HTMLElement | null;
    pressedLink.current = linkEl && e.button === 0 && !e.shiftKey && canOpenLinks() ? { href: linkEl.dataset.link!, ...p } : null;
    const w = screenToWorld(p.x, p.y);
    const target = (e.target as HTMLElement).closest('[data-id]') as HTMLElement | null;
    const targetId = target?.dataset.id || null;
    const els = board.get().elements;
    const el = targetId ? els[targetId] : undefined;

    // Закончить редактирование текста кликом мимо.
    if (ui.get().editingId && ui.get().editingId !== targetId) ui.set({ editingId: null });

    if (e.button === 1 || e.button === 2 || ui.get().tool === 'hand' || ui.get().spaceDown) {
      gesture.current = { kind: 'pan', sx: p.x, sy: p.y, cam: view.get().camera };
      setPanning(true);
      return;
    }
    if (e.button !== 0) return;

    // Зона голосования: ведущий кликает рамки или обводит область.
    const pickMode = ui.get().votePick;
    if (pickMode === 'area') {
      gesture.current = { kind: 'voteArea', wx: w.x, wy: w.y };
      setMarquee({ x: w.x, y: w.y, w: 0, h: 0 });
      return;
    }
    if (pickMode === 'frames') {
      // Выбор — по отпусканию: так можно двигать доску пальцем и масштабировать двумя.
      const area = el && isVoteArea(el) ? el : findVoteAreaAt(w.x, w.y);
      gesture.current = { kind: 'votePickTap', sx: p.x, sy: p.y, cam: view.get().camera, areaId: area?.id || null };
      return;
    }

    // Привязка области к комнате.
    if (ui.get().linkingRoomId) {
      const roomId = ui.get().linkingRoomId!;
      const pick = el || findAreaAt(w.x, w.y);
      ui.set({ linkingRoomId: null });
      if (pick) {
        void api.rooms({ type: 'setArea', roomId, areaId: pick.id }).then((r) => r.ok && toast('Область комнаты привязана', 'success'));
      }
      return;
    }

    const t = ui.get().tool;
    if (t === 'sticky' || t === 'text' || t === 'shape' || t === 'garland' || t === 'art' || t === 'frame') {
      createAt(t, w.x, w.y);
      return;
    }

    // Ручка изменения размера.
    const handle = (e.target as HTMLElement).closest('[data-handle]') as HTMLElement | null;
    if (handle) {
      const id = ui.get().selection[0];
      const orig = els[id];
      if (orig) {
        gesture.current = {
          kind: 'resize', id, handle: handle.dataset.handle as Handle, orig, wx: w.x, wy: w.y,
          prev: [{ id, x: orig.x, y: orig.y, w: orig.w, h: orig.h }],
        };
      }
      return;
    }

    // Фасилитатор нажимает плашку таймера — таймер стартует.
    if (el?.timerMin && meP?.isHost && !e.shiftKey) {
      gesture.current = { kind: 'pending', sx: p.x, sy: p.y, cam: view.get().camera, elId: el.id };
      return;
    }

    // Лоток с кружками: берём новый кружок и сразу тянем.
    if (el?.type === 'dispenser' && !(meP?.isHost && e.altKey)) {
      const pad = el.spawn === 'sticky';
      // В ряду кружки нарисованы крупно — такой же и берём.
      const size = pad ? STICKY_SIZE : el.look === 'row' ? 30 : DOT_SIZE;
      const dot: BoardElement = pad
        ? { id: randomId(), type: 'sticky', x: Math.round(w.x - size / 2), y: Math.round(w.y - size / 2), w: size, h: size, z: nextZ(), color: el.color, text: '', authorId: meP?.id }
        : { id: randomId(), type: 'dot', x: Math.round(w.x - size / 2), y: Math.round(w.y - size / 2), w: size, h: size, z: nextZ(), color: el.color, authorId: meP?.id };
      const q = isOnce(el) ? questionOf(el, els) : null;
      if (q) {
        dot.from = el.id;
        ui.set({ dotCard: q.card, heldDot: { id: dot.id, from: el.id } });
      }
      board.set((s) => ({ elements: { ...s.elements, [dot.id]: dot } }));
      gesture.current = {
        holds: q ? new Map([[dot.id, q]]) : undefined,
        kind: 'move', ids: [dot.id], start: new Map([[dot.id, { x: dot.x, y: dot.y }]]), wx: w.x, wy: w.y, sx: p.x, sy: p.y,
        moved: false, prev: [], dot, clickId: dot.id, wasSelected: false, shift: false,
      };
      ui.set({ selection: [] });
      return;
    }

    if (el && canEdit(el) && !el.locked) {
      let sel = ui.get().selection;
      const wasSelected = sel.includes(el.id);
      if (e.shiftKey) sel = wasSelected ? sel : [...sel, el.id];
      else if (!wasSelected) sel = [el.id];
      ui.set({ selection: sel });
      // Двигаем выделенное; у рамки — вместе с содержимым.
      const movable = sel.map((id) => els[id]).filter((x): x is BoardElement => !!x && canEdit(x) && !x.locked);
      const ids = new Set(movable.map((x) => x.id));
      for (const f of movable.filter((x) => x.type === 'frame')) {
        for (const c of Object.values(els)) if (c.type !== 'frame' && contains(f, c)) ids.add(c.id);
      }
      const start = new Map<string, { x: number; y: number }>();
      const holds = new Map<string, Question>();
      for (const id of ids) {
        start.set(id, { x: els[id].x, y: els[id].y });
        const src = els[id].type === 'dot' && els[id].from ? els[els[id].from!] : undefined;
        const q = isOnce(src) ? questionOf(src, els) : null;
        // Карточку двигают вместе с кружками — тогда не держим.
        if (q && !ids.has(q.card.id)) holds.set(id, q);
      }
      gesture.current = {
        kind: 'move', ids: [...ids], start, wx: w.x, wy: w.y, sx: p.x, sy: p.y, moved: false,
        prev: [...ids].map((id) => ({ id, x: els[id].x, y: els[id].y })), dot: null, clickId: el.id, wasSelected, shift: e.shiftKey, holds,
      };
      return;
    }

    if (e.shiftKey) {
      const before = ui.get().selection;
      gesture.current = { kind: 'marquee', wx: w.x, wy: w.y, base: before, before };
      setMarquee({ x: w.x, y: w.y, w: 0, h: 0 });
      return;
    }
    gesture.current = { kind: 'pending', sx: p.x, sy: p.y, cam: view.get().camera, elId: el?.id || null };
  };

  /** Рисует рамку и сразу подсвечивает то, что под неё попало. */
  const updateMarquee = (g: Extract<Gesture, { kind: 'marquee' }>, w: { x: number; y: number }) => {
    const r = rectFrom(g.wx, g.wy, w.x, w.y);
    setMarquee(r);
    const next = [...new Set([...g.base, ...pickInMarquee(board.get().elements, g.wx, g.wy, r)])];
    const cur = ui.get().selection;
    if (next.length !== cur.length || next.some((id, i) => id !== cur[i])) ui.set({ selection: next });
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const p = local(e);
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, p);
    const w = screenToWorld(p.x, p.y);
    if (e.pointerType !== 'touch') sendCursor(w.x, w.y);
    const g = gesture.current;
    if (!g) {
      if (e.pointerType === 'mouse') hoverLink(e.target as HTMLElement);
      return;
    }

    if (g.kind === 'pinch') {
      if (pointers.current.size < 2) return;
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const zoom = Math.min(4, Math.max(0.03, g.cam.zoom * (d / Math.max(1, g.d0))));
      const k = zoom / g.cam.zoom;
      setCamera({ zoom, x: mx - (g.mx - g.cam.x) * k, y: my - (g.my - g.cam.y) * k });
      return;
    }
    if (g.kind === 'pan') {
      setCamera({ ...g.cam, x: g.cam.x + p.x - g.sx, y: g.cam.y + p.y - g.sy });
      return;
    }
    if (g.kind === 'pending' || g.kind === 'votePickTap') {
      if (Math.hypot(p.x - g.sx, p.y - g.sy) > DRAG_THRESHOLD) {
        // Мышью и трекпадом тянем рамку выделения; пальцем по экрану — двигаем доску.
        if (g.kind === 'pending' && e.pointerType !== 'touch') {
          const s = screenToWorld(g.sx, g.sy);
          const next: Gesture = { kind: 'marquee', wx: s.x, wy: s.y, base: [], before: ui.get().selection };
          gesture.current = next;
          updateMarquee(next, w);
          return;
        }
        gesture.current = { kind: 'pan', sx: g.sx, sy: g.sy, cam: g.cam };
        setPanning(true);
        setCamera({ ...g.cam, x: g.cam.x + p.x - g.sx, y: g.cam.y + p.y - g.sy });
      }
      return;
    }
    if (g.kind === 'marquee') {
      updateMarquee(g, w);
      return;
    }
    if (g.kind === 'voteArea') {
      setMarquee(rectFrom(g.wx, g.wy, w.x, w.y));
      return;
    }
    if (g.kind === 'move') {
      if (!g.moved && Math.hypot(p.x - g.sx, p.y - g.sy) < DRAG_THRESHOLD) return;
      if (!g.moved && !g.dot && g.ids.length === 1 && g.holds?.size) ui.set({ dotCard: g.holds.get(g.ids[0])!.card });
      g.moved = true;
      const dx = w.x - g.wx;
      const dy = w.y - g.wy;
      const place = (id: string) => {
        const s = g.start.get(id)!;
        const at = { x: Math.round(s.x + dx), y: Math.round(s.y + dy) };
        const q = g.holds?.get(id);
        const d = q && board.get().elements[id];
        return d ? keepIn(q.card, { ...at, w: d.w, h: d.h }) : at;
      };
      if (g.dot) {
        board.set((st) => {
          const d = st.elements[g.dot!.id];
          return d ? { elements: { ...st.elements, [d.id]: { ...d, ...place(d.id) } } } : {};
        });
        return;
      }
      patchElements(
        g.ids.map((id) => ({ id, ...place(id) })),
        { live: true },
      );
      return;
    }
    if (g.kind === 'resize') {
      const o = g.orig;
      const dx = w.x - g.wx;
      const dy = w.y - g.wy;
      let { x, y, w: ww, h: hh } = o;
      const min = o.type === 'text' ? 40 : 30;
      if (g.handle.includes('e')) ww = Math.max(min, o.w + dx);
      if (g.handle.includes('s')) hh = Math.max(min, o.h + dy);
      if (g.handle.includes('w')) {
        ww = Math.max(min, o.w - dx);
        x = o.x + o.w - ww;
      }
      if (g.handle.includes('n')) {
        hh = Math.max(min, o.h - dy);
        y = o.y + o.h - hh;
      }
      if (o.type === 'sticky' && !e.shiftKey) {
        // Стикер остаётся квадратным; Shift — свободно.
        const s = Math.max(ww, hh);
        if (g.handle.includes('w')) x = o.x + o.w - s;
        if (g.handle.includes('n')) y = o.y + o.h - s;
        ww = hh = s;
      } else if (o.type === 'art' && !e.shiftKey) {
        // Рисунок сохраняет пропорции.
        const k = Math.max(ww / o.w, hh / o.h);
        ww = o.w * k;
        hh = o.h * k;
        if (g.handle.includes('w')) x = o.x + o.w - ww;
        if (g.handle.includes('n')) y = o.y + o.h - hh;
      }
      patchElements([{ id: o.id, x: Math.round(x), y: Math.round(y), w: Math.round(ww), h: Math.round(hh) }], { live: true });
    }
  };

  /** Ссылки открываем только обычным указателем: не во время выбора зоны и не другим инструментом. */
  const canOpenLinks = () => {
    const u = ui.get();
    return u.tool === 'select' && !u.spaceDown && !u.votePick && !u.linkingRoomId;
  };

  /** Мышь над ссылкой, которую можно править, — показываем рядом карандаш. */
  const hoverLink = (target: HTMLElement) => {
    if (target.closest('.link-pen')) return keepPen();
    const a = target.closest('[data-link]') as HTMLElement | null;
    const box = a?.closest('[data-id]') as HTMLElement | null;
    const el = box ? board.get().elements[box.dataset.id!] : undefined;
    if (!a || !box || !el || el.locked || !canEdit(el) || !canOpenLinks() || board.get().vote?.status === 'active') return dropPen();
    // Ссылка в несколько строк — карандаш у конца последней.
    const rects = a.getClientRects();
    const r = rects[rects.length - 1];
    // Издалека текст всё равно не прочитать.
    if (!r || r.height < 7) return dropPen();
    keepPen();
    const index = a.classList.contains('link-badge') ? -1 : [...box.querySelectorAll('.el-link')].indexOf(a);
    const cur = ui.get().linkPen;
    if (cur?.id === el.id && cur.index === index) return;
    const p = local({ clientX: r.right, clientY: r.top + r.height / 2 });
    const w = screenToWorld(p.x, p.y);
    ui.set({ linkPen: { id: el.id, index, x: w.x, y: w.y } });
  };

  const openPressedLink = (e: React.PointerEvent, g: Gesture): boolean => {
    const link = pressedLink.current;
    pressedLink.current = null;
    if (!link || (g.kind !== 'pending' && g.kind !== 'move')) return false;
    const p = local(e);
    if ((g.kind === 'move' && g.moved) || Math.hypot(p.x - link.x, p.y - link.y) > DRAG_THRESHOLD) return false;
    // Идёт голосование — нажатие на идею это голос, даже если в ней есть ссылка.
    const { vote, elements: els } = board.get();
    const id = g.kind === 'move' ? g.clickId : g.elId;
    const el = id ? els[id] : undefined;
    if (vote?.status === 'active' && el && isVoteTarget(el, vote.settings, els) && hasVoteText(el)) return false;
    const go = () => {
      // Двойной щелчок не открывает одну ссылку дважды.
      const now = Date.now();
      if (lastOpen.current.href === link.href && now - lastOpen.current.at < 600) return;
      lastOpen.current = { href: link.href, at: now };
      window.open(link.href, '_blank', 'noopener,noreferrer');
    };
    clearTimeout(openTimer.current);
    // Свой стикер можно править двойным щелчком — даём на него время, прежде чем открыть ссылку.
    if (g.kind === 'move') openTimer.current = window.setTimeout(go, 280);
    else go();
    return true;
  };

  const endGesture = (e: React.PointerEvent, cancelled = false) => {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (!g) return;
    if (!cancelled && openPressedLink(e, g)) {
      gesture.current = null;
      setPanning(false);
      return;
    }
    if (g.kind === 'pinch') {
      if (pointers.current.size < 2) gesture.current = null;
      return;
    }
    gesture.current = null;
    setPanning(false);
    releaseDot();
    const els = board.get().elements;

    if (g.kind === 'pending') {
      if (cancelled) return;
      const el = g.elId ? els[g.elId] : undefined;
      if (el && voteClick(el)) return;
      if (el?.timerMin && meP?.isHost) {
        void api.timer({ type: 'start', durationMs: el.timerMin * 60_000 }).then((r) => r.ok && toast(`Таймер: ${el.timerMin} мин`, 'success'));
        return;
      }
      // Клик по закреплённому элементу: фасилитатор его выделяет (чтобы открепить), остальные — снимают выделение.
      ui.set({ selection: el && meP?.isHost ? [el.id] : [] });
      return;
    }
    if (g.kind === 'votePickTap') {
      if (cancelled || !g.areaId) return;
      const id = g.areaId;
      ui.set((s) => {
        const ids = s.voteDraft.frameIds;
        const frameIds = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
        return { voteDraft: { ...s.voteDraft, scope: 'frames', frameIds } };
      });
      return;
    }
    if (g.kind === 'voteArea') {
      setMarquee(null);
      if (cancelled) return;
      const w = screenToWorld(local(e).x, local(e).y);
      const r = { x: Math.round(Math.min(g.wx, w.x)), y: Math.round(Math.min(g.wy, w.y)), w: Math.round(Math.abs(w.x - g.wx)), h: Math.round(Math.abs(w.y - g.wy)) };
      // Случайный клик вместо обводки — ждём настоящую область (и не меньше, чем примет сервер).
      if (r.w * view.get().camera.zoom < 24 || r.h * view.get().camera.zoom < 24 || r.w < 20 || r.h < 20) {
        toast('Обведите область: зажмите и протяните', 'info');
        return;
      }
      ui.set((s) => ({ votePick: null, voteDraft: { ...s.voteDraft, scope: 'area', area: r } }));
      return;
    }
    if (g.kind === 'marquee') {
      // Выделение уже обновлялось по ходу движения.
      setMarquee(null);
      if (cancelled) ui.set({ selection: g.before });
      return;
    }
    if (g.kind === 'move') {
      if (g.dot) {
        const d = els[g.dot.id];
        if (!d) return;
        if (cancelled) {
          board.set((st) => {
            const next = { ...st.elements };
            delete next[d.id];
            return { elements: next };
          });
          return;
        }
        // Кружок появился локально — теперь отправляем его всем одной операцией.
        board.set((st) => {
          const next = { ...st.elements };
          delete next[d.id];
          return { elements: next };
        });
        if (d.type === 'sticky') {
          // Просто нажали на стопку — кладём стикер на первое свободное место в зоне рядом.
          let placed = d;
          if (!g.moved) {
            const src = Object.values(els).find((x) => x.type === 'dispenser' && x.spawn === 'sticky' && d.x + d.w / 2 >= x.x && d.x + d.w / 2 <= x.x + x.w && d.y + d.h / 2 >= x.y - 10 && d.y + d.h / 2 <= x.y + x.h + 10);
            if (src) placed = { ...d, ...freeSpot(src, d, els) };
          }
          addElements([placed]);
          ui.set({ selection: [placed.id], editingId: placed.id });
          return;
        }
        const q = g.holds?.get(d.id);
        if (q) dropNewDot(q, d, g.moved);
        else addElements([d]);
        return;
      }
      if (!g.moved) {
        // Идёт голосование — щелчок по идее отдаёт голос (повторный при «один голос за идею» — забирает).
        const clicked = els[g.clickId];
        if (!cancelled && !g.shift && clicked && voteClick(clicked)) {
          ui.set({ selection: g.wasSelected ? ui.get().selection : [] });
          return;
        }
        // Клик без движения по уже выделенному элементу в группе — оставить только его.
        if (g.wasSelected && !g.shift && ui.get().selection.length > 1) ui.set({ selection: [g.clickId] });
        if (g.wasSelected && g.shift) ui.set({ selection: ui.get().selection.filter((id) => id !== g.clickId) });
        return;
      }
      const final = g.ids.filter((id) => els[id]).map((id) => ({ id, x: els[id].x, y: els[id].y }));
      if (cancelled) {
        patchElements(g.prev, { record: false });
        return;
      }
      const q = g.ids.length === 1 ? g.holds?.get(g.ids[0]) : undefined;
      if (q && els[g.ids[0]]) {
        const to = landing(q, els[g.ids[0]]);
        if (to && to !== 'back') {
          patchElements([{ id: g.ids[0], ...to }], { prev: g.prev });
          return;
        }
        // Вернули в лоток — ответ снят; отпустили мимо ответов — кружок возвращается на место.
        patchElements(g.prev, { record: false });
        if (to === 'back') {
          deleteElements([g.ids[0]]);
          ui.set({ selection: [] });
          toast('Кружок убран');
        } else toast('Поставьте кружок на один из ответов');
        return;
      }
      patchElements(final, { prev: g.prev });
      return;
    }
    if (g.kind === 'resize') {
      const el = els[g.id];
      if (!el) return;
      if (cancelled) {
        patchElements(g.prev, { record: false });
        return;
      }
      patchElements([{ id: el.id, x: el.x, y: el.y, w: el.w, h: el.h }], { prev: g.prev });
    }
  };

  /** Щелчок по объекту во время голосования: голос за него. false — объект не участвует. */
  function voteClick(el: BoardElement): boolean {
    const v = board.get().vote;
    if (!v || v.status !== 'active' || ui.get().editingId === el.id) return false;
    if (!isVoteTarget(el, v.settings, board.get().elements) || !hasVoteText(el)) return false;
    const mine = v.mine[el.id] || 0;
    if (mine > 0 && !v.settings.allowMultiple) {
      void api.voteCast(el.id, -1);
      return true;
    }
    const used = Object.values(v.mine).reduce((a, n) => a + n, 0);
    if (used >= v.settings.votesPerUser) {
      toast('Голоса закончились — заберите голос с другой идеи, чтобы отдать его здесь', 'info');
      return true;
    }
    void api.voteCast(el.id, 1);
    return true;
  }

  const onDoubleClick = (e: React.MouseEvent) => {
    clearTimeout(openTimer.current);
    if ((e.target as HTMLElement).closest('.ui-layer')) return;
    // Выбор зоны голосования или области комнаты — двойной щелчок ничего не создаёт.
    if (ui.get().votePick || ui.get().linkingRoomId) return;
    // Во время голосования двойной щелчок по идее — это два голоса, а не редактирование.
    const v0 = board.get().vote;
    if (v0?.status === 'active') {
      const hit0 = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
      const id0 = (hit0?.closest('[data-id]') as HTMLElement | null)?.dataset.id;
      const el0 = id0 ? board.get().elements[id0] : undefined;
      if (el0 && isVoteTarget(el0, v0.settings, board.get().elements) && hasVoteText(el0)) return;
    }
    const p = local(e);
    const w = screenToWorld(p.x, p.y);
    // Канва захватывает указатель при нажатии, поэтому dblclick приходит на неё саму —
    // элемент под курсором ищем по координатам.
    const hit = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
    if (hit?.closest('.ui-layer')) return;
    const target = hit?.closest('[data-id]') as HTMLElement | null;
    const el = target?.dataset.id ? board.get().elements[target.dataset.id] : undefined;
    if (el?.type === 'frame' && meP?.isHost) {
      void askText({ title: 'Название рамки', value: el.title || '', placeholder: 'Например, 03 · Health Check' }).then((title) => {
        if (title !== null && title.trim()) patchElements([{ id: el.id, title: title.trim() }]);
      });
      return;
    }
    if (el && (el.type === 'sticky' || el.type === 'text' || el.type === 'shape') && canEdit(el) && !el.locked) {
      ui.set({ selection: [el.id], editingId: el.id });
      return;
    }
    if (el?.type === 'dot' || el?.type === 'dispenser' || el?.type === 'garland' || el?.type === 'art' || el?.timerMin || hit?.closest('[data-link]')) return;
    // Двойной клик по пустому месту или по фону шаблона — новый стикер.
    createAt('sticky', w.x, w.y);
  };

  /** Рамка или большая зона шаблона — то, что можно выбрать местом голосования. */
  function isVoteArea(e: BoardElement): boolean {
    if (e.type === 'frame') return true;
    return e.type === 'shape' && (!!e.stickyColor || !!e.roomKey || e.w * e.h >= 120_000);
  }

  function findVoteAreaAt(wx: number, wy: number): BoardElement | null {
    // Сначала самая верхняя зона внутри рамки, потом сама рамка.
    const els = sortElements(board.get().elements);
    for (let i = els.length - 1; i >= 0; i--) {
      const e = els[i];
      if (isVoteArea(e) && wx >= e.x && wx <= e.x + e.w && wy >= e.y && wy <= e.y + e.h) return e;
    }
    return null;
  }

  function findAreaAt(wx: number, wy: number): BoardElement | null {
    const els = sortElements(board.get().elements);
    for (let i = els.length - 1; i >= 0; i--) {
      const e = els[i];
      if (e.type === 'shape' && wx >= e.x && wx <= e.x + e.w && wy >= e.y && wy <= e.y + e.h) return e;
    }
    return null;
  }

  // ── выделение: рамка и ручки ──
  const selBox = useMemo(() => {
    const items = selection.map((id) => elements[id]).filter(Boolean) as BoardElement[];
    if (!items.length) return null;
    const x1 = Math.min(...items.map((i) => i.x));
    const y1 = Math.min(...items.map((i) => i.y));
    const x2 = Math.max(...items.map((i) => i.x + i.w));
    const y2 = Math.max(...items.map((i) => i.y + i.h));
    const single = items.length === 1 ? items[0] : null;
    const resizable = !!single && !single.locked && canEdit(single) && single.type !== 'dot' && single.type !== 'dispenser';
    return { x: x1, y: y1, w: x2 - x1, h: y2 - y1, resizable, items };
  }, [selection, elements, meP]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── области комнат ──
  const myRoom = meP?.roomId ? rooms.rooms.find((r) => r.id === meP.roomId) : null;
  const roomAreas = useMemo(() => {
    if (rooms.status !== 'open') return [];
    return rooms.rooms
      .map((r, i) => {
        const a = r.areaId ? elements[r.areaId] : undefined;
        if (!a) return null;
        const inside = Object.values(participants).filter((p) => p.online && p.roomId === r.id);
        return { room: r, area: a, color: r.color || ROOM_COLORS[i % ROOM_COLORS.length], inside };
      })
      .filter(Boolean) as RoomAreaItem[];
  }, [rooms, elements, participants]);

  const cursorClass = panning
    ? 'is-panning'
    : tool === 'hand' || spaceDown
      ? 'is-hand'
      : linkingRoomId || votePick || tool !== 'select'
        ? 'is-crosshair'
        : '';

  return (
    <div
      ref={ref}
      className={`canvas ${cursorClass}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => endGesture(e)}
      onPointerCancel={(e) => endGesture(e, true)}
      onPointerLeave={() => {
        hideCursor();
        dropPen();
      }}
      onDoubleClick={onDoubleClick}
      onContextMenu={(e) => e.preventDefault()}
    >
      <Grid />
      <World>
        <Elements sorted={sorted} selected={selSet} editingId={editingId} isHost={isHost} voteFor={voteFor} />
        {roomAreas.length > 0 && <RoomAreas areas={roomAreas} myRoomId={myRoom?.id ?? null} />}
      </World>

      {voteSpot && <VoteSpotlight rects={voteSpot.rects} preview={voteSpot.preview} />}
      {selBox && !editingId && <SelectionLayer sel={selBox} selecting={!!marquee} />}
      {marquee && <Marquee rect={marquee} />}
      <DotCard />
      <LinkPen />
      <Cursors />
    </div>
  );
}

// ── слои, которые следят за камерой ──
// Камера меняется каждый кадр, поэтому на неё подписаны только эти маленькие компоненты:
// сами элементы доски при движении и масштабе заново не рендерятся.

/** Первое свободное место для стикера в ближайшей к стопке зоне; мест нет — рядом со стопкой, лесенкой. */
function freeSpot(src: BoardElement, d: BoardElement, els: Record<string, BoardElement>): { x: number; y: number } {
  const GAP = 8;
  const list = Object.values(els);
  const stickies = list.filter((x) => x.type === 'sticky' && x.id !== d.id);
  const dist = (z: BoardElement) => Math.max(0, z.x - (src.x + src.w), src.x - (z.x + z.w)) + Math.max(0, z.y - (src.y + src.h), src.y - (z.y + z.h));
  const zone = list
    .filter((z) => z.stickyColor && !contains(z, src) && dist(z) < 120 && z.w >= d.w + GAP * 2)
    .sort((a, b) => dist(a) - dist(b))[0];
  if (zone) {
    const cols = Math.floor((zone.w - GAP) / (d.w + GAP));
    const left = zone.x + (zone.w - cols * (d.w + GAP) + GAP) / 2;
    // Сверху — подпись зоны, её не закрываем.
    for (let y = zone.y + (zone.text ? 32 : GAP); y + d.h <= zone.y + zone.h; y += d.h + GAP) {
      for (let c = 0; c < cols; c++) {
        const x = left + c * (d.w + GAP);
        if (!stickies.some((s) => s.x < x + d.w && s.x + s.w > x && s.y < y + d.h && s.y + s.h > y)) return { x: Math.round(x), y: Math.round(y) };
      }
    }
  }
  const at = (n: number) => ({ x: src.x + src.w + 24 + n * 12, y: src.y + src.h - d.h + n * 12 });
  let n = 0;
  while (n < 12 && stickies.some((s) => Math.abs(s.x - at(n).x) < 8 && Math.abs(s.y - at(n).y) < 8)) n++;
  return at(n);
}

const useCamera = () => view.use((s) => s.camera);

/** Такт мигания, мс. Гаснет треть лампочек по очереди — ровно и без резких вспышек. */
const BLINK_MS = 650;

/**
 * Мигание — общий такт на всю доску: раз в 650 мс меняем один атрибут. Отдельная анимация
 * на каждой лампочке завела бы десятки слоёв в браузере и тормозила бы доску.
 */
function useBlink() {
  const ref = useRef<HTMLDivElement>(null);
  const on = board.use((s) => s.blinking);
  useEffect(() => {
    if (!on || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    let t = 0;
    const timer = window.setInterval(() => {
      if (document.hidden || !ref.current) return;
      t = (t % 3) + 1;
      ref.current.dataset.beat = String(t);
    }, BLINK_MS);
    const world = ref.current;
    return () => {
      clearInterval(timer);
      // Выключили — все лампочки горят ровно.
      delete world?.dataset.beat;
    };
  }, [on]);
  return ref;
}

function World({ children }: { children: ReactNode }) {
  const camera = useCamera();
  const ref = useBlink();
  // Пока доска движется, браузер тянет готовую картинку — это плавно. Остановилась — снимаем
  // подсказку, и он перерисовывает её в новом масштабе, иначе текст и рисунки остаются мутными.
  useEffect(() => {
    const world = ref.current;
    world?.classList.add('is-moving');
    const t = window.setTimeout(() => world?.classList.remove('is-moving'), 140);
    return () => clearTimeout(t);
  }, [camera, ref]);
  return (
    <div className="world" ref={ref} style={{ transform: `translate3d(${camera.x}px, ${camera.y}px, 0) scale(${camera.zoom})` }}>
      {children}
    </div>
  );
}

/** Точки на фоне доски; при сильном отдалении не рисуются. */
function Grid() {
  const camera = useCamera();
  const size = 24 * camera.zoom;
  if (size < 6) return null;
  return <div className="canvas-grid" style={{ backgroundSize: `${size}px ${size}px`, backgroundPosition: `${camera.x}px ${camera.y}px` }} />;
}

interface ElementsProps {
  sorted: BoardElement[];
  selected: Set<string>;
  editingId: string | null;
  isHost: boolean;
  voteFor: ((el: BoardElement) => VoteProps | null) | null;
}

const Elements = memo(function Elements({ sorted, selected, editingId, isHost, voteFor }: ElementsProps) {
  return sorted.map((el) => (
    <ElementView key={el.id} el={el} selected={selected.has(el.id)} editing={editingId === el.id} isHost={isHost} vote={voteFor ? voteFor(el) : null} />
  ));
});

interface RoomAreaItem {
  room: RoomsState['rooms'][number];
  area: BoardElement;
  color: string;
  inside: Participant[];
}

function RoomAreas({ areas, myRoomId }: { areas: RoomAreaItem[]; myRoomId: string | null }) {
  const zoom = view.use((s) => s.camera.zoom);
  return areas.map(({ room, area, color, inside }) => (
    <div
      key={room.id}
      className={`room-area${myRoomId === room.id ? ' is-mine' : ''}`}
      style={{ left: area.x - 6, top: area.y - 6, width: area.w + 12, height: area.h + 12, borderColor: color, borderWidth: Math.max(3, 3 / zoom) }}
    >
      {/* Ярлык не шире самой области: при сильном отдалении он закрыл бы доску. */}
      {area.w * zoom >= 70 && (
        <span className="room-area-tag" style={{ background: color, transform: `scale(${1 / zoom})`, maxWidth: area.w * zoom + 12 }}>
          {room.name}
          {inside.length > 0 && ` · ${inside.length}`}
          {myRoomId === room.id && ' · вы здесь'}
        </span>
      )}
    </div>
  ));
}

const releaseDot = () => {
  if (ui.get().dotCard || ui.get().heldDot) ui.set({ dotCard: null, heldDot: null });
};

let penTimer = 0;
const keepPen = () => {
  clearTimeout(penTimer);
  penTimer = 0;
};
/** Прячем карандаш не сразу: до него ещё нужно довести мышь. */
const dropPen = () => {
  if (!penTimer && ui.get().linkPen) {
    penTimer = window.setTimeout(() => {
      penTimer = 0;
      ui.set({ linkPen: null });
    }, 350);
  }
};

function LinkPen() {
  const pen = ui.use((s) => s.linkPen);
  const el = board.use((s) => (pen ? s.elements[pen.id] : undefined));
  const editing = ui.use((s) => !!s.editingId);
  const { camera, width } = view.use((s) => s);
  if (!pen || !el || el.locked || editing) return null;
  const SIZE = 42;
  return (
    <div className="ui-layer link-pen" style={{ left: Math.min(pen.x * camera.zoom + camera.x, width - SIZE), top: pen.y * camera.zoom + camera.y }} onDoubleClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        title="Изменить ссылку"
        aria-label="Изменить ссылку"
        onClick={() => {
          keepPen();
          ui.set({ linkPen: null });
          void editLinkAt(pen.id, pen.index);
        }}
      >
        <Pencil size={16} />
      </button>
    </div>
  );
}

let foundTimer = 0;

/** Кружок из лотка «один на человека»: первый ставим, следующий переносит прежний. */
function dropNewDot(q: Question, d: BoardElement, moved: boolean) {
  const old = dotOf(q.src.id, d.authorId, board.get().elements);
  if (!moved) {
    if (!old) return toast('Потяните кружок на свой ответ');
    ui.set((s) => ({ foundDot: { id: old.id, n: (s.foundDot?.n || 0) + 1 } }));
    clearTimeout(foundTimer);
    foundTimer = window.setTimeout(() => ui.set({ foundDot: null }), 1300);
    return;
  }
  const to = landing(q, d);
  if (to === 'back') return;
  if (!to) return toast('Поставьте кружок на один из ответов');
  if (old) patchElements([{ id: old.id, ...to, z: d.z }]);
  else addElements([{ ...d, ...to }]);
}

/** Красная рамка вокруг вопроса, пока кружок в руке. */
function DotCard() {
  const card = ui.use((s) => s.dotCard);
  const camera = useCamera();
  return card && <div className="dot-card" style={{ ...onScreen(card, camera), borderRadius: 22 * camera.zoom }} />;
}

const onScreen = (r: VoteRect, c: Camera) => ({ left: r.x * c.zoom + c.x - 1, top: r.y * c.zoom + c.y - 1, width: r.w * c.zoom + 2, height: r.h * c.zoom + 2 });

function SelectionLayer({ sel, selecting }: { sel: VoteRect & { resizable: boolean; items: BoardElement[] }; selecting: boolean }) {
  const camera = useCamera();
  return (
    <>
      {/* Контур каждого выделенного — видно, что именно попало под рамку. */}
      {(selecting || sel.items.length > 1) &&
        sel.items.map((it) => <div key={it.id} className={`sel-item${it.type === 'dot' ? ' is-dot' : ''}`} style={onScreen(it, camera)} />)}
      {!selecting && (
        <div className="sel-box" style={onScreen(sel, camera)}>
          {sel.resizable && (['nw', 'ne', 'sw', 'se'] as Handle[]).map((h) => <span key={h} className={`sel-handle h-${h}`} data-handle={h} />)}
        </div>
      )}
      {!selecting && <ContextToolbar items={sel.items} box={sel} camera={camera} />}
    </>
  );
}

function Marquee({ rect }: { rect: VoteRect }) {
  const c = useCamera();
  return <div className="marquee" style={{ left: rect.x * c.zoom + c.x, top: rect.y * c.zoom + c.y, width: rect.w * c.zoom, height: rect.h * c.zoom }} />;
}

/**
 * Зона голосования: всё вокруг притушено, выбранные рамки и объекты — в светлых «окнах».
 * Рисуется в координатах экрана, чтобы не растягивать огромный слой при масштабе.
 */
function VoteSpotlight({ rects, preview }: { rects: VoteRect[]; preview: boolean }) {
  const camera = useCamera();
  const pad = 6;
  const scr = rects.map((r) => ({
    x: r.x * camera.zoom + camera.x - pad,
    y: r.y * camera.zoom + camera.y - pad,
    w: r.w * camera.zoom + pad * 2,
    h: r.h * camera.zoom + pad * 2,
  }));
  return (
    <svg className={`vote-spot${preview ? ' is-preview' : ''}`} aria-hidden>
      <defs>
        <mask id="vote-spot-mask">
          <rect x="0" y="0" width="100%" height="100%" fill="white" />
          {scr.map((r, i) => (
            <rect key={i} x={r.x} y={r.y} width={r.w} height={r.h} rx="14" fill="black" />
          ))}
        </mask>
      </defs>
      <rect className="vote-spot-dim" x="0" y="0" width="100%" height="100%" mask="url(#vote-spot-mask)" />
      {scr.map((r, i) => (
        <rect key={i} className="vote-spot-ring" x={r.x} y={r.y} width={r.w} height={r.h} rx="14" />
      ))}
    </svg>
  );
}
