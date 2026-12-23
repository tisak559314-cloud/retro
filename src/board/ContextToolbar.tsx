// Панель над выделением: цвет, размер текста, дублировать, порядок, закрепить, удалить.
import { useState } from 'react';
import { AArrowDown, AArrowUp, BringToFront, Copy, Lightbulb, Link, Lock, LockOpen, SendToBack, Trash2 } from 'lucide-react';
import type { BoardElement } from '../../shared/types.ts';
import { DOT_COLORS, SHAPE_COLORS, STICKY_COLORS } from '../../shared/palette.ts';
import { canEdit, useMe } from '../state/board.ts';
import type { Camera } from '../state/view.ts';
import { bringToFront, canBlink, canLink, deleteSelection, duplicateSelection, editLink, sendToBack, setColor, setLocked, stepFontSize, toggleBlink } from './actions.ts';

interface Props {
  items: BoardElement[];
  box: { x: number; y: number; w: number; h: number };
  camera: Camera;
}

export function ContextToolbar({ items, box, camera }: Props) {
  const meP = useMe();
  const [palette, setPalette] = useState(false);
  const editable = items.filter((e) => canEdit(e, meP));
  if (!editable.length) return null;

  const isHost = !!meP?.isHost;
  const types = new Set(editable.map((e) => e.type));
  const colorTarget = editable.find((e) => e.type === 'sticky' || e.type === 'shape' || e.type === 'dot');
  const colors = types.has('sticky')
    ? STICKY_COLORS.map((c) => c.fill)
    : types.has('shape')
      ? SHAPE_COLORS
      : types.has('dot')
        ? DOT_COLORS
        : [];
  const hasText = types.has('text') || types.has('shape');
  const allLocked = editable.every((e) => e.locked);
  const blinkable = editable.filter(canBlink);
  const onlyFrames = editable.every((e) => e.type === 'frame');

  const cx = (box.x + box.w / 2) * camera.zoom + camera.x;
  let top = box.y * camera.zoom + camera.y - 58;
  if (top < 72) top = (box.y + box.h) * camera.zoom + camera.y + 14;

  return (
    <div className="ui-layer ctx-bar" style={{ left: cx, top }} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      {colorTarget && colors.length > 0 && !allLocked && (
        <div className="ctx-group">
          <button type="button" className="ctx-btn" title="Цвет" onClick={() => setPalette((v) => !v)}>
            <span className="ctx-swatch" style={{ background: colorTarget.color || colors[0] }} />
          </button>
          {palette && (
            <div className="ctx-palette">
              {colors.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`swatch${(colorTarget.color || '').toLowerCase() === c.toLowerCase() ? ' is-on' : ''}`}
                  style={{ background: c }}
                  aria-label={`Цвет ${c}`}
                  onClick={() => {
                    setColor(c);
                    setPalette(false);
                  }}
                />
              ))}
            </div>
          )}
        </div>
      )}
      {hasText && !allLocked && (
        <>
          <button type="button" className="ctx-btn" title="Меньше текст" onClick={() => stepFontSize(-1)}>
            <AArrowDown size={18} />
          </button>
          <button type="button" className="ctx-btn" title="Больше текст" onClick={() => stepFontSize(1)}>
            <AArrowUp size={18} />
          </button>
          <span className="ctx-sep" />
        </>
      )}
      {!allLocked && !onlyFrames && (
        <>
          <button type="button" className="ctx-btn" title="Дублировать (⌘D)" onClick={duplicateSelection}>
            <Copy size={17} />
          </button>
          <button type="button" className="ctx-btn" title="На передний план" onClick={bringToFront}>
            <BringToFront size={17} />
          </button>
          <button type="button" className="ctx-btn" title="На задний план" onClick={sendToBack}>
            <SendToBack size={17} />
          </button>
        </>
      )}
      {editable.some(canLink) && (
        <button type="button" className={`ctx-btn${editable.some((e) => e.link) ? ' is-on' : ''}`} title="Ссылка" onClick={() => void editLink()}>
          <Link size={17} />
        </button>
      )}
      {blinkable.length > 0 && (
        <button type="button" className={`ctx-btn${blinkable.every((e) => e.blink) ? ' is-on' : ''}`} title="Мигание" onClick={toggleBlink}>
          <Lightbulb size={17} />
        </button>
      )}
      {isHost && (
        <button type="button" className="ctx-btn" title={allLocked ? 'Открепить' : 'Закрепить'} onClick={() => setLocked(!allLocked)}>
          {allLocked ? <LockOpen size={17} /> : <Lock size={17} />}
        </button>
      )}
      {!allLocked && (
        <>
          <span className="ctx-sep" />
          <button type="button" className="ctx-btn danger" title="Удалить (Delete)" onClick={deleteSelection}>
            <Trash2 size={17} />
          </button>
        </>
      )}
    </div>
  );
}
