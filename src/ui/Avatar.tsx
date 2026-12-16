// Аватар участника: инициалы на цвете участника.
import type { Participant } from '../../shared/types.ts';
import { initials } from '../lib/identity.ts';

export function Avatar({ p, size = 32, speaking = false, ring = false }: { p: Pick<Participant, 'name' | 'color'> & { online?: boolean }; size?: number; speaking?: boolean; ring?: boolean }) {
  return (
    <span
      className={`avatar${speaking ? ' is-speaking' : ''}${ring ? ' has-ring' : ''}${p.online === false ? ' is-offline' : ''}`}
      style={{ width: size, height: size, background: p.color, fontSize: Math.round(size * 0.38) }}
      title={p.name}
    >
      {initials(p.name)}
    </span>
  );
}

export function AvatarStack({ people, max = 4, size = 32, onClick }: { people: Participant[]; max?: number; size?: number; onClick?: () => void }) {
  const shown = people.slice(0, max);
  const rest = people.length - shown.length;
  return (
    <button type="button" className="avatar-stack" onClick={onClick} title="Участники">
      {shown.map((p) => (
        <Avatar key={p.id} p={p} size={size} ring />
      ))}
      {rest > 0 && (
        <span className="avatar avatar-more has-ring" style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }}>
          +{rest}
        </span>
      )}
    </button>
  );
}
