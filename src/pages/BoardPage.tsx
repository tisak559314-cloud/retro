// Вход на доску: имя, цвет, «Присоединиться». После входа — сама доска.
import { useEffect, useState } from 'react';
import { Crown } from 'lucide-react';
import { USER_COLORS } from '../../shared/palette.ts';
import { board, connect, disconnect } from '../state/board.ts';
import { leaveCall } from '../rtc/call.ts';
import { rest } from '../lib/api.ts';
import {
  getHostKey,
  getSavedColor,
  getSavedName,
  getUserId,
  rememberBoard,
  saveColor,
  saveHostKey,
  saveName,
} from '../lib/identity.ts';
import { BoardView } from '../board/BoardView.tsx';
import { Logo } from '../board/TopBar.tsx';
import { Avatar } from '../ui/Avatar.tsx';

type Meta = { id: string; title: string; online: { name: string; color: string }[]; requireName: boolean };

export function BoardPage({ boardId }: { boardId: string }) {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [joined, setJoined] = useState(false);
  // Человек уже входил в этой вкладке — после обновления страницы возвращаем его сразу, без формы.
  // Вошедший без имени тоже: сервер узнает его по id и оставит прежнее имя.
  const [autoJoin, setAutoJoin] = useState(() => wasJoined(boardId));
  const status = board.use((s) => s.status);
  const boardError = board.use((s) => s.error);

  const join = async (name: string, color: string): Promise<string | null> => {
    // Пустое имя не запоминаем: на другой доске его могут потребовать.
    if (name) saveName(name);
    saveColor(color);
    setJoined(true);
    const err = await connect({ boardId, userId: getUserId(boardId), name, color, hostKey: getHostKey(boardId) });
    if (err) {
      disconnect();
      setJoined(false);
      setJoinedFlag(boardId, false);
      return err;
    }
    setJoinedFlag(boardId, true);
    rememberBoard(boardId, board.get().title || 'Доска');
    return null;
  };

  useEffect(() => {
    if (!autoJoin) return;
    // Через таймер: в StrictMode эффект запускается дважды, а подключиться нужно один раз.
    const t = setTimeout(() => void join(anonymousHere(boardId) ? '' : getSavedName().trim(), getSavedColor()).then(() => setAutoJoin(false)), 0);
    return () => clearTimeout(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Имя на этой доске не требуется — экран входа не показываем: сервер сам даст имя (Visitor, Builder…).
  const [skipError, setSkipError] = useState<string | null>(null);
  const skipForm = !!meta && !meta.requireName && !skipError;
  useEffect(() => {
    if (!skipForm || joined || autoJoin) return;
    setAnonymousHere(boardId, true);
    const t = setTimeout(() => void join('', getSavedColor()).then((e) => e && setSkipError(e)), 0);
    return () => clearTimeout(t);
  }, [skipForm]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    // Ссылка со-фасилитатора: #host=<ключ>. Запоминаем и убираем из адреса.
    const m = location.hash.match(/host=([A-Za-z0-9_-]+)/);
    if (m) {
      saveHostKey(boardId, m[1]);
      history.replaceState(null, '', location.pathname + location.search);
    }
  }, [boardId]);

  // Пока человек на экране входа — раз в 5 с обновляем, кто уже на доске.
  useEffect(() => {
    if (joined) return;
    let alive = true;
    const load = () =>
      rest
        .meta(boardId)
        .then((d) => {
          if (!alive) return;
          setMeta(d);
          setLoadError(null);
        })
        .catch((e: Error) => alive && setLoadError(e.message));
    void load();
    const t = setInterval(load, 5000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [boardId, joined]);

  useEffect(
    () => () => {
      leaveCall();
      disconnect();
    },
    [],
  );

  const title = board.use((s) => s.title);
  useEffect(() => {
    const t = (joined && title) || meta?.title;
    document.title = t ? `${t} — Retro` : 'Retro';
  }, [meta, title, joined]);

  if (status === 'deleted') {
    return (
      <Centered>
        <h1>Доска удалена</h1>
        <p className="muted">Ведущий удалил эту доску.</p>
        <a className="btn btn-primary" href="/">
          На главную
        </a>
      </Centered>
    );
  }

  if (joined && (status === 'ready' || status === 'reconnecting')) return <BoardView />;

  if (autoJoin || (!meta && !loadError) || (skipForm && status !== 'error')) {
    return (
      <Centered>
        <p className="muted">Подключаюсь к доске…</p>
      </Centered>
    );
  }

  if (loadError && !meta) {
    return (
      <Centered>
        <h1>Доска не найдена</h1>
        <p className="muted">Проверьте ссылку или попросите ведущего прислать её ещё раз.</p>
        <a className="btn btn-primary" href="/">
          На главную
        </a>
      </Centered>
    );
  }

  return (
    <JoinScreen
      boardId={boardId}
      meta={meta}
      onJoin={join}
      initialError={skipError || (status === 'error' ? boardError : null)}
    />
  );
}

function JoinScreen({
  boardId,
  meta,
  onJoin,
  initialError,
}: {
  boardId: string;
  meta: Meta | null;
  onJoin: (name: string, color: string) => Promise<string | null>;
  initialError?: string | null;
}) {
  const [name, setName] = useState(getSavedName);
  const [color, setColor] = useState(getSavedColor);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(initialError ?? null);
  const isHost = !!getHostKey(boardId);
  const trimmed = name.trim();
  const optional = meta ? !meta.requireName : false;
  const canJoin = !!trimmed || optional;

  const submit = async () => {
    if (!canJoin || busy) return;
    setBusy(true);
    setErr(null);
    setAnonymousHere(boardId, !trimmed);
    const e = await onJoin(trimmed, color);
    if (e) {
      setErr(e);
      setBusy(false);
    }
  };

  return (
    <div className="join-screen">
      <div className="join-bg" aria-hidden>
        {['#FFF9B1', '#BEDCFF', '#D5F692', '#FFCEE0', '#FFC685', '#D9CCFF', '#A8E8DC', '#FFF9B1'].map((c, i) => (
          <span key={i} className={`join-sticky s${i}`} style={{ background: c }} />
        ))}
      </div>
      <form
        className="join-card"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Logo size={40} />
        <p className="join-kicker">{isHost ? 'Ваша доска' : 'Вас пригласили на доску'}</p>
        <h1 className="join-title">{meta ? meta.title : <span className="skeleton" />}</h1>
        {meta && meta.online.length > 0 && (
          <div className="join-online">
            <div className="join-avatars">
              {meta.online.slice(0, 6).map((p, i) => (
                <Avatar key={i} p={p} size={28} ring />
              ))}
            </div>
            <span>{meta.online.length === 1 ? `${meta.online[0].name} уже на доске` : `Уже на доске: ${meta.online.length}`}</span>
          </div>
        )}
        <label className="field">
          <span>
            Как вас зовут?{optional && <em className="field-opt"> · можно без имени</em>}
          </span>
          <input
            autoFocus
            value={name}
            maxLength={40}
            placeholder={optional ? 'Без имени — войдёте как Visitor, Creator…' : 'Имя и фамилия'}
            autoComplete="name"
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <div className="field">
          <span>Цвет курсора</span>
          <div className="colors">
            {USER_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                className={`color-dot${color === c ? ' is-on' : ''}`}
                style={{ background: c }}
                aria-label={`Цвет ${c}`}
                onClick={() => setColor(c)}
              />
            ))}
          </div>
        </div>
        {isHost && (
          <div className="join-host">
            <Crown size={15} /> Вы входите как ведущий
          </div>
        )}
        {err && <div className="form-error">{err}</div>}
        <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={!canJoin || busy || !meta}>
          {busy ? 'Подключаюсь…' : 'Присоединиться'}
        </button>
      </form>
    </div>
  );
}

function wasJoined(boardId: string): boolean {
  try {
    return sessionStorage.getItem(`retro:joined:${boardId}`) === '1';
  } catch {
    return false;
  }
}

/** Вошёл без имени: после обновления страницы не подставляем имя с других досок. */
function anonymousHere(boardId: string): boolean {
  try {
    return sessionStorage.getItem(`retro:anon:${boardId}`) === '1';
  } catch {
    return false;
  }
}

function setAnonymousHere(boardId: string, on: boolean) {
  try {
    if (on) sessionStorage.setItem(`retro:anon:${boardId}`, '1');
    else sessionStorage.removeItem(`retro:anon:${boardId}`);
  } catch {
    /* приватный режим */
  }
}

function setJoinedFlag(boardId: string, on: boolean) {
  try {
    if (on) sessionStorage.setItem(`retro:joined:${boardId}`, '1');
    else sessionStorage.removeItem(`retro:joined:${boardId}`);
  } catch {
    /* приватный режим */
  }
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div className="center-screen">
      <div className="center-card">
        <Logo size={40} />
        {children}
      </div>
    </div>
  );
}
