// Рисунки-смайлики «От руки». Здесь простые заготовки: фигура, цвет, лицо. Скрипт делает линии чуть
// неровными, как чернила, и кладёт готовое в src/board/artData.ts.   Запуск: node scripts/art.mjs
import { writeFileSync } from 'node:fs';

const INK = '#23214A';
const circ = (x, y, r) => `M${x - r} ${y}A${r} ${r} 0 1 1 ${x + r} ${y}A${r} ${r} 0 1 1 ${x - r} ${y}Z`;
const star = (x, y, r, n = 5, k = 0.45) => 'M' + Array.from({ length: n * 2 }, (_, i) => { const a = (i / n) * Math.PI, q = i % 2 ? r * k : r; return `${x + Math.sin(a) * q} ${y - Math.cos(a) * q}`; }).join('L') + 'Z';
const CLOUD = 'M28 70A17 17 0 0 1 26 36A23 23 0 0 1 69 29A21 21 0 0 1 74 70Z';
const DROP = 'M0 -9C5 -2 7 1 7 4.5A7 7 0 0 1 -7 4.5C-7 1 -5 -2 0 -9Z';
const RAY = 'M-3.5 -5A3.5 3.5 0 0 1 3.5 -5V3A3.5 3.5 0 0 1 -3.5 3Z';
/** Фигура: путь, цвет; t — сдвиг, масштаб, поворот; small — мелкая деталь, цвет почти по контуру. */
const p = (d, c, t = [0, 0], small = false) => ({ d, c, t, small });
const line = (d, c, w = 4) => ({ d, c, w, t: [0, 0], line: true });
const rays = (x, y, r, n, s = 1) => Array.from({ length: n }, (_, i) => p(RAY, '#FFB45C', [x + Math.sin((i / n) * 2 * Math.PI) * r, y - Math.cos((i / n) * 2 * Math.PI) * r, s, (i * 360) / n], true));

/** Лицо: глаза и рот. ink — цвет линий (на тёмном — белый). */
function face(x, y, mood, s = 1, ink = INK) {
  const at = [x, y, s];
  const l = (d, w = 3) => ({ d, c: ink, w: w * s, t: at, line: true, plain: true });
  const f = (d, c = ink) => ({ d, c, t: at, plain: true });
  const eyes = mood === 'grin' || mood === 'sleep'
    ? [-10, 10].map((e) => l(mood === 'grin' ? `M${e - 5} 0Q${e} -8 ${e + 5} 0` : `M${e - 5} -2Q${e} 3 ${e + 5} -2`))
    : mood === 'star' ? [-10.5, 10.5].map((e) => f(star(e, -2, 8), '#FFD84D')) : [-10, 10].map((e) => f(circ(e, -2, 2.9)));
  const mouth = {
    smile: [l('M-5.5 5Q0 12 5.5 5')], sleep: [l('M-5 7Q0 12 5 7')], flat: [l('M-5 8H5')], sad: [l('M-5 11Q0 5 5 11')], cry: [l('M-5 11Q0 5 5 11')],
    angry: [l('M-5 11Q0 5 5 11'), l('M-17 -11L-8 -7'), l('M17 -11L8 -7')],
  }[mood] ?? [f('M-8 4H8Q7 14 0 14Q-7 14 -8 4Z'), f('M-4 11.5Q0 8.5 4 11.5Q0 14.5 -4 11.5Z', '#FF8294')];
  return [...eyes, ...mouth, ...(mood === 'cry' ? [f('M-12 5C-9 9 -8 11 -8 13A4 4 0 0 1 -16 13C-16 11 -15 9 -12 5Z', '#6FB4FF')] : [])];
}
const ball = (c, mood) => [p(circ(50, 50, 40), c), ...face(50, 51, mood, 1.7)];
const skin = '#FFDCC2';

const ART = {
  sun: ['Солнце', [...rays(50, 50, 39, 10), p(circ(50, 50, 28), '#FFD15A'), ...face(50, 50, 'grin')]],
  partly: ['Ясно', [...rays(64, 36, 29, 9, 0.8), p(circ(64, 36, 21), '#FFD15A'), p(CLOUD, '#B9E2FF', [-3, 26, 0.85]), ...face(40, 70, 'smile')]],
  clouds: ['Тучи', [p(CLOUD, '#DDE3EF', [38, 6, 0.62]), p(CLOUD, '#BCC5D9', [-4, 16, 0.95]), ...face(44, 65, 'flat')]],
  rain: ['Дождь', [p(DROP, '#6AA0F5', [28, 78], true), p(DROP, '#6AA0F5', [50, 87], true), p(DROP, '#6AA0F5', [72, 78], true), p(CLOUD, '#82B5F9', [0, -10]), ...face(50, 43, 'sad')]],
  storm: ['Буря', [p('M8 -22L-12 4H0L-5 24L15 -5H3L10 -22Z', '#FFD453', [50, 78, 0.9], true), p(DROP, '#6AA0F5', [25, 80, 0.85], true), p(DROP, '#6AA0F5', [76, 80, 0.85], true), p(CLOUD, '#959AB8', [0, -10]), ...face(50, 43, 'angry')]],
  face5: ['Супер', ball('#6FD69B', 'star')],
  smile: ['Радость', ball('#6FD69B', 'grin')],
  face4: ['Хорошо', ball('#BCE58F', 'smile')],
  face3: ['Так себе', ball('#FFDA66', 'flat')],
  face2: ['Плохо', ball('#FFB985', 'sad')],
  face1: ['Ужасно', ball('#F68F96', 'cry')],
  rocket: ['Ракета', [p('M41 68C37 82 45 87 50 98C55 87 63 82 59 68Z', '#FFA456'), p('M34 46C22 52 17 62 18 80L36 71Z', '#F46B80'), p('M66 46C78 52 83 62 82 80L64 71Z', '#F46B80'), p('M50 4C68 18 72 44 66 73Q50 78 34 73C28 44 32 18 50 4Z', '#EDF1FC'), p('M50 4C57.5 9.8 62 17 65 26Q50 31 35 26C38 17 42.5 9.8 50 4Z', '#F46B80'), p(circ(50, 48, 14), '#7CC8FF', [0, 0], true), ...face(50, 48, 'smile', 0.72)]],
  page: ['Листок', [p('M29 8H60L80 28V84A9 9 0 0 1 71 93H29A9 9 0 0 1 20 84V17A9 9 0 0 1 29 8Z', '#E3EBFF'), p('M60 8V20A8 8 0 0 0 68 28H80Z', '#7CA6F5', [0, 0], true), line('M32 26H52', '#FFC53D', 5), line('M32 39H68', '#A9C0F5'), ...face(50, 62, 'smile', 1.1)]],
  target: ['Цель', [p(circ(46, 56, 40), '#E56BB4'), p(circ(46, 56, 29), '#FFFFFF'), p(circ(46, 56, 20), '#FF9CCB'), ...face(46, 57, 'smile', 0.85), line('M64 38L88 14', '#FFC53D', 4), p('M84 6L93 -2L94 8L104 9L95 18L84 17Z', '#FFD453', [0, 0], true)]],
  clock: ['Будильник', [line('M32 82L25 93', '#D9772B', 5), line('M68 82L75 93', '#D9772B', 5), p(circ(26, 24, 12), '#FFC44D', [0, 0], true), p(circ(74, 24, 12), '#FFC44D', [0, 0], true), p(circ(50, 54, 36), '#FF9A4D'), p(circ(50, 54, 26), '#FFF6E8'), line('M50 47V34', '#F0606E', 3.5), ...face(50, 58, 'smile', 0.95)]],
  chat: ['Разговор', [p('M46 8H84A12 12 0 0 1 96 20V40A12 12 0 0 1 84 52H46A12 12 0 0 1 34 40V20A12 12 0 0 1 46 8Z', '#FFD2A8'), p('M20 26H66A14 14 0 0 1 80 40V60A14 14 0 0 1 66 74H42L26 90V74H20A14 14 0 0 1 6 60V40A14 14 0 0 1 20 26Z', '#FF9A4D'), ...face(43, 48, 'smile', 1.2)]],
  talk: ['Мнение', [p('M24 14H76A16 16 0 0 1 92 30V56A16 16 0 0 1 76 72H48L30 90V72H24A16 16 0 0 1 8 56V30A16 16 0 0 1 24 14Z', '#FFCB45'), ...face(50, 41, 'grin', 1.35)]],
  people: ['Команда', [p('M46 90C46 68 56 60 72 60C88 60 98 68 98 90Z', '#4CC3B0'), p(circ(72, 40, 18), skin), p('M54 38C52 14 92 14 90 38C82 28 62 28 54 38Z', '#6B4A3A', [0, 0], true), ...face(72, 44, 'smile', 0.8), p('M2 90C2 68 12 60 28 60C44 60 54 68 54 90Z', '#FF9A4D'), p(circ(28, 40, 18), skin), p('M10 38C8 14 48 14 46 38C38 28 18 28 10 38Z', '#4A4570', [0, 0], true), ...face(28, 44, 'smile', 0.8)]],
  person: ['Человек', [p('M12 94C12 70 28 62 50 62C72 62 88 70 88 94Z', '#A896FF'), p(circ(50, 38, 25), skin), p('M25 36C22 2 78 2 75 36C64 22 36 22 25 36Z', '#4A4570', [0, 0], true), ...face(50, 43, 'smile', 1.1)]],
  books: ['Документы', [p('M14 68H86A5 5 0 0 1 91 73V87A5 5 0 0 1 86 92H14Z', '#7CB4FF'), p('M22 44H84V68H22A5 5 0 0 1 17 63V49A5 5 0 0 1 22 44Z', '#F47C86'), p('M24 20H76A5 5 0 0 1 81 25V44H24Z', '#7FD6A0'), line('M32 32H60', '#FFFFFF', 4), line('M26 80H50', '#FFFFFF', 4), ...face(52, 55, 'smile', 0.9)]],
  tube: ['Опыт', [p('M35 18H65V78A15 15 0 0 1 35 78Z', '#E9E4FF'), p('M35 48Q50 42 65 48V78A15 15 0 0 1 35 78Z', '#6FD69B', [0, 0], true), p('M30 6H70A6 6 0 0 1 70 18H30A6 6 0 0 1 30 6Z', '#A896FF', [0, 0], true), p(circ(45, 36, 3.5), '#6FD69B', [0, 0], true), p(circ(56, 28, 3), '#6FD69B', [0, 0], true), ...face(50, 68, 'grin', 0.8)]],
  cone: ['Блокер', [p('M40 10H60L80 80H20Z', '#FF9A4D'), p('M34.3 30H65.7L71.4 50H28.6Z', '#FFFFFF', [0, 0], true), p('M12 78H88A4 4 0 0 1 92 82V89A4 4 0 0 1 88 93H12A4 4 0 0 1 8 89V82A4 4 0 0 1 12 78Z', '#F47B3A', [0, 0], true), ...face(50, 62, 'sad', 0.95)]],
  bomb: ['Риск', [line('M68 28C72 14 82 20 88 12', '#C98A4B', 4), p('M58 22L76 32L69 45L51 35Z', '#8388AD', [0, 0], true), p(circ(44, 62, 34), '#767BA6'), p(star(91, 9, 11, 7, 0.5), '#FFD453', [0, 0], true), ...face(44, 63, 'angry', 1.2, '#FFFFFF')]],
  rainbow: ['Мечта', [p('M6 76A44 44 0 0 1 94 76H83A33 33 0 0 0 17 76Z', '#F68F96', [0, 0], true), p('M17 76A33 33 0 0 1 83 76H72A22 22 0 0 0 28 76Z', '#FFDA66', [0, 0], true), p('M28 76A22 22 0 0 1 72 76H61A11 11 0 0 0 39 76Z', '#82C8FF', [0, 0], true), p(CLOUD, '#EDF3FF', [-6, 54, 0.46], true), p(CLOUD, '#EDF3FF', [60, 54, 0.46], true)]],
  gift: ['Подарок', [p('M14 44H86V86A5 5 0 0 1 81 91H19A5 5 0 0 1 14 86Z', '#7CB4FF'), p('M43 44H57V91H43Z', '#FF8FAF', [0, 0], true), p('M50 28C34 2 12 10 24 24C32 30 42 28 50 28Z', '#FF8FAF', [0, 0], true), p('M50 28C66 2 88 10 76 24C68 30 58 28 50 28Z', '#FF8FAF', [0, 0], true), p('M11 28H89A3 3 0 0 1 92 31V43A3 3 0 0 1 89 46H11A3 3 0 0 1 8 43V31A3 3 0 0 1 11 28Z', '#5A9BF5'), ...face(50, 66, 'smile', 1.45)]],
  tree: ['Ёлка', [p('M43 92H57V106H43Z', '#B07A55', [0, 0], true), p('M50 46L100 88Q50 102 0 88Z', '#4FB878'), p('M50 28L88 62Q50 73 12 62Z', '#66C98B'), p('M50 10L74 38Q50 47 26 38Z', '#82D9A2'), p(star(50, 8, 13), '#FFD453', [0, 0], true), p(circ(30, 55, 4.5), '#FFD453', [0, 0], true), p(circ(68, 57, 4.5), '#F47C86', [0, 0], true), p(circ(18, 84, 5), '#F47C86', [0, 0], true), p(circ(82, 84, 5), '#7CB4FF', [0, 0], true), ...face(50, 79, 'grin', 1.05)]],
  snowman: ['Снеговик', [line('M26 70L4 56', '#B07A55', 4), line('M74 70L96 56', '#B07A55', 4), p(circ(50, 76, 27), '#EAF1FF'), p(circ(50, 39, 20), '#EAF1FF'), p('M33 51Q50 62 67 51L68 60Q50 70 32 60Z', '#F47C86', [0, 0], true), p('M57 62L67 60L70 78L60 79Z', '#F47C86', [0, 0], true), p('M35 0H65V21H35Z', '#6A6A96'), p('M27 20H73V27H27Z', '#6A6A96', [0, 0], true), ...face(50, 39, 'smile', 0.8), p('M49 40L66 44L49 47Z', '#FFA456', [0, 0], true), { ...p(circ(50, 80, 2.5), INK), plain: true }, { ...p(circ(50, 91, 2.5), INK), plain: true }]],
  santa: ['Дед Мороз', [p('M14 48C6 82 30 98 50 98C70 98 94 82 86 48Z', '#EAF1FF'), p(circ(50, 50, 26), skin), ...face(50, 52, 'none', 1.05).slice(0, 2), p('M20 34C24 4 66 -2 80 24L92 40L76 38Z', '#F46B7A'), p('M20 30H80A6.500 6.500 0 0 1 80 43H20A6.500 6.500 0 0 1 20 30Z', '#EAF1FF', [0, 0], true), p(circ(92, 44, 8), '#EAF1FF', [0, 0], true), p('M50 67C42 60 28 64 23 74C36 79 46 77 50 71C54 77 64 79 77 74C72 64 58 60 50 67Z', '#FFFFFF', [0, 0], true), p(circ(50, 61, 5), '#F68F96', [0, 0], true), { ...line('M44 82Q50 88 56 82', INK, 3), plain: true }]],
  moon: ['Луна', [p(circ(50, 50, 44), '#FFE9A8'), { ...p(circ(24, 32, 6), '#F3D27A'), plain: true }, { ...p(circ(74, 74, 8), '#F3D27A'), plain: true }, { ...p(circ(70, 22, 4), '#F3D27A'), plain: true }, ...face(50, 50, 'sleep', 1.5)]],
};

// ───────────── разбор пути в точки ─────────────
function sample(d) {
  const tok = d.match(/[a-zA-Z]|-?\d*\.?\d+/g);
  const pts = []; let i = 0, x = 0, y = 0, sx = 0, sy = 0, cmd = '', closed = false;
  const n = () => +tok[i++];
  const to = (f, len) => { const k = Math.max(2, Math.ceil(len / 0.6)); for (let s = 1; s <= k; s++) pts.push(f(s / k)); [x, y] = pts.at(-1); };
  const L = (a, b) => { const [x0, y0] = [x, y]; const len = Math.hypot(a - x0, b - y0); if (len > 0.01) to((t) => [x0 + (a - x0) * t, y0 + (b - y0) * t], len); };
  while (i < tok.length) {
    if (/[a-zA-Z]/.test(tok[i])) cmd = tok[i++];
    if (cmd === 'M') { x = sx = n(); y = sy = n(); pts.push([x, y]); cmd = 'L'; }
    else if (cmd === 'L') L(n(), n());
    else if (cmd === 'H') L(n(), y);
    else if (cmd === 'V') L(x, n());
    else if (cmd === 'Q') { const [a, b, c, e, x0, y0] = [n(), n(), n(), n(), x, y]; to((t) => [(1 - t) ** 2 * x0 + 2 * t * (1 - t) * a + t * t * c, (1 - t) ** 2 * y0 + 2 * t * (1 - t) * b + t * t * e], Math.hypot(a - x0, b - y0) + Math.hypot(c - a, e - b)); }
    else if (cmd === 'C') { const [a, b, c, e, f, g, x0, y0] = [n(), n(), n(), n(), n(), n(), x, y]; const m = (t, q0, q1, q2, q3) => (1 - t) ** 3 * q0 + 3 * t * (1 - t) ** 2 * q1 + 3 * t * t * (1 - t) * q2 + t ** 3 * q3; to((t) => [m(t, x0, a, c, f), m(t, y0, b, e, g)], Math.hypot(a - x0, b - y0) + Math.hypot(c - a, e - b) + Math.hypot(f - c, g - e)); }
    else if (cmd === 'A') {
      let r = n(); n(); n(); const big = n(), sw = n(), ex = n(), ey = n(), x0 = x, y0 = y; const q = Math.hypot(ex - x0, ey - y0); r = Math.max(r, q / 2);
      const h = Math.sqrt(Math.max(0, r * r - (q * q) / 4)) * (big !== sw ? 1 : -1); const cx = (x0 + ex) / 2 - (h * (ey - y0)) / q, cy = (y0 + ey) / 2 + (h * (ex - x0)) / q;
      const a0 = Math.atan2(y0 - cy, x0 - cx); let da = Math.atan2(ey - cy, ex - cx) - a0; if (sw && da < 1e-6) da += 2 * Math.PI; if (!sw && da > -1e-6) da -= 2 * Math.PI;
      to((t) => [cx + r * Math.cos(a0 + da * t), cy + r * Math.sin(a0 + da * t)], Math.abs(da) * r);
    } else if (/z/i.test(cmd)) { L(sx, sy); closed = true; cmd = ''; } else throw new Error('путь: ' + cmd + ' в ' + d);
  }
  return { pts, closed };
}

// Дрожание руки: плавное поле сдвигов, общее для рисунка, чтобы соседние линии не расходились.
const wobble = (x, y, s) => [
  1.15 * Math.sin(x * 0.11 + y * 0.08 + s) + 0.3 * Math.sin(x * 0.27 - y * 0.23 + s * 2.3),
  1.15 * Math.sin(y * 0.12 - x * 0.07 + s * 1.7) + 0.3 * Math.sin(y * 0.28 + x * 0.21 + s * 3.1),
];
const r1 = (v) => String(Math.round(v * 10) / 10);

/** Точки → плавный путь; острые углы остаются углами. */
function smooth({ pts, closed }, least) {
  if (closed) pts = pts.slice(0, -1);
  const N = pts.length; const at = (i) => (closed ? pts[(i + N * 4) % N] : pts[Math.max(0, Math.min(N - 1, i))]);
  const turn = (i) => { const [a, b, c] = [at(i - 2), at(i), at(i + 2)]; const v = Math.abs(Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0])); return Math.min(v, 2 * Math.PI - v); };
  let corners = []; for (let i = closed ? 0 : 2; i < (closed ? N : N - 2); i++) if (turn(i) > 0.75 && turn(i) >= turn(i - 1) && turn(i) > turn(i + 1)) corners.push(i);
  corners = corners.filter((c, k) => k === 0 || c - corners[k - 1] > 3);
  const loop = closed && !corners.length; const ends = closed ? (loop ? [0, N] : [...corners, corners[0] + N]) : [0, ...corners, N - 1];
  let d = `M${at(ends[0]).map(r1).join(' ')}`;
  for (let e = 0; e < ends.length - 1; e++) {
    const [a, b] = [ends[e], ends[e + 1]]; const k = Math.max(loop ? 8 : least, Math.round((b - a) / 17)); const q = Array.from({ length: k + 1 }, (_, j) => at(Math.round(a + ((b - a) * j) / k)));
    const g = (j) => (loop ? q[(j + k) % k] : q[Math.max(0, Math.min(k, j))]);
    for (let j = 0; j < k; j++) { const [p0, p1, p2, p3] = [g(j - 1), q[j], q[j + 1], g(j + 2)]; d += 'C' + [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6, p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6, p2[0], p2[1]].map(r1).join(' '); }
  }
  return d + (closed ? 'Z' : '');
}

const out = {}; let seed = 1;
for (const [kind, [name, parts]] of Object.entries(ART)) {
  seed += 1.37; let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  const done = parts.map((q) => {
    const [tx, ty, s = 1, rot = 0] = q.t; const a = (rot * Math.PI) / 180; const raw = sample(q.d), half = q.line ? q.w / 2 + (q.plain ? 0 : 1.5) : 0;
    raw.pts = raw.pts.map(([x, y]) => { const X = tx + s * (x * Math.cos(a) - y * Math.sin(a)), Y = ty + s * (x * Math.sin(a) + y * Math.cos(a)); const [dx, dy] = wobble(X, Y, seed), k = q.plain ? 0.45 : 1; const P = [X + dx * k, Y + dy * k]; x0 = Math.min(x0, P[0] - half); y0 = Math.min(y0, P[1] - half); x1 = Math.max(x1, P[0] + half); y1 = Math.max(y1, P[1] + half); return P; });
    return { d: smooth(raw, q.plain ? 4 : 1), c: q.c, ...(q.line ? { w: q.w } : {}), ...(q.plain ? { plain: true } : {}), ...(q.small ? { small: true } : {}) };
  });
  const m = 2.6; out[kind] = { name, box: [x0 - m, y0 - m, x1 - x0 + 2 * m, y1 - y0 + 2 * m].map((v) => Math.round(v * 10) / 10), parts: done };
}
writeFileSync(new URL('../src/board/artData.ts', import.meta.url), `// Создано скриптом scripts/art.mjs — правьте заготовки там.\nexport interface ArtPart {\n  d: string;\n  c: string;\n  /** Толщина — если это линия, а не фигура. */\n  w?: number;\n  /** Без чернильного контура: глаза, рот, пятна. */\n  plain?: boolean;\n  /** Мелкая деталь: цвет почти не сдвинут от контура. */\n  small?: boolean;\n}\nexport interface ArtDrawing {\n  name: string;\n  box: [number, number, number, number];\n  parts: ArtPart[];\n}\n\nexport const ART_DATA: Record<string, ArtDrawing> = {\n${Object.entries(out).map(([k, v]) => `  ${k}: ${JSON.stringify(v)},`).join('\n')}\n};\n`);
writeFileSync(new URL('../shared/art.ts', import.meta.url), `// Рисунки, которые можно поставить на доску. Создано скриптом scripts/art.mjs.\nexport const ART_KINDS = [\n${Object.keys(out).map((k) => `  '${k}',`).join('\n')}\n] as const;\n\nexport type ArtKind = (typeof ART_KINDS)[number];\n`);
console.log(Object.keys(out).length, 'рисунков');
