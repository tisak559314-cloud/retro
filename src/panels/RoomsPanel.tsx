// Комнаты для групповой работы — как в Zoom: распределить, открыть, зайти, выйти, закрыть.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Crosshair, DoorOpen, Eye, LogIn, LogOut, Megaphone, Minus, Plus, Shuffle, Trash2, UserPlus, X } from 'lucide-react';
import type { Participant, Room } from '../../shared/types.ts';
import { api, board, useMe } from '../state/board.ts';
import { toast, ui } from '../state/ui.ts';
import { fitRect } from '../state/view.ts';
import { Avatar } from '../ui/Avatar.tsx';
import { askConfirm } from '../ui/Dialogs.tsx';
import { fmtClock } from '../lib/time.ts';
import { useServerNow } from '../lib/useNow.ts';
import { plural } from '../board/TopCenter.tsx';

const DURATIONS = [5, 10, 13, 15, 20, 30];

export function showRoomArea(room: Room) {
  const a = room.areaId ? board.get().elements[room.areaId] : undefined;
  if (a) fitRect({ x: a.x, y: a.y, w: a.w, h: a.h }, { padding: 48, maxZoom: 1.4, top: 128 });
}

export function RoomsPanel() {
  const meP = useMe();
  return meP?.isHost ? <HostRooms /> : <GuestRooms />;
}

function useRoomData() {
  const rooms = board.use((s) => s.rooms);
  const participants = board.use((s) => s.participants);
  const people = useMemo(
    () =>
      Object.values(participants).sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name, 'ru')),
    [participants],
  );
  return { rooms, participants, people };
}

function Countdown({ endsAt, prefix }: { endsAt: number | null; prefix?: string }) {
  const now = useServerNow(!!endsAt, 500);
  if (!endsAt) return null;
  const left = endsAt - now;
  if (left <= 0) return <span className="is-over">{prefix ? 'Время вышло' : 'время вышло'}</span>;
  return (
    <>
      {prefix}
      <span className="mono">{fmtClock(left)}</span>
    </>
  );
}

// ───────────────────────── фасилитатор ─────────────────────────

function HostRooms() {
  const { rooms, participants, people } = useRoomData();
  const meP = useMe();
  const [count, setCount] = useState(() => Math.max(2, rooms.rooms.length || 2));
  const [broadcast, setBroadcast] = useState('');
  const open = rooms.status === 'open';

  const assigned = new Set(rooms.rooms.flatMap((r) => r.memberIds));
  const free = people.filter((p) => !p.isHost && !assigned.has(p.id) && p.online);
  const onlineGuests = people.filter((p) => p.online && !p.isHost).length;

  const sendBroadcast = async () => {
    const t = broadcast.trim();
    if (!t) return;
    const r = await api.rooms({ type: 'broadcast', text: t });
    if (r.ok) {
      setBroadcast('');
      toast('Сообщение отправлено во все комнаты', 'success');
    }
  };

  return (
    <div className="rooms">
      {open ? (
        <div className="rooms-status is-open">
          <DoorOpen size={18} />
          <div className="grow">
            <b>Комнаты открыты</b>
            <div className="muted small">
              <Countdown endsAt={rooms.endsAt} prefix="Осталось " />
            </div>
          </div>
          <button type="button" className="btn btn-ghost btn-xs" onClick={() => void api.rooms({ type: 'extend', minutes: 1 })}>
            +1 мин
          </button>
          <button type="button" className="btn btn-ghost btn-xs" onClick={() => void api.rooms({ type: 'extend', minutes: 5 })}>
            +5 мин
          </button>
        </div>
      ) : (
        <div className="rooms-auto">
          <div>
            <b>Распределить автоматически</b>
            <div className="muted small">
              {onlineGuests} {plural(onlineGuests, 'участник', 'участника', 'участников')} онлайн — случайно и поровну
            </div>
          </div>
          <div className="rooms-auto-row">
            <span className="muted small">Комнат</span>
            <div className="stepper sm">
              <button type="button" className="icon-btn" onClick={() => setCount((c) => Math.max(1, c - 1))} aria-label="Меньше комнат">
                <Minus size={14} />
              </button>
              <span className="stepper-val">{count}</span>
              <button type="button" className="icon-btn" onClick={() => setCount((c) => Math.min(26, c + 1))} aria-label="Больше комнат">
                <Plus size={14} />
              </button>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm grow"
              onClick={async () => {
                if (onlineGuests === 0) {
                  toast('Пока некого распределять: участники ещё не зашли', 'error');
                  return;
                }
                const r = await api.rooms({ type: 'distribute', count });
                if (r.ok) toast('Участники распределены', 'success');
              }}
            >
              <Shuffle size={15} /> Распределить
            </button>
          </div>
        </div>
      )}

      <div className="room-list">
        {rooms.rooms.map((r) => (
          <HostRoomCard key={r.id} room={r} participants={participants} people={people} open={open} myRoomId={meP?.roomId ?? null} />
        ))}
        {!open && (
          <button type="button" className="btn btn-dashed" onClick={() => void api.rooms({ type: 'create' })}>
            <Plus size={16} /> Добавить комнату
          </button>
        )}
      </div>

      {free.length > 0 && (
        <div className="free-people">
          <div className="section-title">Без комнаты · {free.length}</div>
          <div className="free-list">
            {free.map((p) => (
              <FreePerson key={p.id} p={p} rooms={rooms.rooms} />
            ))}
          </div>
        </div>
      )}

      {open ? (
        <div className="rooms-foot">
          <div className="broadcast">
            <Megaphone size={16} />
            <input
              value={broadcast}
              maxLength={500}
              placeholder="Сообщение всем комнатам"
              onChange={(e) => setBroadcast(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') void sendBroadcast();
              }}
            />
            <button type="button" className="btn btn-ghost btn-xs" onClick={() => void sendBroadcast()} disabled={!broadcast.trim()}>
              Отправить
            </button>
          </div>
          <button
            type="button"
            className="btn btn-danger btn-block"
            onClick={async () => {
              const ok = await askConfirm({ title: 'Закрыть все комнаты?', text: 'Все участники вернутся в общую комнату.', ok: 'Закрыть комнаты', danger: true });
              if (ok) void api.rooms({ type: 'close' });
            }}
          >
            Закрыть все комнаты
          </button>
        </div>
      ) : (
        <div className="rooms-foot">
          <div className="section-title">Длительность</div>
          <div className="chips">
            {DURATIONS.map((m) => (
              <button
                key={m}
                type="button"
                className={`chip${rooms.durationMin === m ? ' is-on' : ''}`}
                onClick={() => void api.rooms({ type: 'options', durationMin: m })}
              >
                {m} мин
              </button>
            ))}
          </div>
          <label className="check">
            <input type="checkbox" checked={rooms.autoMove} onChange={(e) => void api.rooms({ type: 'options', autoMove: e.target.checked })} />
            <span>
              Перенести участников в комнаты сразу
              <small>Иначе каждый получит приглашение и нажмёт «Присоединиться»</small>
            </span>
          </label>
          <label className="check">
            <input type="checkbox" checked={rooms.allowSelfSelect} onChange={(e) => void api.rooms({ type: 'options', allowSelfSelect: e.target.checked })} />
            <span>
              Участники могут сами выбрать комнату
              <small>Можно переходить из комнаты в комнату</small>
            </span>
          </label>
          <button
            type="button"
            className="btn btn-primary btn-block"
            disabled={rooms.rooms.length === 0}
            onClick={async () => {
              const empty = rooms.rooms.every((r) => r.memberIds.length === 0);
              if (
                empty &&
                !rooms.allowSelfSelect &&
                !(await askConfirm({
                  title: 'В комнатах никого нет',
                  text: 'Добавьте участников в группы или разрешите выбирать комнату самим. Открыть всё равно?',
                  ok: 'Открыть',
                }))
              )
                return;
              await api.rooms({ type: 'open', durationMin: rooms.durationMin });
            }}
          >
            Открыть комнаты на {rooms.durationMin} мин
          </button>
        </div>
      )}
    </div>
  );
}

function HostRoomCard({
  room,
  participants,
  people,
  open,
  myRoomId,
}: {
  room: Room;
  participants: Record<string, Participant>;
  people: Participant[];
  open: boolean;
  myRoomId: string | null;
}) {
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(room.name);
  const [adding, setAdding] = useState(false);
  const area = board.use((s) => (room.areaId ? s.elements[room.areaId] : undefined));
  useEffect(() => setName(room.name), [room.name]);
  const members = room.memberIds.map((id) => participants[id]).filter(Boolean) as Participant[];
  const inside = Object.values(participants).filter((p) => p.online && p.roomId === room.id);
  const visitors = inside.filter((p) => !room.memberIds.includes(p.id));

  const saveName = () => {
    setRenaming(false);
    const n = name.trim();
    if (n && n !== room.name) void api.rooms({ type: 'rename', roomId: room.id, name: n });
    else setName(room.name);
  };

  return (
    <div className="room-card" style={{ ['--room' as string]: room.color }}>
      <div className="room-head">
        <span className="room-dot" />
        {renaming ? (
          <input
            className="room-name-input"
            value={name}
            autoFocus
            maxLength={60}
            onChange={(e) => setName(e.target.value)}
            onBlur={saveName}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') saveName();
              if (e.key === 'Escape') {
                setName(room.name);
                setRenaming(false);
              }
            }}
          />
        ) : (
          <button type="button" className="room-name" onClick={() => setRenaming(true)} title="Переименовать">
            {room.name}
          </button>
        )}
        <span className="room-count">
          {open ? `${inside.length} в комнате` : `${members.length} ${plural(members.length, 'человек', 'человека', 'человек')}`}
        </span>
        <div className="room-actions">
          {area ? (
            <button type="button" className="icon-btn sm" title="Показать область на доске" aria-label="Показать область" onClick={() => showRoomArea(room)}>
              <Eye size={15} />
            </button>
          ) : null}
          <button
            type="button"
            className="icon-btn sm"
            title={area ? 'Выбрать другую область на доске' : 'Привязать область на доске'}
            aria-label="Привязать область"
            onClick={() => {
              ui.set({ linkingRoomId: room.id });
              toast(`Кликните по области доски для «${room.name}». Esc — отмена`, 'info', 6000);
            }}
          >
            <Crosshair size={15} />
          </button>
          {open && (
            <button
              type="button"
              className="icon-btn sm"
              title={myRoomId === room.id ? 'Вы здесь' : 'Зайти в комнату'}
              aria-label="Зайти"
              disabled={myRoomId === room.id}
              onClick={() => void api.enterRoom(room.id)}
            >
              <LogIn size={15} />
            </button>
          )}
          {!open && (
            <button
              type="button"
              className="icon-btn sm danger"
              title="Удалить комнату"
              aria-label="Удалить комнату"
              onClick={() => void api.rooms({ type: 'delete', roomId: room.id })}
            >
              <Trash2 size={15} />
            </button>
          )}
        </div>
      </div>

      <div className="room-members">
        {members.map((p) => {
          const here = p.roomId === room.id;
          return (
            <span key={p.id} className={`member${p.online ? '' : ' is-offline'}`}>
              <Avatar p={p} size={22} />
              <span className="member-name">{p.name}</span>
              {open && <span className={`member-state${here ? ' is-in' : ''}`} title={here ? 'В комнате' : p.online ? 'Ещё не зашёл' : 'Не в сети'} />}
              <button type="button" className="member-x" aria-label={`Убрать ${p.name}`} onClick={() => void api.rooms({ type: 'unassign', userId: p.id })}>
                <X size={12} />
              </button>
            </span>
          );
        })}
        {visitors.map((p) => (
          <span key={p.id} className="member is-visitor" title="Заглянул в комнату">
            <Avatar p={p} size={22} />
            <span className="member-name">{p.name}</span>
          </span>
        ))}
        <div className="add-wrap">
          <button type="button" className="member-add" onClick={() => setAdding((v) => !v)}>
            <UserPlus size={14} /> Добавить
          </button>
          {adding && <AddPersonMenu room={room} people={people} onClose={() => setAdding(false)} />}
        </div>
      </div>
      {!area && <div className="room-hint">Область на доске не выбрана — участники останутся там, где смотрят.</div>}
    </div>
  );
}

function AddPersonMenu({ room, people, onClose }: { room: Room; people: Participant[]; onClose: () => void }) {
  const [q, setQ] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const rooms = board.use((s) => s.rooms.rooms);
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [onClose]);
  const roomOf = (id: string) => rooms.find((r) => r.memberIds.includes(id));
  const list = people
    .filter((p) => !p.isHost && !room.memberIds.includes(p.id))
    .filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => Number(!!roomOf(a.id)) - Number(!!roomOf(b.id)) || Number(b.online) - Number(a.online));
  return (
    <div className="menu add-menu" ref={ref}>
      <input autoFocus placeholder="Найти участника" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
      <div className="menu-list no-canvas-wheel">
        {list.length === 0 && <div className="empty small">Некого добавить</div>}
        {list.map((p) => {
          const other = roomOf(p.id);
          return (
            <button
              key={p.id}
              type="button"
              className="menu-item"
              onClick={() => {
                void api.rooms({ type: 'assign', roomId: room.id, userId: p.id });
                onClose();
              }}
            >
              <Avatar p={p} size={24} />
              <span className="grow">{p.name}</span>
              {other ? <span className="muted small">{other.name}</span> : !p.online && <span className="muted small">не в сети</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function FreePerson({ p, rooms }: { p: Participant; rooms: Room[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [open]);
  return (
    <div className="free-person" ref={ref}>
      <button type="button" className="member" onClick={() => setOpen((v) => !v)} title="Выбрать комнату">
        <Avatar p={p} size={22} />
        <span className="member-name">{p.name}</span>
      </button>
      {open && (
        <div className="menu">
          {rooms.length === 0 && <div className="empty small">Сначала создайте комнату</div>}
          {rooms.map((r) => (
            <button
              key={r.id}
              type="button"
              className="menu-item"
              onClick={() => {
                void api.rooms({ type: 'assign', roomId: r.id, userId: p.id });
                setOpen(false);
              }}
            >
              <span className="room-dot" style={{ ['--room' as string]: r.color }} />
              {r.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ───────────────────────── участник ─────────────────────────

function GuestRooms() {
  const { rooms, participants } = useRoomData();
  const meP = useMe();
  const open = rooms.status === 'open';
  const mine = rooms.rooms.find((r) => r.memberIds.includes(meP?.id || ''));
  const current = meP?.roomId ? rooms.rooms.find((r) => r.id === meP.roomId) : null;

  return (
    <div className="rooms">
      {!open ? (
        <div className="rooms-status">
          <DoorOpen size={18} />
          <div className="grow">
            <b>{mine ? `Ваша группа — ${mine.name}` : 'Комнаты ещё не открыты'}</b>
            <div className="muted small">Ведущий откроет комнаты, когда начнётся групповая работа</div>
          </div>
        </div>
      ) : current ? (
        <div className="rooms-status is-open" style={{ ['--room' as string]: current.color }}>
          <span className="room-dot" />
          <div className="grow">
            <b>Вы в комнате «{current.name}»</b>
            <div className="muted small">
              <Countdown endsAt={rooms.endsAt} prefix="Осталось " />
            </div>
          </div>
          <button type="button" className="btn btn-ghost btn-xs" onClick={() => void api.enterRoom(null)}>
            <LogOut size={14} /> Выйти
          </button>
        </div>
      ) : (
        <div className="rooms-status is-open">
          <DoorOpen size={18} />
          <div className="grow">
            <b>Комнаты открыты</b>
            <div className="muted small">
              {mine ? `Ведущий пригласил вас в «${mine.name}»` : rooms.allowSelfSelect ? 'Выберите комнату' : 'Ведущий ещё не определил вашу комнату'} ·{' '}
              <Countdown endsAt={rooms.endsAt} />
            </div>
          </div>
        </div>
      )}

      <div className="room-list">
        {rooms.rooms.map((r) => {
          const members = r.memberIds.map((id) => participants[id]).filter(Boolean) as Participant[];
          const inside = Object.values(participants).filter((p) => p.online && p.roomId === r.id);
          const isMine = mine?.id === r.id;
          const here = current?.id === r.id;
          const canEnter = open && !here && (isMine || rooms.allowSelfSelect);
          return (
            <div key={r.id} className={`room-card${isMine ? ' is-mine' : ''}`} style={{ ['--room' as string]: r.color }}>
              <div className="room-head">
                <span className="room-dot" />
                <span className="room-name static">{r.name}</span>
                {isMine && <span className="tag">ваша</span>}
                <span className="room-count">{open ? `${inside.length} в комнате` : `${members.length} чел.`}</span>
                {r.areaId && (
                  <button type="button" className="icon-btn sm" title="Показать на доске" aria-label="Показать на доске" onClick={() => showRoomArea(r)}>
                    <Eye size={15} />
                  </button>
                )}
              </div>
              <div className="room-members">
                {members.length === 0 && <span className="muted small">Пока никого</span>}
                {members.map((p) => (
                  <span key={p.id} className={`member${p.online ? '' : ' is-offline'}`}>
                    <Avatar p={p} size={22} />
                    <span className="member-name">{p.id === meP?.id ? 'Вы' : p.name}</span>
                    {open && <span className={`member-state${p.roomId === r.id ? ' is-in' : ''}`} />}
                  </span>
                ))}
              </div>
              {canEnter && (
                <button type="button" className={`btn btn-block ${isMine ? 'btn-primary' : 'btn-ghost'}`} onClick={() => void api.enterRoom(r.id)}>
                  <LogIn size={16} /> Присоединиться
                </button>
              )}
              {here && (
                <button type="button" className="btn btn-ghost btn-block" onClick={() => void api.enterRoom(null)}>
                  <LogOut size={16} /> Выйти в общую комнату
                </button>
              )}
            </div>
          );
        })}
        {rooms.rooms.length === 0 && <div className="empty">Ведущий ещё не создал комнаты</div>}
      </div>
    </div>
  );
}
