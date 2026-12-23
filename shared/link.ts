// Ссылки: поиск адресов в тексте и проверка, что адрес безопасно открывать.

const MAX_URL = 2000;
// С протоколом или www — любой адрес. Без протокола — только домен с путём (jira.site.uz/browse/1)
// или с частой зоной, чтобы не принять за ссылку «Node.js» или «report.pdf».
const URL_RE =
  /(?:https?:\/\/|www\.)[^\s<>"«»]+|(?<![\p{L}\p{N}@._/-])(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?:[a-z]{2,}(?::\d+)?\/[^\s<>"«»]*|(?:com|org|net|io|app|dev|ru|uz|kz|me|ai)(?![\p{L}\p{N}.@-]))/giu;

/** Ссылка со своим текстом: [Задача](https://site.uz/1). */
const NAMED_RE = /\[([^[\]\n]+)\]\((https?:\/\/[^\s()]+)\)/gi;

export interface TextPart {
  text: string;
  href?: string;
  /** Как эта часть записана в исходном тексте. */
  raw: string;
}

/** Приводит ввод к адресу http(s); всё остальное (javascript:, file:, мусор) — null. */
export function normalizeUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!s || s.length > MAX_URL || /\s/.test(s)) return null;
  const hasScheme = /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(s);
  try {
    const u = new URL(hasScheme ? s : `https://${s}`);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (!hasScheme && !u.hostname.includes('.')) return null;
    return u.href;
  } catch {
    return null;
  }
}

/** Делит строку на обычный текст и ссылки. */
export function splitLinks(line: string): TextPart[] {
  if (!line.includes('.') && !line.includes('://')) return [{ text: line, raw: line }];
  const out: TextPart[] = [];
  let last = 0;
  for (const m of line.matchAll(NAMED_RE)) {
    const href = normalizeUrl(m[2]);
    if (!href) continue;
    if (m.index > last) out.push(...splitUrls(line.slice(last, m.index)));
    out.push({ text: m[1], href, raw: m[0] });
    last = m.index + m[0].length;
  }
  if (last < line.length || !out.length) out.push(...splitUrls(line.slice(last)));
  return out;
}

/** Адреса, написанные в тексте как есть. */
function splitUrls(line: string): TextPart[] {
  const out: TextPart[] = [];
  let last = 0;
  for (const m of line.matchAll(URL_RE)) {
    let url = m[0].replace(/[.,;:!?'*]+$/, '');
    // «(см. site.uz/x)» — закрывающая скобка не часть адреса, если её пары в адресе нет.
    while (url.endsWith(')') && url.split(')').length > url.split('(').length) url = url.slice(0, -1).replace(/[.,;:!?'*]+$/, '');
    const href = normalizeUrl(url);
    if (!href) continue;
    if (m.index > last) {
      const t = line.slice(last, m.index);
      out.push({ text: t, raw: t });
    }
    out.push({ text: url, href, raw: url });
    last = m.index + url.length;
  }
  if (last < line.length || !out.length) out.push({ text: line.slice(last), raw: line.slice(last) });
  return out;
}

/** Делит строку на обычные и **жирные** куски; at — где кусок начинается в строке. */
export function splitBold(line: string): { text: string; bold: boolean; at: number }[] {
  const out: { text: string; bold: boolean; at: number }[] = [];
  let last = 0;
  for (const m of line.matchAll(/\*\*(.+?)\*\*/g)) {
    if (m.index > last) out.push({ text: line.slice(last, m.index), bold: false, at: last });
    out.push({ text: m[1], bold: true, at: m.index + 2 });
    last = m.index + m[0].length;
  }
  if (last < line.length) out.push({ text: line.slice(last), bold: false, at: last });
  return out;
}

export interface TextLink extends Required<TextPart> {
  start: number;
}

/** Все ссылки текста в том порядке, в котором они видны на доске. */
export function textLinks(text: string): TextLink[] {
  const out: TextLink[] = [];
  let from = 0;
  for (const line of text.split('\n')) {
    for (const b of splitBold(line)) {
      let at = from + b.at;
      for (const p of splitLinks(b.text)) {
        if (p.href) out.push({ text: p.text, href: p.href, raw: p.raw, start: at });
        at += p.raw.length;
      }
    }
    from += line.length + 1;
  }
  return out;
}

/** Запись ссылки в тексте. Без своего названия — просто адрес, если доска узнает его сама. */
export function linkMarkup(label: string, address: string): string {
  const url = address.trim();
  const name = label.replace(/\*\*|[[\]]/g, '').replace(/\s+/g, ' ').trim();
  if (!name) {
    const parts = splitLinks(url);
    if (parts.length === 1 && parts[0].href) return url;
  }
  // Скобки и звёздочки в адресе сломали бы запись.
  const href = (normalizeUrl(url) || '').replace(/[()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `[${name || url.replace(/[[\]]/g, '')}](${href})`;
}

/** Текст, каким его видно на доске: без звёздочек, вместо записи ссылок — их названия. */
export const plainText = (t: string) => t.replace(NAMED_RE, '$1').replace(/\*\*(.+?)\*\*/g, '$1');
