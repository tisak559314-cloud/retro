// Левая панель инструментов.
import { Frame, Hand, MousePointer2, Redo2, Smile, Sparkles, Square, StickyNote, Type, Undo2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { STICKY_COLORS } from '../../shared/palette.ts';
import { redo, undo, useMe } from '../state/board.ts';
import { ui, type Tool } from '../state/ui.ts';
import { ART_KINDS } from '../../shared/art.ts';
import { ArtIcon, artName } from './Art.tsx';

const TOOLS: { id: Tool; label: string; key: string; icon: ReactNode; host?: boolean }[] = [
  { id: 'select', label: 'Выбор', key: 'V', icon: <MousePointer2 size={20} /> },
  { id: 'hand', label: 'Рука — двигать доску', key: 'H', icon: <Hand size={20} /> },
  { id: 'sticky', label: 'Стикер', key: 'N', icon: <StickyNote size={20} /> },
  { id: 'text', label: 'Текст', key: 'T', icon: <Type size={20} /> },
  { id: 'shape', label: 'Фигура', key: 'R', icon: <Square size={20} /> },
  { id: 'art', label: 'Смайлик', key: 'E', icon: <Smile size={20} /> },
  { id: 'garland', label: 'Гирлянда', key: 'G', icon: <Sparkles size={20} /> },
  { id: 'frame', label: 'Рамка', key: 'F', icon: <Frame size={20} />, host: true },
];

export function Toolbar() {
  const tool = ui.use((s) => s.tool);
  const stickyColor = ui.use((s) => s.stickyColor);
  const artKind = ui.use((s) => s.artKind);
  const meP = useMe();
  return (
    <div className="ui-layer toolbar-wrap">
      <div className="panel toolbar">
        {TOOLS.filter((t) => !t.host || meP?.isHost).map((t) => (
          <button
            key={t.id}
            type="button"
            className={`tool-btn${tool === t.id ? ' is-on' : ''}`}
            onClick={() => ui.set({ tool: t.id, selection: t.id === 'select' ? ui.get().selection : [] })}
            aria-label={t.label}
            data-tip={`${t.label} · ${t.key}`}
          >
            {t.icon}
            {t.id === 'sticky' && <span className="tool-dot" style={{ background: stickyColor }} />}
          </button>
        ))}
      </div>
      {tool === 'sticky' && (
        <div className="panel sticky-palette">
          {STICKY_COLORS.map((c) => (
            <button
              key={c.key}
              type="button"
              className={`swatch big${stickyColor === c.fill ? ' is-on' : ''}`}
              style={{ background: c.fill }}
              aria-label={c.name}
              title={c.name}
              onClick={() => ui.set({ stickyColor: c.fill })}
            />
          ))}
          <span className="palette-hint">Кликните на доске</span>
        </div>
      )}
      {tool === 'art' && (
        <div className="panel art-palette">
          {ART_KINDS.map((k) => (
            <button
              key={k}
              type="button"
              className={`art-pick${artKind === k ? ' is-on' : ''}`}
              aria-label={artName(k)}
              title={artName(k)}
              onClick={() => ui.set({ artKind: k })}
            >
              <ArtIcon kind={k} />
            </button>
          ))}
          <span className="palette-hint">Кликните на доске</span>
        </div>
      )}
      <div className="panel toolbar">
        <button type="button" className="tool-btn" onClick={undo} aria-label="Отменить" data-tip="Отменить · ⌘Z">
          <Undo2 size={20} />
        </button>
        <button type="button" className="tool-btn" onClick={redo} aria-label="Повторить" data-tip="Повторить · ⇧⌘Z">
          <Redo2 size={20} />
        </button>
      </div>
    </div>
  );
}
