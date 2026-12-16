// Нижние панели: шаги ретро (рамки) слева и масштаб справа.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ListOrdered, Maximize, Minus, Plus, Presentation } from 'lucide-react';
import type { BoardElement } from '../../shared/types.ts';
import { api, board, useMe } from '../state/board.ts';
import { toast } from '../state/ui.ts';
import { boundsOf, destinationTarget, fitRect, view, zoomToLevel, zoomAt } from '../state/view.ts';

export function useFrames(): BoardElement[] {
  const elements = board.use((s) => s.elements);
  return useMemo(
    () =>
      Object.values(elements)
        .filter((e) => e.type === 'frame')
        .sort((a, b) => (Math.abs(a.y - b.y) > 200 ? a.y - b.y : a.x - b.x)),
    [elements],
  );
}

export function fitAll() {
  const els = Object.values(board.get().elements);
  const frames = els.filter((e) => e.type === 'frame');
  const b = boundsOf(frames.length ? frames : els);
  if (b) fitRect(b, { maxZoom: 1 });
}

export function goToFrame(f: BoardElement) {
  fitRect({ x: f.x, y: f.y, w: f.w, h: f.h }, { padding: 40, maxZoom: 2 });
}

export function FramesNav() {
  const frames = useFrames();
  const camera = view.use((s) => s.camera);
  const width = view.use((s) => s.width);
  const height = view.use((s) => s.height);
  const meP = useMe();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [open]);

  // Если камера ещё летит к шагу — текущим считаем тот, куда она летит.
  const currentIdx = useMemo(() => frameIndexAt(frames, destinationTarget()), [frames, camera, width, height]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!frames.length) return null;
  const cur = frames[currentIdx];
  const pick = (i: number) => {
    go(i);
    setOpen(false);
  };
  const go = (i: number) => {
    const f = frames[Math.max(0, Math.min(frames.length - 1, i))];
    if (f) goToFrame(f);
  };
  const showAll = (f: BoardElement) => {
    goToFrame(f);
    // Отправляем всем ту точку, куда летит камера ведущего.
    api.summon(destinationTarget());
    toast('Все участники смотрят на этот шаг', 'success');
  };

  return (
    <div className="ui-layer bottom-left" ref={rootRef}>
      {open && (
        <div className="panel popover frames-pop" onPointerDown={(e) => e.stopPropagation()}>
          <div className="pop-head">
            <strong>Шаги</strong>
          </div>
          <div className="frames-list no-canvas-wheel">
            {frames.map((f, i) => (
              <div key={f.id} className={`frame-row${i === currentIdx ? ' is-on' : ''}`}>
                <button type="button" className="frame-go" onClick={() => pick(i)}>
                  <span className="frame-num">{i + 1}</span>
                  <span className="frame-name">{f.title || `Рамка ${i + 1}`}</span>
                </button>
                {meP?.isHost && (
                  <button type="button" className="icon-btn" title="Показать всем" aria-label="Показать всем" onClick={() => {
                      showAll(f);
                      setOpen(false);
                    }}>
                    <Presentation size={16} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="panel frames-bar">
        <button type="button" className={`icon-btn${open ? ' is-on' : ''}`} onClick={() => setOpen((v) => !v)} aria-label="Список шагов" data-tip="Шаги">
          <ListOrdered size={18} />
        </button>
        <button type="button" className="icon-btn" onClick={() => go(frameIndexAt(frames, destinationTarget()) - 1)} disabled={currentIdx <= 0} aria-label="Предыдущий шаг">
          <ChevronLeft size={18} />
        </button>
        <button type="button" className="frames-cur" onClick={() => cur && goToFrame(cur)} title="Показать шаг целиком">
          {/* Время шага видно в самой рамке — здесь только название. */}
          {cur?.title?.replace(/ · \d+ мин$/, '') || '—'}
        </button>
        <button type="button" className="icon-btn" onClick={() => go(frameIndexAt(frames, destinationTarget()) + 1)} disabled={currentIdx >= frames.length - 1} aria-label="Следующий шаг">
          <ChevronRight size={18} />
        </button>
        {meP?.isHost && cur && (
          <button type="button" className="btn btn-ghost btn-xs" onClick={() => showAll(cur)} title="Перенести всех участников к этому шагу">
            <Presentation size={14} /> Показать всем
          </button>
        )}
      </div>
    </div>
  );
}

export function ZoomControls() {
  const zoom = view.use((s) => s.camera.zoom);
  const width = view.use((s) => s.width);
  const height = view.use((s) => s.height);
  return (
    <div className="ui-layer panel zoom-bar">
      <button type="button" className="icon-btn" onClick={fitAll} aria-label="Показать всю доску" data-tip="Вся доска · ⇧1">
        <Maximize size={17} />
      </button>
      <button type="button" className="icon-btn" onClick={() => zoomAt(width / 2, height / 2, 1 / 1.25)} aria-label="Отдалить">
        <Minus size={17} />
      </button>
      <button type="button" className="zoom-val" onClick={() => zoomToLevel(1)} title="100%">
        {Math.round(zoom * 100)}%
      </button>
      <button type="button" className="icon-btn" onClick={() => zoomAt(width / 2, height / 2, 1.25)} aria-label="Приблизить">
        <Plus size={17} />
      </button>
    </div>
  );
}

/** Номер шага, на который смотрит точка (внутри рамки или ближайший). */
function frameIndexAt(frames: BoardElement[], c: { cx: number; cy: number }) {
  let best = -1;
  let bestD = Infinity;
  frames.forEach((f, i) => {
    const inside = c.cx >= f.x && c.cx <= f.x + f.w && c.cy >= f.y && c.cy <= f.y + f.h;
    const d = inside ? 0 : Math.hypot(c.cx - (f.x + f.w / 2), c.cy - (f.y + f.h / 2));
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}
