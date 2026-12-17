// Центр сверху: таймер, ход голосования, комната, в которой вы сейчас.
import { useEffect, useRef, useState } from 'react';
import { DoorOpen, LogOut, Megaphone, ThumbsUp, Timer, Volume2, VolumeX, X } from 'lucide-react';
import { api, board, useMe } from '../state/board.ts';
import { openPanel, ui } from '../state/ui.ts';
import { chime, fmtClock } from '../lib/time.ts';
import { useServerNow } from '../lib/useNow.ts';

export function TopCenter() {
  const timer = board.use((s) => s.timer);
  const vote = board.use((s) => s.vote);
  const rooms = board.use((s) => s.rooms);
  const participants = board.use((s) => s.participants);
  const announcement = ui.use((s) => s.announcement);
  const meP = useMe();
  const isHost = !!meP?.isHost;
  const live = timer.status === 'running' || rooms.status === 'open' || (vote?.status === 'active' && !!vote.endsAt);
  const now = useServerNow(live);

  const timerLeft = timer.status === 'running' && timer.endsAt ? timer.endsAt - now : timer.remainingMs;
  // Таймер, истёкший до открытия страницы, не звенит: звонок — только когда время кончается на глазах.
  const chimed = useRef<number | null>(timer.status === 'running' && timer.endsAt && timer.endsAt <= now ? timer.endsAt : null);
  const [soundOn, setSoundOnState] = useState(() => localStorage.getItem('retro:timerSound') !== 'off');
  const setSoundOn = (v: boolean) => {
    setSoundOnState(v);
    try {
      localStorage.setItem('retro:timerSound', v ? 'on' : 'off');
    } catch {
      /* приватный режим */
    }
  };
  useEffect(() => {
    if (timer.status !== 'running' || !timer.endsAt) {
      chimed.current = null;
      return;
    }
    if (timerLeft <= 0 && chimed.current !== timer.endsAt) {
      chimed.current = timer.endsAt;
      if (soundOn) chime();
    }
  }, [timerLeft, timer.status, timer.endsAt, soundOn]);

  const myRoom = meP?.roomId ? rooms.rooms.find((r) => r.id === meP.roomId) : null;
  const roomLeft = rooms.status === 'open' && rooms.endsAt ? rooms.endsAt - now : null;
  const used = vote ? Object.values(vote.mine).reduce((s, n) => s + n, 0) : 0;
  const inRoom = myRoom ? Object.values(participants).filter((p) => p.online && p.roomId === myRoom.id).length : 0;

  return (
    <div className="ui-layer top-center">
      {announcement && (
        <div className="panel announce" role="alert">
          <Megaphone size={20} />
          <div className="grow">
            <div className="announce-by">{announcement.by} — всем комнатам</div>
            <div className="announce-text">{announcement.text}</div>
          </div>
          <button type="button" className="icon-btn sm" aria-label="Скрыть" onClick={() => ui.set({ announcement: null })}>
            <X size={16} />
          </button>
        </div>
      )}
      {timer.status !== 'idle' && (
        <div className={`panel pill timer-pill${timerLeft <= 0 ? ' is-over' : ''}${timer.status === 'paused' ? ' is-paused' : ''}`}>
          <Timer size={16} />
          <span className="mono">{timerLeft <= 0 ? 'Время вышло' : fmtClock(timerLeft)}</span>
          {timer.status === 'paused' && <span className="pill-note">пауза</span>}
          {timer.by && !isHost && (
            <span className="pill-note" title="Кто поставил таймер">
              · {timer.by}
            </span>
          )}
          <button
            type="button"
            className="pill-icon"
            onClick={() => setSoundOn(!soundOn)}
            aria-label={soundOn ? 'Выключить звук таймера' : 'Включить звук таймера'}
            data-tip={soundOn ? 'Звук сигнала включён' : 'Звук сигнала выключен'}
          >
            {soundOn ? <Volume2 size={15} /> : <VolumeX size={15} />}
          </button>
          {isHost && (
            <button type="button" className="pill-link" onClick={() => ui.set({ timerOpen: true })}>
              Управлять
            </button>
          )}
        </div>
      )}

      {vote?.status === 'active' && (
        <div className="panel pill vote-pill">
          <ThumbsUp size={16} />
          <span>
            {vote.settings.title || 'Голосование'} · осталось <b>{Math.max(0, vote.settings.votesPerUser - used)}</b> из {vote.settings.votesPerUser}
          </span>
          <span className="pill-note">проголосовали: {vote.voters}</span>
          {vote.endsAt && <span className={`mono pill-note${vote.endsAt - now < 30_000 ? ' is-over' : ''}`}>{fmtClock(vote.endsAt - now)}</span>}
          {vote.endsAt && isHost && (
            <button type="button" className="pill-link" onClick={() => void api.voteExtend(1)}>
              +1 мин
            </button>
          )}
          {isHost ? (
            <button type="button" className="btn btn-primary btn-xs" onClick={() => void api.voteEnd()}>
              Завершить
            </button>
          ) : (
            <button type="button" className="pill-link" onClick={() => openPanel('vote')}>
              Подробнее
            </button>
          )}
        </div>
      )}

      {myRoom ? (
        <div className="panel pill room-pill" style={{ ['--room' as string]: myRoom.color }}>
          <span className="room-dot" />
          <span>
            <b>{myRoom.name}</b> · {inRoom} {plural(inRoom, 'участник', 'участника', 'участников')}
          </span>
          {roomLeft !== null && <span className={`mono pill-note${roomLeft <= 0 ? ' is-over' : ''}`}>{roomLeft <= 0 ? 'время вышло' : fmtClock(roomLeft)}</span>}
          <button type="button" className="btn btn-ghost btn-xs" onClick={() => void api.enterRoom(null)}>
            <LogOut size={14} /> Выйти
          </button>
        </div>
      ) : (
        rooms.status === 'open' && (
          <div className="panel pill room-pill is-main">
            <DoorOpen size={16} />
            <span>Комнаты открыты</span>
            {roomLeft !== null && <span className={`mono pill-note${roomLeft <= 0 ? ' is-over' : ''}`}>{roomLeft <= 0 ? 'время вышло' : fmtClock(roomLeft)}</span>}
            <button type="button" className="pill-link" onClick={() => openPanel('rooms')}>
              {isHost ? 'Управлять' : 'Выбрать'}
            </button>
          </div>
        )
      )}
    </div>
  );
}

export function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}
