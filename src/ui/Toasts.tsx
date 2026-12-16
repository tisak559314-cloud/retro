// Всплывающие уведомления внизу по центру.
import { ui } from '../state/ui.ts';

export function Toasts() {
  const toasts = ui.use((s) => s.toasts);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`}>
          {t.text}
        </div>
      ))}
    </div>
  );
}
