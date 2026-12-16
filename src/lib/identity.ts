// Кто я: id вкладки, имя, цвет, ключи фасилитатора, история досок.
import { USER_COLORS } from '../../shared/palette.ts';

const ALPHABET = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function randomId(len = 12): string {
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < len; i++) out += ALPHABET[bytes[i] % ALPHABET.length];
  return out;
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* приватный режим — не страшно */
  }
}

/**
 * id участника хранится в браузере (localStorage): закрыл вкладку и открыл ссылку снова —
 * тот же человек, с той же группой и голосами. Две вкладки одного браузера — один человек.
 */
export function getUserId(boardId: string): string {
  const key = `retro:uid:${boardId}`;
  let id: string | null = null;
  try {
    id = sessionStorage.getItem(key);
  } catch {
    /* нет sessionStorage */
  }
  id = id || read(key) || randomId(14);
  try {
    sessionStorage.setItem(key, id);
  } catch {
    /* не страшно */
  }
  write(key, id);
  return id;
}

/** Секрет участника, выданный сервером: подтверждает, что id — ваш. */
export function getUserKey(boardId: string): string | null {
  return read(`retro:ukey:${boardId}`);
}
export function saveUserKey(boardId: string, key: string) {
  write(`retro:ukey:${boardId}`, key);
}

/** id оказался чужим (секрет не подошёл) — заводим новый. */
export function resetUserId(boardId: string): string {
  const key = `retro:uid:${boardId}`;
  const id = randomId(14);
  try {
    sessionStorage.setItem(key, id);
    localStorage.setItem(key, id);
    localStorage.removeItem(`retro:ukey:${boardId}`);
  } catch {
    /* не страшно */
  }
  return id;
}

export function getSavedName(): string {
  return read('retro:name') || '';
}
export function saveName(name: string) {
  write('retro:name', name);
}

export function getSavedColor(): string {
  const c = read('retro:color');
  if (c && USER_COLORS.includes(c)) return c;
  const pick = USER_COLORS[Math.floor(Math.random() * USER_COLORS.length)];
  write('retro:color', pick);
  return pick;
}
export function saveColor(c: string) {
  write('retro:color', c);
}

export function getHostKey(boardId: string): string | null {
  return read(`retro:host:${boardId}`);
}
export function saveHostKey(boardId: string, key: string) {
  write(`retro:host:${boardId}`, key);
}

export interface RecentBoard {
  id: string;
  title: string;
  visitedAt: number;
}

export function getRecent(): RecentBoard[] {
  try {
    const raw = JSON.parse(read('retro:recent') || '[]');
    return Array.isArray(raw) ? raw.filter((r) => r && typeof r.id === 'string') : [];
  } catch {
    return [];
  }
}

export function rememberBoard(id: string, title: string) {
  const list = getRecent().filter((r) => r.id !== id);
  list.unshift({ id, title, visitedAt: Date.now() });
  write('retro:recent', JSON.stringify(list.slice(0, 50)));
}

export function forgetBoard(id: string) {
  write('retro:recent', JSON.stringify(getRecent().filter((r) => r.id !== id)));
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}
