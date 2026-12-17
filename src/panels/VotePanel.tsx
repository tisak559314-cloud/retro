// Голосование за стикеры: настройка, ход, итоги.
import { useEffect, useMemo, useState } from 'react';
import { Frame, LayoutGrid, Minus, MousePointerClick, Plus, SquareDashedMousePointer, ThumbsUp as VoteIcon, Timer, Trophy } from 'lucide-react';
import type { BoardElement, VoteScope, VoteSettings, VoteTarget } from '../../shared/types.ts';
import { countVoteTargets, normalizeVoteSettings, voteScopeRects } from '../../shared/vote.ts';
import { api, board, useMe } from '../state/board.ts';
import { ui } from '../state/ui.ts';
import { useServerNow } from '../lib/useNow.ts';
import { fmtClock } from '../lib/time.ts';
import { askConfirm } from '../ui/Dialogs.tsx';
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

const SCOPES: { id: VoteScope; label: string; icon: typeof LayoutGrid; hint: string }[] = [
  { id: 'board', label: 'Вся доска', icon: LayoutGrid, hint: 'Голосуем за всё, что есть на доске' },
  { id: 'frames', label: 'Рамки и зоны', icon: Frame, hint: 'Только внутри выбранных рамок и зон' },
  { id: 'area', label: 'Своя область', icon: SquareDashedMousePointer, hint: 'Обведите место на доске' },
  { id: 'items', label: 'Выбранные', icon: MousePointerClick, hint: 'Только то, что вы выделили' },
];

const TARGETS: { id: VoteTarget; label: string }[] = [
  { id: 'sticky', label: 'Стикеры' },
  { id: 'shape', label: 'Фигуры' },
  { id: 'text', label: 'Текст' },
];

const DURATIONS = [0, 1, 3, 5, 10, 15];

/** Рамку «на экране» подставляем один раз — потом выбор ведущего не трогаем. */
let defaultScopeApplied = false;

const isLocalId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{4,64}$/.test(v);

/** Где идёт голосование — одной строкой для участников. */
function scopeLabel(s: VoteSettings, elements: Record<string, BoardElement>): string {
  if (s.scope === 'frames') {
    const names = s.frameIds.map((id) => elements[id]).filter((e): e is BoardElement => !!e).map((e) => areaName(e, elements));
    if (!names.length) return '';
    return names.length === 1 ? `в «${names[0]}»` : `в ${names.length} ${plural(names.length, 'зоне', 'зонах', 'зонах')}`;
  }
  if (s.scope === 'area') return 'в выделенной области';
  if (s.scope === 'items') return 'за выбранные стикеры';
  return '';
}

/** Что можно отметить — для подсказки «Нажимайте на …». */
function targetsLabel(s: VoteSettings): string {
  if (s.scope === 'items') return 'выбранные идеи';
  const words: Record<VoteTarget, string> = { sticky: 'стикеры', shape: 'фигуры', text: 'тексты' };
  return s.targets.map((t) => words[t]).join(' и ');
}

/** Название рамки или зоны для списка. */
function areaName(el: BoardElement, elements: Record<string, BoardElement>): string {
  if (el.type === 'frame') return el.title || 'Рамка';
  const clean = (v: string) => stripMarks(v).replace(/\s+/g, ' ').trim();
  const short = (t: string) => (t.length > 40 ? `${t.slice(0, 40)}…` : t);
  const own = clean(el.text || el.placeholder || '');
  if (own) return short(own);
  // У зоны шаблона подпись — отдельный текст внутри неё: берём самый крупный заголовок.
  const inside = Object.values(elements).filter(
    (t) => t.type === 'text' && clean(t.text || '') && t.x >= el.x && t.y >= el.y && t.x + t.w <= el.x + el.w && t.y + t.h <= el.y + el.h,
  );
  inside.sort((a, b) => (b.fontSize || 16) - (a.fontSize || 16) || a.y - b.y);
  return inside[0] ? short(clean(inside[0].text || '')) : 'Зона';
}

function VoteSetup() {
  const frames = useFrames();
  const elements = board.use((s) => s.elements);
  const selection = ui.use((s) => s.selection);
  const draft = ui.use((s) => s.voteDraft);
  const pick = ui.use((s) => s.votePick);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<VoteSettings>) => ui.set((s) => ({ voteDraft: { ...s.voteDraft, ...patch } }));

  // Первый раз — рамка, на которую сейчас смотрит ведущий (как раньше).
  useEffect(() => {
    if (defaultScopeApplied) return;
    defaultScopeApplied = true;
    if (ui.get().voteDraft.scope !== 'board' || ui.get().voteDraft.frameIds.length) return;
    const c = destinationTarget();
    const f = frames.find((x) => c.cx >= x.x && c.cx <= x.x + x.w && c.cy >= x.y && c.cy <= x.y + x.h);
    if (f) set({ scope: 'frames', frameIds: [f.id] });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Панель закрыли или голосование началось — выбор на доске больше не нужен.
  useEffect(() => () => ui.set({ votePick: null }), []);

  const picked = draft.frameIds.map((id) => elements[id]).filter((e): e is BoardElement => !!e);
  const zones = useMemo(
    () => picked.filter((e) => e.type !== 'frame'),
    [picked], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const selectable = selection.map((id) => elements[id]).filter((e): e is BoardElement => !!e && (e.type === 'sticky' || e.type === 'shape' || e.type === 'text') && !e.timerMin);
  const fresh = selectable.filter((e) => !draft.itemIds.includes(e.id));
  const settings = useMemo(() => normalizeVoteSettings(draft, isLocalId, (t) => String(t ?? '').slice(0, 120).trim()), [draft]);
  const count = useMemo(() => countVoteTargets(settings, elements), [settings, elements]);
  const needsPick =
    (draft.scope === 'frames' && !picked.length) || (draft.scope === 'area' && !draft.area) || (draft.scope === 'items' && !draft.itemIds.length);

  const toggleFrame = (id: string) => set({ frameIds: draft.frameIds.includes(id) ? draft.frameIds.filter((x) => x !== id) : [...draft.frameIds, id] });
  const toggleTarget = (t: VoteTarget) => {
    const next = draft.targets.includes(t) ? draft.targets.filter((x) => x !== t) : [...draft.targets, t];
    if (next.length) set({ targets: next });
  };

  const start = async () => {
    setBusy(true);
    ui.set({ votePick: null });
    const r = await api.voteStart({ ...settings, title: draft.title.trim() });
    setBusy(false);
    if (r.ok) ui.set((s) => ({ voteDraft: { ...s.voteDraft, title: '' } }));
  };

  return (
    <div className="vote-setup">
      <label className="field">
        <span>Вопрос</span>
        <input value={draft.title} maxLength={120} placeholder="Какие проблемы решаем первыми?" onChange={(e) => set({ title: e.target.value })} onKeyDown={(e) => e.stopPropagation()} />
      </label>

      <div className="field">
        <span>Где голосуем</span>
        <div className="vote-scopes" role="radiogroup" aria-label="Где голосуем">
          {SCOPES.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={draft.scope === id}
              className={`vote-scope${draft.scope === id ? ' is-on' : ''}`}
              onClick={() => {
                ui.set({ votePick: null });
                if (id === 'items' && !draft.itemIds.length && selectable.length) set({ scope: id, itemIds: selectable.map((e) => e.id) });
                else set({ scope: id });
              }}
            >
              <Icon size={18} />
              {label}
            </button>
          ))}
        </div>
        <div className="vote-scope-body">
          {draft.scope === 'board' && <div className="muted small">{SCOPES[0].hint}</div>}

          {draft.scope === 'frames' && (
            <>
              <button type="button" className={`btn btn-block ${pick === 'frames' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => ui.set({ votePick: pick === 'frames' ? null : 'frames' })}>
                <MousePointerClick size={16} /> {pick === 'frames' ? 'Готово' : 'Выбрать на доске'}
              </button>
              <div className="vote-frames no-canvas-wheel">
                {frames.map((f) => (
                  <label key={f.id} className="check vote-frame">
                    <input type="checkbox" checked={draft.frameIds.includes(f.id)} onChange={() => toggleFrame(f.id)} />
                    <span>{areaName(f, elements)}</span>
                  </label>
                ))}
                {zones.map((z) => (
                  <label key={z.id} className="check vote-frame">
                    <input type="checkbox" checked onChange={() => toggleFrame(z.id)} />
                    <span>
                      {areaName(z, elements)} <small>зона</small>
                    </span>
                  </label>
                ))}
                {!frames.length && !zones.length && <div className="muted small">На доске нет рамок — нажмите «Выбрать на доске» и кликните по зоне</div>}
              </div>
            </>
          )}

          {draft.scope === 'area' && (
            <>
              {draft.area ? (
                <div className="vote-picked">
                  <SquareDashedMousePointer size={16} /> Область выбрана
                  <button type="button" className="pill-link" onClick={() => fitRect(draft.area!, { padding: 80, maxZoom: 1.5 })}>
                    Показать
                  </button>
                </div>
              ) : (
                <div className="muted small">{SCOPES[2].hint}: зажмите и протяните рамку вокруг стикеров</div>
              )}
              <button type="button" className={`btn btn-block ${pick === 'area' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => ui.set({ votePick: pick === 'area' ? null : 'area' })}>
                <SquareDashedMousePointer size={16} /> {pick === 'area' ? 'Отмена' : draft.area ? 'Обвести заново' : 'Обвести на доске'}
              </button>
            </>
          )}

          {draft.scope === 'items' && (
            <>
              <div className="muted small">Выделите на доске стикеры или фигуры: щелчок, Shift+щелчок или Shift и рамка мышью.</div>
              {draft.itemIds.length > 0 && (
                <div className="vote-picked">
                  <MousePointerClick size={16} /> Выбрано: {draft.itemIds.filter((id) => elements[id]).length}
                  <button type="button" className="pill-link" onClick={() => set({ itemIds: [] })}>
                    Очистить
                  </button>
                </div>
              )}
              <button
                type="button"
                className="btn btn-ghost btn-block"
                disabled={!fresh.length}
                onClick={() => set({ itemIds: [...draft.itemIds, ...fresh.map((e) => e.id)] })}
              >
                <Plus size={16} />{' '}
                {fresh.length ? `Добавить выделенные · ${fresh.length}` : selectable.length ? 'Выделенные уже добавлены' : 'Сначала выделите стикеры'}
              </button>
            </>
          )}
        </div>
      </div>

      {draft.scope !== 'items' && (
        <div className="field">
          <span>За что голосуем</span>
          <div className="chips">
            {TARGETS.map((t) => (
              <button key={t.id} type="button" className={`chip${draft.targets.includes(t.id) ? ' is-on' : ''}`} aria-pressed={draft.targets.includes(t.id)} onClick={() => toggleTarget(t.id)}>
                {t.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="field">
        <span>Голосов у каждого</span>
        <div className="stepper">
          <button type="button" className="icon-btn" onClick={() => set({ votesPerUser: Math.max(1, draft.votesPerUser - 1) })} aria-label="Меньше">
            <Minus size={16} />
          </button>
          <span className="stepper-val">{draft.votesPerUser}</span>
          <button type="button" className="icon-btn" onClick={() => set({ votesPerUser: Math.min(20, draft.votesPerUser + 1) })} aria-label="Больше">
            <Plus size={16} />
          </button>
        </div>
      </div>

      <div className="field">
        <span>Время</span>
        <div className="chips">
          {DURATIONS.map((m) => (
            <button key={m} type="button" className={`chip${draft.durationMin === m ? ' is-on' : ''}`} aria-pressed={draft.durationMin === m} onClick={() => set({ durationMin: m })}>
              {m ? `${m} мин` : 'Без ограничения'}
            </button>
          ))}
        </div>
      </div>

      <label className="check">
        <input type="checkbox" checked={draft.allowMultiple} onChange={(e) => set({ allowMultiple: e.target.checked })} />
        <span>Можно отдать несколько голосов за одну идею</span>
      </label>
      <label className="check">
        <input type="checkbox" checked={draft.hideResults} onChange={(e) => set({ hideResults: e.target.checked })} />
        <span>
          Скрывать результаты до конца
          <small>Так голоса не влияют друг на друга</small>
        </span>
      </label>

      <div className={`vote-count${count ? '' : ' is-empty'}`}>
        {needsPick
          ? draft.scope === 'items'
            ? 'Выделите стикеры на доске'
            : 'Выберите место на доске'
          : count
            ? `Можно голосовать за ${count} ${plural(count, 'объект', 'объекта', 'объектов')}`
            : 'Здесь пока не за что голосовать: нет идей с текстом'}
      </div>
      <button type="button" className="btn btn-primary btn-block" onClick={() => void start()} disabled={busy || needsPick || !count}>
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
  const now = useServerNow(!!vote.endsAt, 500);
  const used = Object.values(vote.mine).reduce((s, n) => s + n, 0);
  const online = Object.values(participants).filter((p) => p.online).length;
  const left = Math.max(0, vote.settings.votesPerUser - used);
  const where = scopeLabel(vote.settings, elements);
  const rects = voteScopeRects(vote.settings, elements);
  const timeLeft = vote.endsAt ? vote.endsAt - now : null;

  return (
    <div className="vote-live">
      <div className="vote-hero">
        <div className="vote-left">{left}</div>
        <div>
          <b>{plural(left, 'голос остался', 'голоса осталось', 'голосов осталось')}</b>
          <div className="muted small">
            Нажимайте на {targetsLabel(vote.settings)}
            {where && vote.settings.scope !== 'items' ? ` ${where}` : ''}
          </div>
        </div>
      </div>
      {vote.settings.title && <div className="vote-q">{vote.settings.title}</div>}
      {timeLeft !== null && (
        <div className={`vote-clock${timeLeft < 30_000 ? ' is-ending' : ''}`}>
          <Timer size={16} /> {fmtClock(timeLeft)}
          {meP?.isHost && (
            <button type="button" className="pill-link" onClick={() => void api.voteExtend(1)}>
              +1 мин
            </button>
          )}
        </div>
      )}
      <div className="progress">
        <div className="progress-bar" style={{ width: `${online ? Math.min(100, ((vote.done ?? 0) / online) * 100) : 0}%` }} />
      </div>
      <div className="muted small">
        Отдали все голоса: {vote.done ?? 0} из {online}
        {vote.voters > (vote.done ?? 0) ? ` · ещё голосуют: ${vote.voters - (vote.done ?? 0)}` : ''}
      </div>
      {rects && rects.length > 0 && (
        <button type="button" className="btn btn-ghost btn-block" onClick={() => fitRect(unionRect(rects), { padding: 60, maxZoom: 2 })}>
          Перейти к голосованию
        </button>
      )}
      {vote.totals && <ResultsList totals={vote.totals} />}
      {meP?.isHost && !vote.endsAt && (
        <button type="button" className="btn btn-ghost btn-block" onClick={() => void api.voteExtend(3)}>
          <Timer size={16} /> Дать 3 минуты
        </button>
      )}
      {meP?.isHost && (
        <button type="button" className="btn btn-primary btn-block" onClick={() => void api.voteEnd()}>
          Завершить и показать итоги
        </button>
      )}
      {meP?.isHost && (
        <button
          type="button"
          className="pill-link vote-cancel"
          onClick={async () => {
            const yes = await askConfirm({ title: 'Отменить голосование?', text: 'Голоса пропадут, итоги никто не увидит.', ok: 'Отменить голосование', danger: true });
            if (yes) void api.voteClear();
          }}
        >
          Отменить без итогов
        </button>
      )}
    </div>
  );
}

function unionRect(rs: { x: number; y: number; w: number; h: number }[]) {
  const x = Math.min(...rs.map((r) => r.x));
  const y = Math.min(...rs.map((r) => r.y));
  return { x, y, w: Math.max(...rs.map((r) => r.x + r.w)) - x, h: Math.max(...rs.map((r) => r.y + r.h)) - y };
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
  const sum = rows.reduce((a, r) => a + r.n, 0);
  // Одинаковое число голосов — одинаковое место.
  const places = rows.map((r) => 1 + rows.filter((x) => x.n > r.n).length);
  return (
    <>
      <div className="muted small results-sum">
        {sum} {plural(sum, 'голос', 'голоса', 'голосов')} · {rows.length} {plural(rows.length, 'идея', 'идеи', 'идей')}
      </div>
      <ol className="results">
        {rows.map(({ el, n }, i) => (
          <li key={el.id}>
            <button type="button" className="result" onClick={() => fitRect(el, { padding: 160, maxZoom: 1.6 })}>
              <span className={`result-place${places[i] <= 3 ? ` p${places[i]}` : ''}`}>{places[i]}</span>
              <span
                className={`result-swatch${el.type === 'text' ? ' is-text' : ''}`}
                style={{ background: el.type === 'text' ? 'transparent' : el.color || (el.type === 'shape' ? '#fff' : '#FFF9B1') }}
              />
              <span className="result-text">{stripMarks(el.text || '').trim() || <i className="muted">без текста</i>}</span>
              <span className="result-n">{n}</span>
              <span className="result-bar" style={{ width: `${(n / max) * 100}%` }} />
            </button>
          </li>
        ))}
      </ol>
    </>
  );
}
