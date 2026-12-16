// Таймер фасилитатора: готовые минуты, старт, пауза, +1 мин, сброс.
import { useState } from 'react';
import { Minus, Pause, Play, Plus, RotateCcw, X } from 'lucide-react';
import { api, board } from '../state/board.ts';
import { fmtClock } from '../lib/time.ts';
import { useServerNow } from '../lib/useNow.ts';

const PRESETS = [1, 3, 5, 7, 10, 13, 15, 20];

export function TimerPopover({ onClose }: { onClose: () => void }) {
  const timer = board.use((s) => s.timer);
  const [minutes, setMinutes] = useState(Math.round(timer.durationMs / 60000) || 5);
  const now = useServerNow(timer.status === 'running');
  const left = timer.status === 'running' && timer.endsAt ? timer.endsAt - now : timer.remainingMs;

  return (
    <div className="ui-layer panel popover timer-pop" onPointerDown={(e) => e.stopPropagation()}>
      <div className="pop-head">
        <strong>Таймер</strong>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Закрыть">
          <X size={16} />
        </button>
      </div>
      <div className="pop-body">
      {timer.status === 'idle' ? (
        <>
          <div className="chips">
            {PRESETS.map((m) => (
              <button key={m} type="button" className={`chip${minutes === m ? ' is-on' : ''}`} onClick={() => setMinutes(m)}>
                {m} мин
              </button>
            ))}
          </div>
          <div className="stepper">
            <button type="button" className="icon-btn" onClick={() => setMinutes((m) => Math.max(1, m - 1))} aria-label="Меньше">
              <Minus size={16} />
            </button>
            <span className="stepper-val">{minutes} мин</span>
            <button type="button" className="icon-btn" onClick={() => setMinutes((m) => Math.min(180, m + 1))} aria-label="Больше">
              <Plus size={16} />
            </button>
          </div>
          <button type="button" className="btn btn-primary btn-block" onClick={() => void api.timer({ type: 'start', durationMs: minutes * 60_000 })}>
            <Play size={16} /> Запустить для всех
          </button>
        </>
      ) : (
        <>
          <div className={`timer-big${left <= 0 ? ' is-over' : ''}`}>{left <= 0 ? '00:00' : fmtClock(left)}</div>
          <div className="row gap8">
            {timer.status === 'running' ? (
              <button type="button" className="btn btn-ghost grow" onClick={() => void api.timer({ type: 'pause' })}>
                <Pause size={16} /> Пауза
              </button>
            ) : (
              <button type="button" className="btn btn-primary grow" onClick={() => void api.timer({ type: 'resume' })}>
                <Play size={16} /> Продолжить
              </button>
            )}
            <button type="button" className="btn btn-ghost" onClick={() => void api.timer({ type: 'add', ms: 60_000 })}>
              +1 мин
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => void api.timer({ type: 'reset' })} aria-label="Сбросить" title="Сбросить">
              <RotateCcw size={16} />
            </button>
          </div>
        </>
      )}
      </div>
    </div>
  );
}
