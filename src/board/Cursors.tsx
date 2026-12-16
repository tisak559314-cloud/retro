// Курсоры других участников (только из той же комнаты).
import { board, cursors, useMe } from '../state/board.ts';
import { view } from '../state/view.ts';

export function Cursors() {
  const map = cursors.use((s) => s.map);
  const participants = board.use((s) => s.participants);
  const camera = view.use((s) => s.camera);
  const meP = useMe();
  const myRoom = meP?.roomId ?? null;
  return (
    <div className="cursors">
      {Object.entries(map).map(([uid, c]) => {
        const p = participants[uid];
        // Участник видит курсоры своей комнаты; ведущий — всех, чтобы следить за группами.
        if (!p || !p.online || uid === meP?.id || (!meP?.isHost && (p.roomId ?? null) !== myRoom)) return null;
        const x = c.x * camera.zoom + camera.x;
        const y = c.y * camera.zoom + camera.y;
        return (
          <div key={uid} className="cursor" style={{ transform: `translate(${x}px, ${y}px)` }}>
            <svg width="18" height="20" viewBox="0 0 18 20" aria-hidden>
              <path d="M1.5 1.5 L16 9.2 L9.4 10.6 L6.2 17.6 Z" fill={p.color} stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" />
            </svg>
            <span className="cursor-name" style={{ background: p.color }}>
              {p.name}
            </span>
          </div>
        );
      })}
    </div>
  );
}
