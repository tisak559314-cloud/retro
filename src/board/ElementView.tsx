// Отрисовка одного элемента доски.
import { memo, useEffect, useLayoutEffect, useRef, type CSSProperties } from 'react';
import { ExternalLink, Lock, Minus, Plus, ThumbsUp } from 'lucide-react';
import type { BoardElement, ElementPatch } from '../../shared/types.ts';
import { MIN_FONT, RichText, fitFontSize, linkProps, measureHeight, stickyMaxFont, stickyPadding, stripMarks } from '../lib/text.tsx';
import { answerName, dotOf, questionOf } from '../../shared/once.ts';
import { api, board, deleteElements, patchElements } from '../state/board.ts';
import { ui } from '../state/ui.ts';
import { view } from '../state/view.ts';
import { ArtIcon } from './Art.tsx';

export interface VoteProps {
  active: boolean;
  /** Можно добавить голос: объект в зоне и с текстом. Забрать свой голос можно всегда. */
  canAdd: boolean;
  mine: number;
  total: number | null;
  ended: boolean;
}

interface Props {
  el: BoardElement;
  selected: boolean;
  editing: boolean;
  isHost: boolean;
  vote: VoteProps | null;
}

/** Кружок-ответ. Свой — с чёрным контуром и галочкой: эту отметку видит только хозяин. */
function AnswerDot({ el, selected, style }: { el: BoardElement; selected: boolean; style: CSSProperties }) {
  const mine = board.use((s) => !!s.myId && s.myId === el.authorId);
  const old = ui.use((s) => mine && s.heldDot?.from === el.from && s.heldDot?.id !== el.id);
  const found = ui.use((s) => (s.foundDot?.id === el.id ? s.foundDot.n : 0));
  return (
    <div
      key={found}
      className={`el el-dot${selected ? ' is-selected' : ''}${mine ? ' is-mine' : ''}${old ? ' is-old' : ''}${found ? ' is-found' : ''}`}
      data-id={el.id}
      style={{ ...style, background: el.color }}
      title={mine ? 'Ваш кружок' : undefined}
    >
      {mine && (
        <svg viewBox="0 0 16 16" aria-hidden>
          <path d="M4 8.4l2.8 2.8L12 5.6" />
        </svg>
      )}
    </div>
  );
}

/** Подпись лотка «один на человека»: куда уже поставлен свой кружок. */
function OnceLabel({ el }: { el: BoardElement }) {
  const mine = board.use((s) => dotOf(el.id, s.myId, s.elements));
  const held = ui.use((s) => s.heldDot?.from === el.id);
  if (!mine || held) return <span className="disp-label">{el.text || 'Тяни кружок'}</span>;
  const els = board.get().elements;
  const q = questionOf(el, els);
  const name = q ? answerName(q, mine, els) : '';
  return <span className="disp-label is-mine">{name ? `Твой: ${name}` : 'Твой поставлен'}</span>;
}

function ElementViewInner({ el, selected, editing, isHost, vote }: Props) {
  const base: CSSProperties = { left: el.x, top: el.y, width: el.w, height: el.h };

  if (el.type === 'frame') {
    return (
      <div className={`el el-frame${selected ? ' is-selected' : ''}`} style={{ ...base, background: el.color || '#fff' }} data-frame={el.id}>
        <FrameTitle el={el} />
      </div>
    );
  }

  if (el.type === 'dot') {
    if (el.from) return <AnswerDot el={el} selected={selected} style={base} />;
    return <div className={`el el-dot${selected ? ' is-selected' : ''}${blinkClass(el)}`} data-id={el.id} style={{ ...base, background: el.color }} />;
  }

  if (el.type === 'garland') return <Garland el={el} />;

  if (el.type === 'art') {
    return (
      <div className={`el el-art${selected ? ' is-selected' : ''}`} data-id={el.id} style={base}>
        {el.art && <ArtIcon kind={el.art} />}
      </div>
    );
  }

  if (el.type === 'dispenser' && el.spawn === 'sticky') {
    return (
      <div className="el el-dispenser is-pad" data-id={el.id} style={base} title="Потяните, чтобы взять стикер">
        <span className="disp-pad" aria-hidden style={{ background: el.color }}>
          <SnowCap w={30} h={30} />
        </span>
        <span className="disp-label">Стикеры — бери</span>
      </div>
    );
  }

  // Лоток рядом кружков: выглядит как ряд, но не пустеет — каждый тянет свой кружок.
  if (el.type === 'dispenser' && el.look === 'row') {
    const count = Math.max(3, Math.floor((el.w + 6) / 34));
    return (
      <div className="el el-dispenser is-row" data-id={el.id} style={base} title="Потяните, чтобы взять кружок">
        {Array.from({ length: count }, (_, i) => (
          <span key={i} className="disp-row-dot" aria-hidden style={{ background: el.color }} />
        ))}
      </div>
    );
  }

  if (el.type === 'dispenser') {
    return (
      <div className="el el-dispenser" data-id={el.id} style={base} title="Потяните, чтобы взять кружок">
        <span className="disp-dots" aria-hidden>
          {[0, 1, 2].map((i) => (
            <span key={i} style={{ background: el.color }} />
          ))}
        </span>
        {el.once ? <OnceLabel el={el} /> : <span className="disp-label">{el.text || 'Тяни кружок'}</span>}
      </div>
    );
  }

  if (el.type === 'sticky') return <Sticky el={el} selected={selected} editing={editing} vote={vote} />;

  // text и shape
  const pad = el.padding ?? (el.type === 'shape' ? 12 : 0);
  const style: CSSProperties = {
    ...base,
    color: el.textColor || '#050038',
    fontSize: el.fontSize || 16,
    fontWeight: el.fontWeight || 400,
    textAlign: el.align || (el.type === 'shape' ? 'center' : 'left'),
    justifyContent:
      el.vAlign === 'top' ? 'flex-start' : el.vAlign === 'bottom' ? 'flex-end' : el.vAlign === 'middle' || el.type === 'shape' ? 'center' : 'flex-start',
    padding: pad,
  };
  if (el.type === 'shape') {
    style.background = el.color || '#fff';
    style.borderRadius = el.radius ?? 12;
    if (el.borderWidth) style.boxShadow = `inset 0 0 0 ${el.borderWidth}px ${el.borderColor || '#E4E6EE'}`;
  }
  const timer = !!el.timerMin && isHost;
  return (
    <div
      className={`el el-${el.type}${selected ? ' is-selected' : ''}${timer ? ' is-timer' : ''}${el.type === 'shape' && (editing || mayOverflow(el, pad)) ? ' is-clip' : ''}${blinkClass(el)}`}
      data-id={el.id}
      style={style}
      title={timer ? `Нажмите, чтобы запустить таймер на ${el.timerMin} мин` : undefined}
    >
      {editing ? (
        <TextEditor el={el} fontSize={el.fontSize || 16} />
      ) : (
        <div className="el-text">{el.text ? <RichText text={el.text} /> : <span className="placeholder">{el.placeholder || ''}</span>}</div>
      )}
      {el.link && !editing && <LinkBadge href={el.link} outside={el.type === 'text'} />}
      {el.locked && isHost && selected && (
        <LockBadge />
      )}
      {vote && <VoteControls el={el} vote={vote} />}
    </div>
  );
}

const blinkClass = (el: BoardElement) => (el.blink ? ` blink-${el.blink}` : '');

/** Лампочки гирлянды: цвет горящей и погасшей. */
const BULBS = [
  { on: '#F0484E', off: '#7A2E3A' },
  { on: '#FFC92E', off: '#7F6A2C' },
  { on: '#35B56A', off: '#22573F' },
  { on: '#2F9BFF', off: '#234E84' },
  { on: '#EC5BB4', off: '#743762' },
];
/** Колба лампочки: длина 1, цоколь сверху, носик снизу. */
const GLASS = 'M-.15 .2C-.42 .4-.4 .76 0 1C.4 .76 .42 .4 .15 .2Z';

/** Гирлянда: провод висит дугами, на нём лампочки с цоколем. Чем шире, тем больше лампочек; высота задаёт их размер. */
function Garland({ el }: { el: BoardElement }) {
  const { w, h } = el;
  const top = h * 0.05;
  const sag = h * 0.36;
  const size = h * 0.56;
  const step = h * 0.7;
  const arcs = Math.min(40, Math.max(1, Math.round(w / (step * 6))));
  const arc = w / arcs;
  const per = Math.min(12, Math.max(1, Math.round(arc / step)));
  const wire = `M0 ${top}` + Array.from({ length: arcs }, (_, a) => `Q${arc * (a + 0.5)} ${top + sag * 2} ${arc * (a + 1)} ${top}`).join('');
  return (
    <div className="el el-garland" data-id={el.id} style={{ left: el.x, top: el.y, width: w, height: h }}>
      <svg width={w} height={h} aria-hidden>
        <path d={wire} fill="none" stroke="#4E9271" strokeWidth={Math.max(1, h * 0.04)} strokeLinecap="round" />
        {Array.from({ length: arcs * per }, (_, i) => {
          const u = ((i % per) + 0.5) / per;
          const c = BULBS[i % BULBS.length];
          // Лампочки висят чуть вразнобой, как на настоящем проводе.
          const tilt = (u - 0.5) * 22 + (i % 2 ? 5 : -5);
          return (
            <g key={i} transform={`translate(${arc * (Math.floor(i / per) + u)} ${top + sag * 4 * u * (1 - u)}) rotate(${tilt}) scale(${size})`}>
              <path d={GLASS} fill={c.off} />
              <g className={`blink-${(i % 3) + 1}`}>
                <path d={GLASS} fill={c.on} />
                <path d="M-.17 .42C-.23 .54-.21 .66-.12 .76" fill="none" stroke="#fff" strokeOpacity=".75" strokeWidth=".08" strokeLinecap="round" />
              </g>
              <rect x="-.17" y="-.05" width=".34" height=".29" rx=".06" fill="#C99A45" />
              <path d="M-.17 .06H.17M-.17 .14H.17" stroke="#8F6A28" strokeWidth=".035" />
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** Значок прикреплённой ссылки в углу элемента. */
function LinkBadge({ href, outside }: { href: string; outside?: boolean }) {
  return (
    <a className={`link-badge${outside ? ' is-outside' : ''}`} title={href} aria-label="Открыть ссылку" {...linkProps(href)}>
      <ExternalLink size={14} />
    </a>
  );
}

/** Название рамки не меняет размер на экране, поэтому следит за масштабом само. */
function FrameTitle({ el }: { el: BoardElement }) {
  const zoom = view.use((s) => s.camera.zoom);
  return (
    <div className="frame-title" data-id={el.id} style={{ transform: `scale(${1 / zoom})`, maxWidth: Math.max(24, el.w * zoom) }} title={el.title || 'Рамка'}>
      {el.title || 'Рамка'}
    </div>
  );
}

function LockBadge() {
  const zoom = view.use((s) => s.camera.zoom);
  return (
    <span className="lock-badge" style={{ transform: `scale(${1 / zoom})` }}>
      <Lock size={12} />
    </span>
  );
}

/**
 * Может ли текст не поместиться в фигуру. Обрезка — отдельный слой для браузера, и сотни
 * таких слоёв тормозят доску, поэтому включаем её только там, где она нужна (оценка с запасом).
 */
function mayOverflow(el: BoardElement, pad: number): boolean {
  if (!el.text && !el.placeholder) return false;
  const fs = el.fontSize || 16;
  const perLine = Math.max(1, Math.floor((el.w - pad * 2) / (fs * 0.68)));
  const lines = stripMarks(el.text || el.placeholder || '').split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / perLine)), 0);
  return lines * fs * 1.35 > el.h - pad * 2;
}

/** Во сколько раз снег на стикере крупнее образца (154 px). На больших стикерах он дальше не растёт. */
const snowScale = (w: number, h: number) => Math.min(1.4, Math.min(w, h) / 154);
/** Длины потёков снега: вразнобой, но одинаково у всех, чтобы доска не мельтешила. */
const DRIPS = [6, 2, 10, 4, 13, 3, 8, 1];

/** Снежная шапка: сугробы сверху, потёки снизу. Чем шире стикер, тем их больше — рисунок не растягивается. */
const SnowCap = memo(function SnowCap({ w, h }: { w: number; h: number }) {
  const u = snowScale(w, h);
  // Над стикером снег почти не торчит: там подписи шаблона и соседние стикеры.
  const side = 3 * u;
  const rise = 4 * u;
  const crown = 10 * u;
  const width = w + side * 2;
  const base = rise + 11 * u;
  const bumps = Math.max(3, Math.round(width / (36 * u)));
  const bump = (width - 10 * u) / bumps;
  const drips = Math.max(4, Math.round(width / (23 * u)));
  const step = width / drips;
  const r = step * 0.32;
  const gap = step * 0.18;
  let d = `M0 ${base}V${crown}Q0 ${4 * u} ${5 * u} ${4 * u}`;
  for (let i = 0; i < bumps; i++) d += `q${bump / 2} ${(i % 2 ? -6 : -8) * u} ${bump} 0`;
  d += `Q${width} ${4 * u} ${width} ${crown}V${base}`;
  for (let i = 0; i < drips; i++) {
    const len = DRIPS[i % DRIPS.length] * u;
    // Крайние потёки прижаты к краю, между соседними — округлый просвет.
    d += `v${len}a${r} ${r} 0 0 1 ${-2 * r} 0v${-len}`;
    if (i < drips - 1) d += `a${gap * (drips / (drips - 1))} ${gap} 0 0 0 ${-2 * gap * (drips / (drips - 1))} 0`;
  }
  return (
    <svg className="snow-cap" aria-hidden width={width} height={base + 28 * u} style={{ left: -side, top: -rise }}>
      <path d={d + 'Z'} fill="#fff" stroke="#C3D5F0" strokeWidth={1.6 * u} strokeLinejoin="round" />
    </svg>
  );
});

function Sticky({ el, selected, editing, vote }: { el: BoardElement; selected: boolean; editing: boolean; vote: VoteProps | null }) {
  const pad = stickyPadding(el.w, el.h);
  const max = stickyMaxFont(el.w, el.h, el.fontSize);
  // Текст начинается под снегом.
  const u = snowScale(el.w, el.h);
  const head = Math.round(32 * u);
  // Во время голосования внизу стоят кнопки — текст поднимаем над ними; на маленьком стикере кнопки меньше.
  const small = Math.min(el.w, el.h) < 150;
  const foot = vote?.active ? (small ? 26 : 40) : pad;
  const size = fitFontSize(el.text || ' ', el.w - pad * 2, el.h - head - foot, max, el.fontWeight || 400);
  return (
    <div
      className={`el el-sticky${small ? ' is-small' : ''}${selected ? ' is-selected' : ''}${editing || size <= MIN_FONT ? ' is-clip' : ''}`}
      data-id={el.id}
      style={{ left: el.x, top: el.y, width: el.w, height: el.h, background: el.color || '#FFF9B1', padding: `${head}px ${pad}px ${foot}px`, borderRadius: 12 * u, fontSize: size }}
    >
      <SnowCap w={el.w} h={el.h} />
      {editing ? (
        <TextEditor el={el} fontSize={size} />
      ) : (
        <div className="el-text sticky-text">
          {el.text ? <RichText text={el.text} /> : <span className="placeholder">{el.placeholder || ''}</span>}
        </div>
      )}
      {el.link && !editing && <LinkBadge href={el.link} />}
      {vote && <VoteControls el={el} vote={vote} />}
    </div>
  );
}

function VoteControls({ el, vote }: { el: BoardElement; vote: VoteProps }) {
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  return (
    <>
      {vote.total !== null && vote.total > 0 && (
        <span className={`vote-total${vote.ended ? ' is-final' : ''}`} title="Всего голосов">
          {vote.total}
        </span>
      )}
      {vote.active && (
        <span className="vote-ctl" onPointerDown={stop} onDoubleClick={stop}>
          {vote.mine > 0 && (
            <button type="button" className="vote-btn minus" aria-label="Забрать голос" onClick={() => api.voteCast(el.id, -1)}>
              <Minus size={14} />
            </button>
          )}
          {vote.canAdd ? (
            <button type="button" className={`vote-btn plus${vote.mine > 0 ? ' has' : ''}`} aria-label="Отдать голос" onClick={() => api.voteCast(el.id, 1)}>
              {vote.mine > 0 ? <span className="vote-mine">{vote.mine}</span> : <ThumbsUp size={14} />}
              <Plus size={12} />
            </button>
          ) : (
            vote.mine > 0 && <span className="vote-btn has is-static"><span className="vote-mine">{vote.mine}</span></span>
          )}
        </span>
      )}
    </>
  );
}

/** Поле ввода поверх элемента: печать видна всем сразу, в историю попадает одной правкой. */
function TextEditor({ el, fontSize }: { el: BoardElement; fontSize: number }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const initial = useRef({ text: el.text || '', h: el.h });
  const done = useRef(false);
  const value = useRef(el.text || '');
  const autoGrow = el.type === 'text';
  const pad = el.padding || 0;

  useLayoutEffect(() => {
    const ta = ref.current;
    if (!ta) return;
    ta.focus({ preventScroll: true });
    const len = ta.value.length;
    ta.setSelectionRange(len, len);
  }, []);

  const heightFor = (text: string) =>
    Math.max(Math.round((el.fontSize || 16) * 1.4), Math.ceil(measureHeight(text, el.w - pad * 2, el.fontSize || 16, el.fontWeight || 400)) + pad * 2);

  const finish = () => {
    if (done.current) return;
    done.current = true;
    const text = value.current;
    if (ui.get().editingId === el.id) ui.set({ editingId: null });
    // Пустой текст убираем с доски, а поле шаблона с подсказкой остаётся ждать ввода.
    if (autoGrow && !text.trim() && !el.placeholder) {
      deleteElements([el.id], initial.current.text !== '');
      return;
    }
    if (text === initial.current.text) return;
    const patch: ElementPatch = { id: el.id, text };
    const prev: ElementPatch = { id: el.id, text: initial.current.text };
    if (autoGrow) {
      patch.h = heightFor(text);
      prev.h = initial.current.h;
    }
    patchElements([patch], { prev: [prev] });
  };

  // Закрытие редактора любым путём (клик мимо, удаление, смена выделения) сохраняет текст.
  // Сохраняем после таймера: StrictMode «примеряет» размонтирование и сразу монтирует снова —
  // такое ложное закрытие не должно выключать редактор.
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      setTimeout(() => {
        if (!mounted.current) finish();
      }, 0);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <textarea
      ref={ref}
      maxLength={5000}
      className="el-editor"
      defaultValue={el.text || ''}
      placeholder={el.placeholder || (autoGrow ? 'Введите текст' : '')}
      spellCheck={false}
      style={{ fontSize, fontWeight: el.fontWeight || 400, textAlign: el.type === 'sticky' ? 'center' : el.align || 'left' }}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onChange={(e) => {
        const text = e.target.value;
        value.current = text;
        const patch: ElementPatch = { id: el.id, text };
        if (autoGrow) patch.h = heightFor(text);
        patchElements([patch], { live: true });
      }}
      onBlur={finish}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
          e.preventDefault();
          finish();
        }
      }}
    />
  );
}

export const ElementView = memo(ElementViewInner, (a, b) => {
  return (
    a.el === b.el &&
    a.selected === b.selected &&
    a.editing === b.editing &&
    a.isHost === b.isHost &&
    !!a.vote === !!b.vote &&
    a.vote?.active === b.vote?.active &&
    a.vote?.canAdd === b.vote?.canAdd &&
    a.vote?.mine === b.vote?.mine &&
    a.vote?.total === b.vote?.total &&
    a.vote?.ended === b.vote?.ended
  );
});
