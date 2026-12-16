// Чат: общий и чат комнаты.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Send } from 'lucide-react';
import { api, board, useMe } from '../state/board.ts';
import { ui } from '../state/ui.ts';
import { Avatar } from '../ui/Avatar.tsx';
import { fmtTime } from '../lib/time.ts';

export function ChatPanel() {
  const chat = board.use((s) => s.chat);
  const rooms = board.use((s) => s.rooms);
  const meP = useMe();
  const tab = ui.use((s) => s.chatTab);
  const unreadRoom = ui.use((s) => s.unreadRoom);
  const unread = ui.use((s) => s.unread);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  const myRoom = meP?.roomId ? rooms.rooms.find((r) => r.id === meP.roomId) : null;
  const isHost = !!meP?.isHost;
  const showRoomTab = !!myRoom || (isHost && chat.some((m) => m.roomId));
  const activeTab = showRoomTab ? tab : 'main';

  useEffect(() => {
    if (activeTab === 'main' && unread) ui.set({ unread: 0 });
    if (activeTab === 'room' && unreadRoom) ui.set({ unreadRoom: 0 });
  }, [activeTab, unread, unreadRoom]);

  const roomName = (id: string | null) => rooms.rooms.find((r) => r.id === id)?.name || 'Комната';
  const messages = useMemo(() => {
    if (activeTab === 'main') return chat.filter((m) => m.roomId === null);
    if (myRoom) return chat.filter((m) => m.roomId === myRoom.id);
    return chat.filter((m) => m.roomId !== null);
  }, [chat, activeTab, myRoom]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, activeTab]);

  const send = async () => {
    const t = text.trim();
    if (!t || sending) return;
    setSending(true);
    const roomId = activeTab === 'room' && myRoom ? myRoom.id : null;
    const r = await api.chat(t, roomId);
    setSending(false);
    if (r.ok) setText('');
  };

  const canWrite = activeTab === 'main' || !!myRoom;

  return (
    <div className="chat">
      {showRoomTab && (
        <div className="seg">
          <button type="button" className={activeTab === 'main' ? 'is-on' : ''} onClick={() => ui.set({ chatTab: 'main', unread: 0 })}>
            Общий{unread > 0 && activeTab !== 'main' ? <span className="seg-badge">{unread}</span> : null}
          </button>
          <button type="button" className={activeTab === 'room' ? 'is-on' : ''} onClick={() => ui.set({ chatTab: 'room', unreadRoom: 0 })}>
            {myRoom ? myRoom.name : 'Комнаты'}
            {unreadRoom > 0 && activeTab !== 'room' ? <span className="seg-badge">{unreadRoom}</span> : null}
          </button>
        </div>
      )}
      <div className="chat-list no-canvas-wheel" ref={listRef}>
        {messages.length === 0 && (
          <div className="empty">{activeTab === 'room' && myRoom ? 'Сообщения видят только участники комнаты' : 'Сообщений пока нет'}</div>
        )}
        {messages.map((m, i) => {
          const prev = messages[i - 1];
          const grouped = !!prev && prev.authorId === m.authorId && m.ts - prev.ts < 120_000 && !m.kind && !prev.kind && prev.roomId === m.roomId;
          const mine = m.authorId === meP?.id;
          if (m.kind === 'broadcast') {
            return (
              <div key={m.id} className="msg-broadcast">
                <b>📣 {m.authorName} — всем комнатам</b>
                <span>{m.text}</span>
              </div>
            );
          }
          return (
            <div key={m.id} className={`msg${grouped ? ' is-grouped' : ''}`}>
              {!grouped && <Avatar p={{ name: m.authorName, color: m.color }} size={28} />}
              <div className="msg-body">
                {!grouped && (
                  <div className="msg-meta">
                    <b>{mine ? 'Вы' : m.authorName}</b>
                    {activeTab === 'room' && !myRoom && <span className="msg-room">{roomName(m.roomId)}</span>}
                    <span>{fmtTime(m.ts)}</span>
                  </div>
                )}
                <div className="msg-text">{m.text}</div>
              </div>
            </div>
          );
        })}
      </div>
      {canWrite ? (
        <div className="chat-input">
          <textarea
            autoFocus
            value={text}
            rows={1}
            maxLength={2000}
            placeholder={activeTab === 'room' ? `Сообщение в «${myRoom?.name}»` : 'Сообщение всем'}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send();
              }
            }}
          />
          <button type="button" className="icon-btn send" onClick={() => void send()} disabled={!text.trim() || sending} aria-label="Отправить">
            <Send size={18} />
          </button>
        </div>
      ) : (
        <div className="chat-note">Здесь сообщения из всех комнат. Чтобы написать в комнату, зайдите в неё.</div>
      )}
    </div>
  );
}
