// Голосование за стикеры: настройка, ход, итоги.
import { useMemo, useState } from 'react';
import { Minus, Plus, ThumbsUp as VoteIcon, Trophy } from 'lucide-react';
import type { BoardElement } from '../../shared/types.ts';
import { api, board, useMe } from '../state/board.ts';
import { destinationTarget, fitRect } from '../state/view.ts';
import { useFrames } from '../board/BottomBars.tsx';
import { plural } from '../board/TopCenter.tsx';
import { stripMarks } from '../lib/text.tsx';

export function VotePanel() {
  const vote = board.use((s) => s.vote);
  const meP = useMe();
  const isHost = !!meP?.isHost;
  if (!vote) return isHost ? <VoteSetup /> : <div className="empty pad">Голосование ещё не началось. Когда ведущий его запустит, на стикерах появятся кнопки 👍</div>;
  if (vote.status === 'active') return <VoteLive />;
  return <VoteResults />;
}

function VoteSetup() {
  const frames = useFrames();
  const defaultFrame = useMemo(() => {
    const c = destinationTarget();
    return frames.find((f) => c.cx >= f.x && c.cx <= f.x + f.w && c.cy >= f.y && c.cy <= f.y + f.h)?.id || '';
  }, [frames]);
  const [title, setTitle] = useState('');
  const [votes, setVotes] = useState(3);
  const [scope, setScope] = useState<string>(defaultFrame);
  const [allowMultiple, setAllowMultiple] = useState(false);
  const [hideResults, setHideResults] = useState(true);
  const [busy, setBusy] = useState(false);

  const start = async () => {
    setBusy(true);
    await api.voteStart({ title: title.trim(), votesPerUser: votes, allowMultiple, scopeFrameId: scope || null, hideResults });
    setBusy(false);
  };

  return (
    <div className="vote-setup">
      <label className="field">
        <span>Вопрос</span>
        <input value={title} maxLength={120} placeholder="Какие проблемы решаем первыми?" onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
      </label>
      <div className="field">
        <span>Голосов у каждого</span>
        <div className="stepper">
          <button type="button" className="icon-btn" onClick={() => setVotes((v) => Math.max(1, v - 1))} aria-label="Меньше">
            <Minus size={16} />
          </button>
          <span className="stepper-val">{votes}</span>
          <button type="button" className="icon-btn" onClick={() => setVotes((v) => Math.min(20, v + 1))} aria-label="Больше">
            <Plus size={16} />
          </button>
        </div>
      </div>
      <label className="field">
        <span>Где голосуем</span>
        <select value={scope} onChange={(e) => setScope(e.target.value)}>
          <option value="">Вся доска</option>
          {frames.map((f) => (
            <option key={f.id} value={f.id}>
              {f.title || 'Рамка'}
            </option>
          ))}
        </select>
      </label>
      <label className="check">
        <input type="checkbox" checked={allowMultiple} onChange={(e) => setAllowMultiple(e.target.checked)} />
        <span>Можно отдать несколько голосов за один стикер</span>
      </label>
      <label className="check">
        <input type="checkbox" checked={hideResults} onChange={(e) => setHideResults(e.target.checked)} />
        <span>
          Скрывать результаты до конца
          <small>Так голоса не влияют друг на друга</small>
        </span>
      </label>
      <button type="button" className="btn btn-primary btn-block" onClick={() => void start()} disabled={busy}>
        <VoteIcon size={16} /> Начать голосование
      </button>
    </div>
  );
}

function VoteLive() {
  const vote = board.use((s) => s.vote)!;
  const participants = board.use((s) => s.participants);
  const elements = board.use((s) => s.elements);
  const meP = useMe();
  const used = Object.values(vote.mine).reduce((s, n) => s + n, 0);
  const online = Object.values(participants).filter((p) => p.online).length;
  const left = Math.max(0, vote.settings.votesPerUser - used);
  const scope = vote.settings.scopeFrameId ? elements[vote.settings.scopeFrameId] : null;

  return (
    <div className="vote-live">
      <div className="vote-hero">
        <div className="vote-left">{left}</div>
        <div>
          <b>{plural(left, 'голос остался', 'голоса осталось', 'голосов осталось')}</b>
          <div className="muted small">Нажимайте 👍 на стикерах{scope ? ` в «${scope.title}»` : ''}</div>
        </div>
      </div>
      {vote.settings.title && <div className="vote-q">{vote.settings.title}</div>}
      <div className="progress">
        <div className="progress-bar" style={{ width: `${online ? Math.min(100, (vote.voters / online) * 100) : 0}%` }} />
      </div>
      <div className="muted small">
        Проголосовали {vote.voters} из {online}
      </div>
      {scope && (
        <button type="button" className="btn btn-ghost btn-block" onClick={() => fitRect(scope, { padding: 40, maxZoom: 2 })}>
          Перейти к стикерам
        </button>
      )}
      {vote.totals && <ResultsList totals={vote.totals} />}
      {meP?.isHost && (
        <button type="button" className="btn btn-primary btn-block" onClick={() => void api.voteEnd()}>
          Завершить и показать итоги
        </button>
      )}
    </div>
  );
}

function VoteResults() {
  const vote = board.use((s) => s.vote)!;
  const meP = useMe();
  return (
    <div className="vote-results">
      <div className="vote-hero">
        <Trophy size={28} className="trophy" />
        <div>
          <b>Итоги голосования</b>
          {vote.settings.title && <div className="muted small">{vote.settings.title}</div>}
        </div>
      </div>
      <ResultsList totals={vote.totals || {}} />
      {meP?.isHost && (
        <div className="row gap8">
          <button type="button" className="btn btn-ghost grow" onClick={() => void api.voteClear()}>
            Убрать итоги
          </button>
          <button
            type="button"
            className="btn btn-primary grow"
            onClick={async () => {
              const r = await api.voteClear();
              if (!r.ok) return;
            }}
          >
            Новое голосование
          </button>
        </div>
      )}
    </div>
  );
}

function ResultsList({ totals }: { totals: Record<string, number> }) {
  const elements = board.use((s) => s.elements);
  const rows = Object.entries(totals)
    .filter(([id, n]) => n > 0 && elements[id])
    .map(([id, n]) => ({ el: elements[id] as BoardElement, n }))
    .sort((a, b) => b.n - a.n);
  if (!rows.length) return <div className="empty small">Голосов пока нет</div>;
  const max = rows[0].n;
  return (
    <ol className="results">
      {rows.map(({ el, n }, i) => (
        <li key={el.id}>
          <button type="button" className="result" onClick={() => fitRect(el, { padding: 160, maxZoom: 1.6 })}>
            <span className={`result-place${i < 3 ? ` p${i + 1}` : ''}`}>{i + 1}</span>
            <span className="result-swatch" style={{ background: el.color || '#FFF9B1' }} />
            <span className="result-text">{stripMarks(el.text || '').trim() || <i className="muted">пустой стикер</i>}</span>
            <span className="result-n">{n}</span>
            <span className="result-bar" style={{ width: `${(n / max) * 100}%` }} />
          </button>
        </li>
      ))}
    </ol>
  );
}
