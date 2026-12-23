// Главная: мои доски и создание новой ретроспективы.
import { useEffect, useMemo, useState } from 'react';
import { Compass, LayoutTemplate, TreePine, MoreHorizontal, Plus, Square, Trash2, Users } from 'lucide-react';
import type { BoardListItem } from '../../shared/types.ts';
import { rest, type TemplateId } from '../lib/api.ts';
import { forgetBoard, getHostKey, getRecent, saveHostKey } from '../lib/identity.ts';
import { fmtDate } from '../lib/time.ts';
import { Logo } from '../board/TopBar.tsx';
import { Modal } from '../ui/Modal.tsx';
import { askConfirm, showMessage } from '../ui/Dialogs.tsx';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const STEP_COLORS = ['#4262FF', '#F76B15', '#2E9E5B', '#0090FF', '#7B61FF', '#E5484D', '#D6409F', '#D97706'];
/** Цвета шагов «Ретро 2» — как в его рамках. */
const RETRO2_COLORS = ['#4262FF', '#F76B15', '#2E9E5B', '#0090FF', '#7B61FF', '#E5484D', '#D6409F'];
/** Цвета шагов «Ретро-квеста» — как в его рамках. */
const QUEST_COLORS = ['#4262FF', '#2E9E5B', '#0090FF', '#F76B15', '#E5484D', '#7B61FF', '#D6409F', '#E5A000'];

export function Home() {
  const [boards, setBoards] = useState<BoardListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Открыто окно «Новая доска» и какой шаблон в нём выбран. */
  const [creating, setCreating] = useState<TemplateId | null>(null);
  const [recent, setRecent] = useState(getRecent);

  useEffect(() => {
    document.title = 'Retro — доски для ретроспектив';
    rest
      .list(getRecent().map((r) => r.id))
      .then(setBoards)
      .catch((e: Error) => setError(e.message));
  }, []);

  const mine = useMemo(() => {
    if (!boards) return [];
    const byId = new Map(boards.map((b) => [b.id, b]));
    return recent.map((r) => byId.get(r.id)).filter(Boolean) as BoardListItem[];
  }, [boards, recent]);

  const remove = async (b: BoardListItem) => {
    const key = getHostKey(b.id);
    if (!key) {
      forgetBoard(b.id);
      setRecent(getRecent());
      return;
    }
    const ok = await askConfirm({ title: `Удалить доску «${b.title}»?`, text: 'Доска удалится у всех участников. Это нельзя отменить.', ok: 'Удалить', danger: true });
    if (!ok) return;
    try {
      await rest.remove(b.id, key);
      forgetBoard(b.id);
      setRecent(getRecent());
      setBoards((list) => list?.filter((x) => x.id !== b.id) || null);
    } catch (e) {
      showMessage('Не удалось удалить доску', (e as Error).message);
    }
  };

  return (
    <div className="home">
      <header className="home-head">
        <div className="home-brand">
          <Logo size={32} />
          <span>Retro</span>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setCreating('retro')}>
          <Plus size={18} /> Новая доска
        </button>
      </header>

      <main className="home-main">
        <section className="home-hero">
          <button type="button" className="template-tile is-main" onClick={() => setCreating('retro')}>
            <span className="tile-strip">
              {STEP_COLORS.map((c) => (
                <span key={c} style={{ background: c }} />
              ))}
            </span>
            <span className="tile-title">Ретроспектива · 8 шагов</span>
            <span className="tile-sub">Team Pulse, Health Check, Sailboat, комнаты для групп, голосование, Action Plan</span>
          </button>
          <button type="button" className="template-tile" onClick={() => setCreating('retro2')}>
            <span className="tile-strip">
              {RETRO2_COLORS.map((c) => (
                <span key={c} style={{ background: c }} />
              ))}
            </span>
            <span className="tile-title">Ретро 2</span>
            <span className="tile-sub">Новогоднее, 7 шагов: Follow-up, Weather Forecast, New Year Box, Secret Santa, Action Plan</span>
          </button>
          <button type="button" className="template-tile" onClick={() => setCreating('quest')}>
            <span className="tile-strip">
              {QUEST_COLORS.map((c) => (
                <span key={c} style={{ background: c }} />
              ))}
            </span>
            <span className="tile-title">Ретро · Квест</span>
            <span className="tile-sub">Проверка прошлых действий, карта спринта, корзины, голосование, группы, план</span>
          </button>
        </section>

        <section>
          <h2 className="home-h2">Мои доски</h2>
          {error && <div className="form-error">Не удалось загрузить доски: {error}</div>}
          {!boards && !error && <div className="muted">Загружаю…</div>}
          {boards && mine.length === 0 && (
            <div className="home-empty">
              <p>Здесь появятся доски, которые вы создали или открывали.</p>
              <button type="button" className="btn btn-primary" onClick={() => setCreating('retro')}>
                <Plus size={18} /> Создать первую доску
              </button>
            </div>
          )}
          <div className="board-grid">
            {mine.map((b) => (
              <BoardCard key={b.id} b={b} isHost={!!getHostKey(b.id)} onRemove={() => void remove(b)} />
            ))}
          </div>
        </section>
      </main>
      {creating && <CreateModal initial={creating} onClose={() => setCreating(null)} />}
    </div>
  );
}

function BoardCard({ b, isHost, onRemove }: { b: BoardListItem; isHost: boolean; onRemove: () => void }) {
  const [menu, setMenu] = useState(false);
  return (
    <div className="board-card">
      <a href={`/b/${b.id}`} className="board-thumb" aria-label={b.title}>
        <span className="thumb-strip">
          {STEP_COLORS.map((c) => (
            <span key={c} style={{ background: c }} />
          ))}
        </span>
        <span className="thumb-stickies">
          {['#FFF9B1', '#BEDCFF', '#D5F692', '#FFCEE0', '#FFC685'].map((c) => (
            <span key={c} style={{ background: c }} />
          ))}
        </span>
      </a>
      <div className="board-info">
        <a href={`/b/${b.id}`} className="board-name">
          {b.title}
        </a>
        <div className="board-meta">
          <span>{fmtDate(b.updatedAt)}</span>
          {b.online > 0 && (
            <span className="live">
              <Users size={13} /> {b.online} онлайн
            </span>
          )}
          {isHost && <span className="tag">ведущий</span>}
        </div>
      </div>
      <button type="button" className="icon-btn board-more" aria-label="Ещё" onClick={() => setMenu((v) => !v)}>
        <MoreHorizontal size={18} />
      </button>
      {menu && (
        <div className="menu board-menu" onMouseLeave={() => setMenu(false)}>
          <button type="button" className="menu-item danger" onClick={onRemove}>
            <Trash2 size={15} /> {isHost ? 'Удалить доску' : 'Убрать из списка'}
          </button>
        </div>
      )}
    </div>
  );
}

function CreateModal({ initial, onClose }: { initial: TemplateId; onClose: () => void }) {
  const now = new Date();
  const [title, setTitle] = useState(`Retrospective · ${MONTHS[now.getMonth()]} ${now.getFullYear()}`);
  const [template, setTemplate] = useState<TemplateId>(initial);
  const [requireName, setRequireName] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const create = async () => {
    if (!title.trim() || busy) return;
    setBusy(true);
    try {
      const r = await rest.create(title.trim(), template, requireName);
      saveHostKey(r.id, r.hostKey);
      location.assign(`/b/${r.id}`);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <Modal title="Новая доска" onClose={onClose} width={600}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <label className="field">
          <span>Название</span>
          <input autoFocus value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder="Команда | Retrospective #1 | Ноябрь" />
        </label>
        <div className="field">
          <span>Шаблон</span>
          <div className="template-pick">
            <button type="button" className={`template-opt${template === 'retro' ? ' is-on' : ''}`} onClick={() => setTemplate('retro')}>
              <LayoutTemplate size={20} />
              <b>Ретро · 8 шагов</b>
              <small>Комнаты для групп, голосование и таймер</small>
            </button>
            <button type="button" className={`template-opt${template === 'retro2' ? ' is-on' : ''}`} onClick={() => setTemplate('retro2')}>
              <TreePine size={20} />
              <b>Ретро 2</b>
              <small>Новогоднее: погода, коробка, Тайный Санта</small>
            </button>
            <button type="button" className={`template-opt${template === 'quest' ? ' is-on' : ''}`} onClick={() => setTemplate('quest')}>
              <Compass size={20} />
              <b>Ретро · Квест</b>
              <small>Карта спринта, корзины, план с помощниками</small>
            </button>
            <button type="button" className={`template-opt${template === 'blank' ? ' is-on' : ''}`} onClick={() => setTemplate('blank')}>
              <Square size={20} />
              <b>Пустая доска</b>
              <small>Рамки и стикеры добавите сами</small>
            </button>
          </div>
        </div>
        <label className="check">
          <input type="checkbox" checked={requireName} onChange={(e) => setRequireName(e.target.checked)} />
          <span>
            Требовать имя при входе
            <small>{requireName ? 'Участник не войдёт, пока не напишет имя' : 'Экран с именем не покажем: все войдут сразу как Builder, Creator, Explorer…'}</small>
          </span>
        </label>
        {err && <div className="form-error">{err}</div>}
        <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={!title.trim() || busy}>
          {busy ? 'Создаю…' : 'Создать доску'}
        </button>
      </form>
    </Modal>
  );
}
