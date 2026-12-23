// Текст на доске: **жирный** и переносы строк; подбор размера шрифта под стикер.
import { Fragment, type MouseEvent, type ReactNode } from 'react';
import { splitLinks } from '../../shared/link.ts';

export function RichText({ text }: { text: string }): ReactNode {
  const lines = text.split('\n');
  return lines.map((line, i) => (
    <Fragment key={i}>
      {renderBold(line)}
      {i < lines.length - 1 && <br />}
    </Fragment>
  ));
}

// Мышью ссылку открывает доска: по нажатию без движения, иначе её нельзя было бы перетащить вместе
// со стикером. С клавиатуры (detail = 0) работает обычный переход.
const onLinkClick = (e: MouseEvent) => {
  if (e.detail !== 0) e.preventDefault();
};

/** Ссылка на доске: атрибуты, по которым её узнаёт обработчик нажатий. */
export const linkProps = (href: string) => ({ href, target: '_blank', rel: 'noopener noreferrer', draggable: false, 'data-link': href, onClick: onLinkClick });

function renderLinks(text: string, key: string): ReactNode[] {
  return splitLinks(text).map((p, i) =>
    p.href ? (
      <a key={`${key}-${i}`} className="el-link" title={p.href} {...linkProps(p.href)}>
        {p.text}
      </a>
    ) : (
      p.text
    ),
  );
}

function renderBold(line: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /\*\*(.+?)\*\*/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(line))) {
    if (m.index > last) out.push(...renderLinks(line.slice(last, m.index), `t${k}`));
    out.push(<strong key={k++}>{renderLinks(m[1], 'b')}</strong>);
    last = m.index + m[0].length;
  }
  if (last < line.length) out.push(...renderLinks(line.slice(last), 'end'));
  if (out.length === 0) out.push('​');
  return out;
}

export const stripMarks = (t: string) => t.replace(/\*\*(.+?)\*\*/g, '$1');

let meas: HTMLDivElement | null = null;
const cache = new Map<string, number>();

function getMeas(): HTMLDivElement {
  if (meas) return meas;
  meas = document.createElement('div');
  Object.assign(meas.style, {
    position: 'fixed',
    left: '-100000px',
    top: '0',
    visibility: 'hidden',
    whiteSpace: 'pre-wrap',
    overflowWrap: 'normal',
    wordBreak: 'normal',
    lineHeight: '1.3',
    fontFamily: 'var(--font)',
    pointerEvents: 'none',
  } satisfies Partial<CSSStyleDeclaration>);
  document.body.appendChild(meas);
  return meas;
}

/** Мельче не делаем: если и так не влезло, текст обрезается. */
export const MIN_FONT = 6;

/** Самый крупный размер шрифта, при котором текст помещается в прямоугольник. */
export function fitFontSize(text: string, w: number, h: number, max: number, weight = 400, min = MIN_FONT): number {
  const t = stripMarks(text || '');
  if (!t.trim()) return max;
  const key = `${w}|${h}|${max}|${weight}|${t}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const m = getMeas();
  m.style.width = `${Math.max(1, w)}px`;
  m.style.fontWeight = String(weight);
  m.textContent = t + (t.endsWith('\n') ? ' ' : '');
  let lo = min;
  let hi = Math.max(min, Math.floor(max));
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    m.style.fontSize = `${mid}px`;
    if (m.scrollHeight <= h + 0.5 && m.scrollWidth <= w + 0.5) lo = mid;
    else hi = mid - 1;
  }
  if (cache.size > 3000) cache.clear();
  cache.set(key, lo);
  return lo;
}

/** Высота текста при заданной ширине и размере шрифта. */
export function measureHeight(text: string, w: number, fontSize: number, weight = 400): number {
  const m = getMeas();
  m.style.width = `${Math.max(1, w)}px`;
  m.style.fontWeight = String(weight);
  m.style.fontSize = `${fontSize}px`;
  m.textContent = stripMarks(text || '') || ' ';
  return m.scrollHeight;
}

export function stickyPadding(w: number, h: number): number {
  return Math.max(6, Math.round(Math.min(w, h) * 0.08));
}

export function stickyMaxFont(w: number, h: number, base?: number): number {
  return base ?? Math.max(10, Math.round(Math.min(w, h) / 6.5));
}
