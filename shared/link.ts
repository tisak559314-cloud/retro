// Ссылки: поиск адресов в тексте и проверка, что адрес безопасно открывать.

const MAX_URL = 2000;
// С протоколом или www — любой адрес. Без протокола — только домен с путём (jira.site.uz/browse/1)
// или с частой зоной, чтобы не принять за ссылку «Node.js» или «report.pdf».
const URL_RE =
  /(?:https?:\/\/|www\.)[^\s<>"«»]+|(?<![\p{L}\p{N}@._/-])(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?:[a-z]{2,}(?::\d+)?\/[^\s<>"«»]*|(?:com|org|net|io|app|dev|ru|uz|kz|me|ai)(?![\p{L}\p{N}.@-]))/giu;

export interface TextPart {
  text: string;
  href?: string;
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
  if (!line.includes('.') && !line.includes('://')) return [{ text: line }];
  const out: TextPart[] = [];
  let last = 0;
  for (const m of line.matchAll(URL_RE)) {
    let url = m[0].replace(/[.,;:!?'*]+$/, '');
    // «(см. site.uz/x)» — закрывающая скобка не часть адреса, если её пары в адресе нет.
    while (url.endsWith(')') && url.split(')').length > url.split('(').length) url = url.slice(0, -1).replace(/[.,;:!?'*]+$/, '');
    const href = normalizeUrl(url);
    if (!href) continue;
    if (m.index > last) out.push({ text: line.slice(last, m.index) });
    out.push({ text: url, href });
    last = m.index + url.length;
  }
  if (last < line.length) out.push({ text: line.slice(last) });
  return out.length ? out : [{ text: line }];
}
