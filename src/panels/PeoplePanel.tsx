// Участники: кто на доске, где сейчас, кто говорит. Ведущий раздаёт права и переводит по комнатам.
import { useEffect, useRef, useState } from 'react';
import { Crown, Mic, MicOff, MoreHorizontal, Pencil } from 'lucide-react';
import type { Participant } from '../../shared/types.ts';
import { USER_COLORS } from '../../shared/palette.ts';
import { api, board, useMe } from '../state/board.ts';
import { call } from '../rtc/call.ts';
import { Avatar } from '../ui/Avatar.tsx';
import { saveColor, saveName } from '../lib/identity.ts';

export function PeoplePanel() {
  const participants = board.use((s) => s.participants);
  const rooms = board.use((s) => s.rooms);
  const speaking = call.use((s) => s.speaking);
  const meP = useMe();
  const list = Object.values(participants).sort(
    (a, b) => Number(b.id === meP?.id) - Number(a.id === meP?.id) || Number(b.online) - Number(a.online) || Number(b.isHost) - Number(a.isHost) || a.name.localeCompare(b.name, 'ru'),
  );
  const online = list.filter((p) => p.online);
  const offline = list.filter((p) => !p.online);
  const roomName = (id: string | null) => (id ? rooms.rooms.find((r) => r.id === id)?.name : null);

  return (
    <div className="people">
      {meP && <MyProfile />}
      <div className="section-title">На доске · {online.length}</div>
      {online.map((p) => (
        <PersonRow key={p.id} p={p} isMe={p.id === meP?.id} speaking={!!speaking[p.id]} roomName={roomName(p.roomId)} />
      ))}
      {offline.length > 0 && (
        <>
          <div className="section-title">Не в сети · {offline.length}</div>
          {offline.map((p) => (
            <PersonRow key={p.id} p={p} isMe={false} speaking={false} roomName={null} />
          ))}
        </>
      )}
    </div>
  );
}

function MyProfile() {
  const meP = useMe()!;
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(meP.name);
  useEffect(() => setName(meP.name), [meP.name]);
  const save = (color = meP.color) => {
    const n = name.trim() || meP.name;
    // Запоминаем только имя, которое человек написал сам, а не выданное доской (Visitor…).
    if (name.trim() && name.trim() !== meP.name) saveName(n);
    saveColor(color);
    void api.profile(n, color);
    setEditing(false);
  };
  if (!editing) {
    return (
      <button type="button" className="profile-edit" onClick={() => setEditing(true)}>
        <Pencil size={14} /> Изменить имя или цвет
      </button>
    );
  }
  return (
    <div className="profile-box">
      <input
        value={name}
        autoFocus
        maxLength={40}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') save();
          if (e.key === 'Escape') setEditing(false);
        }}
      />
      <div className="colors">
        {USER_COLORS.map((c) => (
          <button key={c} type="button" className={`color-dot${meP.color === c ? ' is-on' : ''}`} style={{ background: c }} aria-label={c} onClick={() => save(c)} />
        ))}
      </div>
      <button type="button" className="btn btn-primary btn-sm" onClick={() => save()}>
        Сохранить
      </button>
    </div>
  );
}

function PersonRow({ p, isMe, speaking, roomName }: { p: Participant; isMe: boolean; speaking: boolean; roomName: string | null | undefined }) {
  const meP = useMe();
  const rooms = board.use((s) => s.rooms);
  const [menu, setMenu] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setMenu(false);
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [menu]);

  return (
    <div className={`person${p.online ? '' : ' is-offline'}`} ref={ref}>
      <Avatar p={p} size={32} speaking={speaking} />
      <div className="person-main">
        <div className="person-name">
          {p.name}
          {isMe && <span className="muted"> (вы)</span>}
          {p.isHost && (
            <span className="tag host" title="Ведущий">
              <Crown size={11} /> ведущий
            </span>
          )}
        </div>
        {p.online && <div className="person-sub">{roomName ? `в комнате «${roomName}»` : 'в общей комнате'}</div>}
      </div>
      {p.inCall && <span className={`mic${p.micOn ? '' : ' is-off'}`}>{p.micOn ? <Mic size={15} /> : <MicOff size={15} />}</span>}
      {meP?.isHost && !isMe && (
        <button type="button" className="icon-btn sm" aria-label="Действия" onClick={() => setMenu((v) => !v)}>
          <MoreHorizontal size={16} />
        </button>
      )}
      {menu && (
        <div className="menu person-menu">
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              void api.setHost(p.id, !p.isHost);
              setMenu(false);
            }}
          >
            <Crown size={15} /> {p.isHost ? 'Снять права ведущего' : 'Сделать ведущим'}
          </button>
          {rooms.status === 'open' && p.online && (
            <>
              <div className="menu-label">Перевести в комнату</div>
              <button
                type="button"
                className="menu-item"
                disabled={!p.roomId}
                onClick={() => {
                  void api.rooms({ type: 'moveUser', userId: p.id, roomId: null });
                  setMenu(false);
                }}
              >
                Общая комната
              </button>
              {rooms.rooms.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  className="menu-item"
                  disabled={p.roomId === r.id}
                  onClick={() => {
                    void api.rooms({ type: 'moveUser', userId: p.id, roomId: r.id });
                    setMenu(false);
                  }}
                >
                  <span className="room-dot" style={{ ['--room' as string]: r.color }} /> {r.name}
                </button>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}
