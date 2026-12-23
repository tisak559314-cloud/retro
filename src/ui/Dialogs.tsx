// Свои окна подтверждения и ввода вместо системных confirm()/prompt():
// выглядят как остальная доска и не блокируют страницу.
import { useEffect, useRef, useState } from 'react';
import { createStore } from '../state/createStore.ts';
import { Modal } from './Modal.tsx';

interface ConfirmReq {
  kind: 'confirm';
  title: string;
  text?: string;
  ok: string;
  danger?: boolean;
  alertOnly?: boolean;
  resolve: (v: boolean) => void;
}
interface TextReq {
  kind: 'text';
  title: string;
  value: string;
  ok: string;
  placeholder?: string;
  readOnly?: boolean;
  /** Можно сохранить пустое поле. */
  allowEmpty?: boolean;
  resolve: (v: string | null) => void;
}
type Req = ConfirmReq | TextReq;

let seq = 0;
const dialogs = createStore({ current: null as (Req & { id: number }) | null });

/** Новое окно заменяет открытое: старое считается отменённым. */
function open(req: Req) {
  const prev = dialogs.get().current;
  dialogs.set({ current: { ...req, id: ++seq } as Req & { id: number } });
  if (prev) (prev.resolve as (v: null | false) => void)(prev.kind === 'confirm' ? false : null);
}

function close() {
  dialogs.set({ current: null });
}

export function askConfirm(o: { title: string; text?: string; ok?: string; danger?: boolean }): Promise<boolean> {
  return new Promise((resolve) => open({ kind: 'confirm', ok: 'Да', ...o, resolve }));
}

export function showMessage(title: string, text?: string) {
  open({ kind: 'confirm', title, text, ok: 'Понятно', alertOnly: true, resolve: () => {} });
}

export function askText(o: { title: string; value?: string; ok?: string; placeholder?: string; allowEmpty?: boolean }): Promise<string | null> {
  return new Promise((resolve) => open({ kind: 'text', value: '', ok: 'Сохранить', ...o, resolve }));
}

/** Показать текст для ручного копирования (если буфер обмена недоступен). */
export function showCopyText(title: string, value: string) {
  open({ kind: 'text', title, value, ok: 'Готово', readOnly: true, resolve: () => {} });
}

export function Dialogs() {
  const req = dialogs.use((s) => s.current);
  if (!req) return null;
  return req.kind === 'confirm' ? <ConfirmDialog key={req.id} req={req} /> : <TextDialog key={req.id} req={req} />;
}

function ConfirmDialog({ req }: { req: ConfirmReq }) {
  const done = (v: boolean) => {
    close();
    req.resolve(v);
  };
  const okRef = useRef<HTMLButtonElement>(null);
  useEffect(() => okRef.current?.focus(), []);
  return (
    <Modal title={req.title} onClose={() => done(false)} width={400}>
      {req.text && <p className="muted dialog-text">{req.text}</p>}
      <div className="dialog-actions">
        {!req.alertOnly && (
          <button type="button" className="btn btn-ghost" onClick={() => done(false)}>
            Отмена
          </button>
        )}
        <button ref={okRef} type="button" className={`btn ${req.danger ? 'btn-danger-solid' : 'btn-primary'}`} onClick={() => done(true)}>
          {req.ok}
        </button>
      </div>
    </Modal>
  );
}

function TextDialog({ req }: { req: TextReq }) {
  const [value, setValue] = useState(req.value);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);
  const done = (v: string | null) => {
    close();
    req.resolve(v);
  };
  return (
    <Modal title={req.title} onClose={() => done(null)} width={420}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          done(req.readOnly ? null : value);
        }}
      >
        <input
          ref={inputRef}
          className="dialog-input"
          value={value}
          readOnly={req.readOnly}
          placeholder={req.placeholder}
          maxLength={2000}
          onChange={(e) => setValue(e.target.value)}
        />
        <div className="dialog-actions">
          {!req.readOnly && (
            <button type="button" className="btn btn-ghost" onClick={() => done(null)}>
              Отмена
            </button>
          )}
          <button type="submit" className="btn btn-primary" disabled={!req.readOnly && !req.allowEmpty && !value.trim()}>
            {req.ok}
          </button>
        </div>
      </form>
    </Modal>
  );
}
