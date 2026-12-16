// Камера: сдвиг и масштаб доски, перелёты к рамкам и комнатам.
import type { ViewTarget } from '../../shared/types.ts';
import { createStore } from './createStore.ts';

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const MIN_ZOOM = 0.03;
export const MAX_ZOOM = 4;

export const view = createStore({
  camera: { x: 0, y: 0, zoom: 1 } as Camera,
  width: typeof window === 'undefined' ? 1280 : window.innerWidth,
  height: typeof window === 'undefined' ? 800 : window.innerHeight,
});

const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

export function screenToWorld(sx: number, sy: number) {
  const c = view.get().camera;
  return { x: (sx - c.x) / c.zoom, y: (sy - c.y) / c.zoom };
}

export function worldToScreen(wx: number, wy: number) {
  const c = view.get().camera;
  return { x: wx * c.zoom + c.x, y: wy * c.zoom + c.y };
}

let flight = 0;
let flightTarget: ViewTarget | null = null;

export function cancelFly() {
  if (flight) cancelAnimationFrame(flight);
  flight = 0;
  flightTarget = null;
}

export function setCamera(c: Camera) {
  view.set({ camera: { x: c.x, y: c.y, zoom: clampZoom(c.zoom) } });
}

export function panBy(dx: number, dy: number) {
  cancelFly();
  const c = view.get().camera;
  setCamera({ ...c, x: c.x + dx, y: c.y + dy });
}

export function zoomAt(sx: number, sy: number, factor: number) {
  cancelFly();
  const c = view.get().camera;
  const zoom = clampZoom(c.zoom * factor);
  const k = zoom / c.zoom;
  setCamera({ zoom, x: sx - (sx - c.x) * k, y: sy - (sy - c.y) * k });
}

export function zoomToLevel(zoom: number) {
  const { width, height } = view.get();
  const c = view.get().camera;
  zoomAt(width / 2, height / 2, clampZoom(zoom) / c.zoom);
}

function cameraFor(t: ViewTarget): Camera {
  const { width, height } = view.get();
  const zoom = clampZoom(t.zoom);
  return { zoom, x: width / 2 - t.cx * zoom, y: height / 2 - t.cy * zoom };
}

export function currentTarget(): ViewTarget {
  const { width, height, camera } = view.get();
  return { cx: (width / 2 - camera.x) / camera.zoom, cy: (height / 2 - camera.y) / camera.zoom, zoom: camera.zoom };
}

/** Куда смотрит камера — или куда она летит, если перелёт ещё идёт. */
export function destinationTarget(): ViewTarget {
  return flightTarget ?? currentTarget();
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** Плавный перелёт: масштаб интерполируется логарифмически, чтобы не «прыгал». */
export function flyTo(target: ViewTarget, duration = 520) {
  cancelFly();
  const from = currentTarget();
  const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (reduce || duration <= 0) {
    setCamera(cameraFor(target));
    return;
  }
  flightTarget = target;
  const start = performance.now();
  const lz0 = Math.log(from.zoom);
  const lz1 = Math.log(clampZoom(target.zoom));
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / duration);
    const e = ease(t);
    setCamera(
      cameraFor({
        cx: from.cx + (target.cx - from.cx) * e,
        cy: from.cy + (target.cy - from.cy) * e,
        zoom: Math.exp(lz0 + (lz1 - lz0) * e),
      }),
    );
    flight = t < 1 ? requestAnimationFrame(step) : 0;
    if (!flight) flightTarget = null;
  };
  flight = requestAnimationFrame(step);
}

/** Показать прямоугольник целиком с отступами (учитывая панели сверху и снизу). */
export function fitRect(r: Rect, opts: { padding?: number; maxZoom?: number; animate?: boolean; top?: number } = {}) {
  const { width, height } = view.get();
  const pad = opts.padding ?? 80;
  // Сверху — панели доски (и плашки таймера/комнаты, если передан top), снизу — навигация.
  const top = opts.top ?? 72;
  const bottom = 72;
  // На телефоне левую кромку закрывает панель инструментов — сдвигаем вид вправо на её ширину.
  const left = width < 640 ? 52 : 0;
  const availW = Math.max(100, width - pad * 2 - left);
  const availH = Math.max(100, height - top - bottom - pad);
  const zoom = clampZoom(Math.min(availW / Math.max(1, r.w), availH / Math.max(1, r.h), opts.maxZoom ?? 1.5));
  const target: ViewTarget = { cx: r.x + r.w / 2 - left / 2 / zoom, cy: r.y + r.h / 2 + (bottom - top) / 2 / zoom, zoom };
  if (opts.animate === false) setCamera(cameraFor(target));
  else flyTo(target);
}

export function boundsOf(rects: Rect[]): Rect | null {
  if (rects.length === 0) return null;
  let x1 = Infinity;
  let y1 = Infinity;
  let x2 = -Infinity;
  let y2 = -Infinity;
  for (const r of rects) {
    x1 = Math.min(x1, r.x);
    y1 = Math.min(y1, r.y);
    x2 = Math.max(x2, r.x + r.w);
    y2 = Math.max(y2, r.y + r.h);
  }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

if (typeof window !== 'undefined') {
  window.addEventListener('resize', () => view.set({ width: window.innerWidth, height: window.innerHeight }));
}
