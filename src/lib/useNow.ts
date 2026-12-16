import { useEffect, useState } from 'react';
import { serverNow } from '../state/board.ts';

/** Серверное «сейчас», обновляется раз в interval мс, пока active. */
export function useServerNow(active: boolean, interval = 250): number {
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    if (!active) return;
    setNow(serverNow());
    const t = setInterval(() => setNow(serverNow()), interval);
    return () => clearInterval(t);
  }, [active, interval]);
  return now;
}
