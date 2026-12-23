// Верхние панели: слева — доска, справа — участники, инструменты встречи и «Поделиться».
import { useEffect, useRef, useState } from 'react';
import {
  UserPlus,
  ChevronLeft,
  DoorOpen,
  Headphones,
  Lightbulb,
  LightbulbOff,
  Link2,
  MessageSquare,
  Mic,
  MicOff,
  PhoneOff,
  Timer,
  ThumbsUp,
} from 'lucide-react';
import { api, board, useMe } from '../state/board.ts';
import { openPanel, toast, ui } from '../state/ui.ts';
import { view } from '../state/view.ts';
import { call, joinCall, leaveCall, setMic } from '../rtc/call.ts';
import { AvatarStack } from '../ui/Avatar.tsx';
import { Modal } from '../ui/Modal.tsx';
import { showCopyText } from '../ui/Dialogs.tsx';
import { getHostKey } from '../lib/identity.ts';
import { TimerPopover } from '../panels/TimerPopover.tsx';

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="logo">
      <rect width="32" height="32" rx="8" fill="#4262FF" />
      <rect x="8" y="8" width="16" height="16" rx="3" fill="#FFD02F" />
      <path d="M8 19 L13 24 L8 24 Z" fill="#E5B000" />
    </svg>
  );
}

export function TopLeft() {
  const title = board.use((s) => s.title);
  const meP = useMe();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title);
  useEffect(() => setDraft(title), [title]);
  const save = async () => {
    setEditing(false);
    const t = draft.trim();
    if (!t || t === title) {
      setDraft(title);
      return;
    }
    const r = await api.rename(t);
    if (!r.ok) setDraft(title);
  };
  return (
    <div className="ui-layer panel top-left">
      <a className="icon-btn" href="/" title="Все доски" aria-label="Все доски">
        <ChevronLeft size={18} />
      </a>
      <Logo />
      {editing ? (
        <input
          className="title-input"
          value={draft}
          autoFocus
          maxLength={120}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void save();
            if (e.key === 'Escape') {
              setDraft(title);
              setEditing(false);
            }
          }}
        />
      ) : (
        <button
          type="button"
          className="board-title"
          title={meP?.isHost ? 'Переименовать' : title}
          onClick={() => meP?.isHost && setEditing(true)}
          disabled={!meP?.isHost}
        >
          {title}
        </button>
      )}
    </div>
  );
}

/** Кнопка ведущего: мигание гирлянд сразу у всех. Видна, только если на доске есть чему мигать. */
function BlinkButton() {
  const on = board.use((s) => s.blinking);
  const has = board.use((s) => Object.values(s.elements).some((e) => e.type === 'garland' || !!e.blink));
  if (!has) return null;
  const toggle = () => void api.setBlinking(!on).then((r) => r.ok && toast(on ? 'Гирлянды не мигают' : 'Гирлянды мигают'));
  return (
    <button type="button" className={`icon-btn${on ? ' is-on' : ''}`} data-tip={on ? 'Выключить мигание' : 'Включить мигание'} aria-label="Мигание гирлянд" aria-pressed={on} onClick={toggle}>
      {on ? <Lightbulb size={19} /> : <LightbulbOff size={19} />}
    </button>
  );
}

export function TopRight() {
  const participants = board.use((s) => s.participants);
  const vote = board.use((s) => s.vote);
  const rooms = board.use((s) => s.rooms);
  const timer = board.use((s) => s.timer);
  const panel = ui.use((s) => s.panel);
  const unread = ui.use((s) => s.unread + s.unreadRoom);
  const timerOpen = ui.use((s) => s.timerOpen);
  const meP = useMe();
  const joined = call.use((s) => s.joined);
  const joining = call.use((s) => s.joining);
  const micOn = call.use((s) => s.micOn);
  const [share, setShare] = useState(false);
  const timerBtn = useRef<HTMLButtonElement>(null);

  const online = Object.values(participants)
    .filter((p) => p.online)
    .sort((a, b) => (a.id === meP?.id ? -1 : b.id === meP?.id ? 1 : a.joinedAt - b.joinedAt));
  const isHost = !!meP?.isHost;
  // На телефоне — один аватар и «+N», иначе кнопки не помещаются.
  const narrow = view.use((s) => s.width <= 560);

  return (
    <div className="ui-layer top-right">
      <div className="panel top-tools">
        <AvatarStack people={online} max={narrow ? 1 : 4} onClick={() => openPanel('people')} />
        <span className="v-sep" />
        {isHost && (
          <button
            ref={timerBtn}
            type="button"
            className={`icon-btn${timerOpen || timer.status !== 'idle' ? ' is-on' : ''}`}
            data-tip="Таймер"
            aria-label="Таймер"
            onClick={() => ui.set({ timerOpen: !ui.get().timerOpen })}
          >
            <Timer size={19} />
          </button>
        )}
        {isHost && <BlinkButton />}
        <button
          type="button"
          className={`icon-btn${panel === 'vote' ? ' is-on' : ''}${vote?.status === 'active' ? ' has-live' : ''}`}
          data-tip="Голосование"
          aria-label="Голосование"
          onClick={() => openPanel('vote')}
        >
          <ThumbsUp size={19} />
        </button>
        <button
          type="button"
          className={`icon-btn${panel === 'rooms' ? ' is-on' : ''}${rooms.status === 'open' ? ' has-live' : ''}`}
          data-tip="Комнаты"
          aria-label="Комнаты"
          onClick={() => openPanel('rooms')}
        >
          <DoorOpen size={19} />
        </button>
        <button
          type="button"
          className={`icon-btn${panel === 'chat' ? ' is-on' : ''}`}
          data-tip="Чат"
          aria-label="Чат"
          onClick={() => openPanel('chat')}
        >
          <MessageSquare size={19} />
          {unread > 0 && <span className="badge">{unread > 9 ? '9+' : unread}</span>}
        </button>
        <span className="v-sep" />
        {joined ? (
          <>
            <button
              type="button"
              className={`icon-btn${micOn ? ' is-on' : ' is-muted'}`}
              data-tip={micOn ? 'Выключить микрофон' : 'Включить микрофон'}
              aria-label="Микрофон"
              onClick={() => setMic(!micOn)}
            >
              {micOn ? <Mic size={19} /> : <MicOff size={19} />}
            </button>
            <button type="button" className="icon-btn danger" data-tip="Выйти из звонка" aria-label="Выйти из звонка" onClick={leaveCall}>
              <PhoneOff size={19} />
            </button>
          </>
        ) : (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void joinCall()} disabled={joining}>
            <Headphones size={17} />
            <span className="hide-narrow">{joining ? 'Подключаю…' : 'Звук'}</span>
          </button>
        )}
      </div>
      <button type="button" className="btn btn-primary share-btn" onClick={() => setShare(true)} aria-label="Поделиться">
        <UserPlus size={17} className="show-narrow" />
        <span className="hide-narrow">Поделиться</span>
      </button>
      {timerOpen && isHost && <TimerPopover onClose={() => ui.set({ timerOpen: false })} />}
      {share && <ShareModal onClose={() => setShare(false)} />}
    </div>
  );
}

function ShareModal({ onClose }: { onClose: () => void }) {
  const boardId = board.use((s) => s.boardId);
  const meP = useMe();
  const link = `${location.origin}/b/${boardId}`;
  const hostKey = boardId ? getHostKey(boardId) : null;
  const hostLink = hostKey ? `${link}#host=${hostKey}` : null;
  const copy = async (text: string, msg: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(msg, 'success');
    } catch {
      showCopyText('Скопируйте ссылку', text);
    }
  };
  return (
    <Modal title="Пригласить на доску" onClose={onClose}>
      <p className="muted">Отправьте ссылку команде. Каждый вводит имя и нажимает «Присоединиться».</p>
      <div className="copy-row">
        <input readOnly value={link} onFocus={(e) => e.target.select()} />
        <button type="button" className="btn btn-primary" onClick={() => void copy(link, 'Ссылка скопирована')}>
          <Link2 size={16} /> Копировать
        </button>
      </div>
      {meP?.isHost && hostLink && (
        <>
          <h3 className="modal-sub">Ссылка для со-фасилитатора</h3>
          <p className="muted small">Даёт права ведущего: комнаты, голосование, таймер. Не отправляйте её всей команде.</p>
          <div className="copy-row">
            <input readOnly value={hostLink} onFocus={(e) => e.target.select()} />
            <button type="button" className="btn btn-ghost" onClick={() => void copy(hostLink, 'Ссылка ведущего скопирована')}>
              Копировать
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
