// Рисунки-смайлики «От руки». Каждый описан один раз в ArtDefs, на доске — только ссылка на него,
// поэтому сотня одинаковых тучек почти ничего не стоит.
import { memo } from 'react';
import type { ArtKind } from '../../shared/art.ts';
import { ART_DATA } from './artData.ts';

const INK = '#23214A';

export const artName = (kind: ArtKind) => ART_DATA[kind].name;

/** Размер рисунка, вписанного в квадрат со стороной size. */
export function artSize(kind: ArtKind, size: number): { w: number; h: number } {
  const [, , w, h] = ART_DATA[kind].box;
  const k = size / Math.max(w, h);
  return { w: Math.round(w * k), h: Math.round(h * k) };
}

export const ArtDefs = memo(function ArtDefs() {
  return (
    <svg className="art-defs" width={0} height={0} aria-hidden>
      {Object.entries(ART_DATA).map(([kind, art]) => (
        <symbol key={kind} id={`art-${kind}`} viewBox={art.box.join(' ')}>
          {art.parts.map((p, i) => {
            if (p.w)
              return (
                <g key={i} fill="none" strokeLinecap="round" strokeLinejoin="round">
                  {!p.plain && <path d={p.d} stroke={INK} strokeWidth={p.w + 4.6} />}
                  <path d={p.d} stroke={p.c} strokeWidth={p.w} />
                </g>
              );
            if (p.plain) return <path key={i} d={p.d} fill={p.c} />;
            // Цвет ложится со сдвигом, «мимо контура», и у края остаётся белая полоска бумаги.
            const id = `art-${kind}-${i}`;
            const shift = p.small ? 1.5 : 4.5;
            return (
              <g key={i}>
                <clipPath id={id}>
                  <path d={p.d} />
                </clipPath>
                <path d={p.d} fill="#fff" />
                <g clipPath={`url(#${id})`}>
                  <path d={p.d} fill={p.c} transform={`translate(${shift} ${shift})`} />
                </g>
                <path d={p.d} fill="none" stroke={INK} strokeWidth={3} strokeLinejoin="round" />
              </g>
            );
          })}
        </symbol>
      ))}
    </svg>
  );
});

export function ArtIcon({ kind }: { kind: ArtKind }) {
  return (
    <svg className="art-icon" aria-hidden>
      <use href={`#art-${kind}`} />
    </svg>
  );
}
