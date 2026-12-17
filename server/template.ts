// Шаблон ретроспективы из 8 шагов.
import type { BoardElement, Room } from '../shared/types.ts';
import { ROOM_COLORS, roomLetter } from '../shared/palette.ts';
import { newId } from './util.ts';

export const FRAME_W = 1600;
export const FRAME_H = 940;
export const FRAME_GAP = 240;

const INK = '#050038';
const MUTED = '#6B6F80';
const LINE = '#E4E6EE';
const DARK = '#1A1A2E';

interface Step {
  title: string;
  short: string;
  emoji: string;
  color: string;
  tint: string;
  minutes: number;
}

const STEPS: Step[] = [
  { title: 'WELCOME', short: 'Welcome', emoji: '👋', color: '#4262FF', tint: '#E9EEFF', minutes: 5 },
  { title: 'TEAM PULSE', short: 'Team Pulse', emoji: '💗', color: '#F76B15', tint: '#FFF1E6', minutes: 7 },
  { title: 'HEALTH CHECK', short: 'Health Check', emoji: '🩺', color: '#2E9E5B', tint: '#E6F6EC', minutes: 10 },
  { title: 'SAILBOAT', short: 'Sailboat', emoji: '⛵', color: '#0090FF', tint: '#E6F4FF', minutes: 13 },
  { title: 'GROUP WORK', short: 'Group Work', emoji: '👥', color: '#7B61FF', tint: '#F1EBFF', minutes: 13 },
  { title: 'PRIORITIES', short: 'Priorities', emoji: '🗳️', color: '#E5484D', tint: '#FDE8EC', minutes: 19 },
  { title: 'ACTION PLAN', short: 'Action Plan', emoji: '🎯', color: '#D6409F', tint: '#FCE5F3', minutes: 16 },
  { title: 'FEEDBACK', short: 'Feedback', emoji: '💬', color: '#D97706', tint: '#FFF8D6', minutes: 7 },
];

class Builder {
  els: BoardElement[] = [];
  z = 0;
  add(e: Omit<BoardElement, 'id' | 'z'>): BoardElement {
    const el: BoardElement = { ...e, id: newId(), z: ++this.z, updatedAt: Date.now() };
    this.els.push(el);
    return el;
  }
  /** Фон, подпись, плашка — всё закреплено, чтобы не сдвинуть случайно. */
  shape(x: number, y: number, w: number, h: number, o: Partial<BoardElement> = {}): BoardElement {
    return this.add({ type: 'shape', x, y, w, h, color: '#FFFFFF', radius: 16, locked: true, ...o });
  }
  text(x: number, y: number, w: number, h: number, text: string, o: Partial<BoardElement> = {}): BoardElement {
    return this.add({
      type: 'text', x, y, w, h, text, fontSize: 16, textColor: INK, align: 'left', vAlign: 'top', locked: true, ...o,
    });
  }
  sticky(x: number, y: number, w: number, h: number, o: Partial<BoardElement> = {}): BoardElement {
    return this.add({ type: 'sticky', x, y, w, h, color: '#FFF9B1', text: '', ...o });
  }
  dispenser(x: number, y: number, w: number, h: number, color: string): BoardElement {
    return this.add({ type: 'dispenser', x, y, w, h, color, locked: true, text: 'Тяни кружок' });
  }
}

function frameOrigin(i: number): number {
  return i * (FRAME_W + FRAME_GAP);
}

// Смешивает цвет с белым: доля 0 — исходный цвет, 1 — белый.
function lighten(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (shift: number) => {
    const v = (n >> shift) & 255;
    return Math.round(v + (255 - v) * amount).toString(16).padStart(2, '0');
  };
  return `#${ch(16)}${ch(8)}${ch(0)}`.toUpperCase();
}

// Пройденные шаги — светлым тоном цвета шага, текущий — полным цветом, впереди — серым.
function progress(b: Builder, ox: number, step: number, color: string) {
  const n = STEPS.length;
  const gap = 12;
  const segW = (1480 - gap * (n - 1)) / n;
  const done = lighten(color, 0.55);
  for (let k = 0; k < n; k++) {
    const c = k < step ? done : k === step ? color : '#E4E6EE';
    b.shape(ox + 60 + k * (segW + gap), 36, segW, 8, { radius: 4, color: c });
  }
}

function header(b: Builder, ox: number, i: number, subtitle: string, steps: [string, string, string]) {
  const s = STEPS[i];
  progress(b, ox, i, s.color);
  b.shape(ox + 60, 82, 76, 76, { radius: 38, color: s.tint, text: s.emoji, fontSize: 36, align: 'center', vAlign: 'middle' });
  b.text(ox + 156, 82, 400, 20, `ШАГ ${i + 1} ИЗ ${STEPS.length}`, { fontSize: 14, fontWeight: 800, textColor: s.color });
  b.text(ox + 156, 102, 1000, 56, s.title, { fontSize: 46, fontWeight: 800 });
  b.text(ox + 156, 160, 1000, 28, subtitle, { fontSize: 19, textColor: MUTED });
  b.shape(ox + 1380, 96, 160, 54, {
    radius: 14, color: DARK, text: `⏱ ${s.minutes} мин`, textColor: '#FFFFFF', fontSize: 19, fontWeight: 700,
    align: 'center', vAlign: 'middle', timerMin: s.minutes,
  });
  b.shape(ox + 60, 210, 1480, 72, { radius: 18, color: s.tint });
  steps.forEach((t, k) => {
    const x = ox + 84 + k * 490;
    b.shape(x, 230, 32, 32, { radius: 16, color: s.color, text: String(k + 1), textColor: '#FFFFFF', fontSize: 15, fontWeight: 800, align: 'center', vAlign: 'middle' });
    b.text(x + 46, 226, 420, 44, t, { fontSize: 16, vAlign: 'middle' });
  });
}

function frame(b: Builder, i: number): BoardElement {
  const s = STEPS[i];
  return b.add({
    type: 'frame', x: frameOrigin(i), y: 0, w: FRAME_W, h: FRAME_H, color: '#FFFFFF', locked: true,
    title: `${String(i + 1).padStart(2, '0')} · ${s.title} · ${s.minutes} мин`,
  });
}

function welcome(b: Builder, title: string) {
  const ox = frameOrigin(0);
  progress(b, ox, 0, STEPS[0].color);
  b.text(ox + 60, 74, 1480, 22, title.toUpperCase(), { fontSize: 15, fontWeight: 800, textColor: STEPS[0].color, align: 'center' });
  b.text(ox + 60, 100, 1480, 78, 'TEAM RETROSPECTIVE', { fontSize: 64, fontWeight: 800, align: 'center' });
  b.text(ox + 60, 180, 1480, 30, 'Что работает хорошо? Что мешает? Что мы можем изменить?', { fontSize: 22, textColor: MUTED, align: 'center' });
  b.shape(ox + 590, 224, 420, 48, {
    radius: 24, color: DARK, text: '⏱ 90 минут · 8 шагов · работаем вместе', textColor: '#FFFFFF', fontSize: 17, fontWeight: 600,
    align: 'center', vAlign: 'middle',
  });

  b.text(ox + 60, 304, 600, 28, 'Наши правила', { fontSize: 21, fontWeight: 800 });
  // Значок в сером кружке слева, текст правила справа.
  const rules: [string, string][] = [
    ['⚙️', 'Обсуждаем процессы, а не личности'],
    ['🤝', 'Уважаем разные точки зрения'],
    ['🗣️', 'Даём возможность высказаться каждому'],
    ['🎯', 'Ищем конкретные действия, а не виноватых'],
  ];
  const rw = (1480 - 3 * 20) / 4;
  rules.forEach(([icon, t], k) => {
    const x = ox + 60 + k * (rw + 20);
    b.shape(x, 342, rw, 96, { borderColor: LINE, borderWidth: 2 });
    b.shape(x + 20, 362, 56, 56, { radius: 28, color: '#F1F2F6', text: icon, fontSize: 24, align: 'center', vAlign: 'middle', padding: 0 });
    b.text(x + 92, 342, rw - 108, 96, t, { fontSize: 17, fontWeight: 700, vAlign: 'middle' });
  });

  b.text(ox + 60, 466, 600, 28, 'Программа', { fontSize: 21, fontWeight: 800 });
  const pw = (1480 - 7 * 14) / 8;
  STEPS.forEach((s, k) => {
    b.shape(ox + 60 + k * (pw + 14), 504, pw, 116, {
      color: s.tint, radius: 16, align: 'center', vAlign: 'middle', fontSize: 15,
      text: `${String(k + 1).padStart(2, '0')}\n**${s.title}**\n${s.minutes} мин`,
    });
  });

  b.text(ox + 60, 648, 600, 28, 'Как работать на доске', { fontSize: 21, fontWeight: 800 });
  const tips = [
    '🖐  **Двигаться**\nтяни пустое место или два пальца',
    '🔍  **Масштаб**\nCtrl/⌘ + колесо мыши',
    '✍️  **Писать**\nклавиша N или двойной клик',
    '🗳️  **Голосовать**\nкнопка 👍 на стикере',
    '↩️  **Отменить**\nCtrl/⌘ + Z',
  ];
  const tw = (1480 - 4 * 20) / 5;
  tips.forEach((t, k) => {
    b.shape(ox + 60 + k * (tw + 20), 686, tw, 96, {
      text: t, fontSize: 16, align: 'center', vAlign: 'middle', borderColor: LINE, borderWidth: 2,
    });
  });

  b.shape(ox + 60, 820, 1480, 64, {
    color: '#F1EBFF', radius: 18, align: 'center', vAlign: 'middle', fontSize: 17,
    text: '🔒  Индивидуальные комментарии **не передаются лидам** с указанием авторов. Обсуждаем ситуации и процессы, а не людей.',
  });
}

function teamPulse(b: Builder) {
  const ox = frameOrigin(1);
  header(b, ox, 1, 'Как прошёл твой последний рабочий месяц?', [
    'Возьми **один кружок** из лотка',
    'Перетащи его **под своё эмодзи**',
    'Объяснять выбор **не обязательно**',
  ]);
  b.shape(ox + 60, 306, 1480, 68, { borderColor: LINE, borderWidth: 2, radius: 16, text: 'Кружки 👉', fontSize: 17, fontWeight: 700, align: 'left', vAlign: 'middle', padding: 24 });
  // Ряд кружков во всю ширину лотка: каждый тянет свой, ряд не пустеет.
  b.add({ type: 'dispenser', x: ox + 880, y: 316, w: 636, h: 48, color: STEPS[1].color, locked: true, look: 'row', text: '' });

  const cols = [
    { e: '🚀', t: 'Отлично', c: '#E6F6EC' },
    { e: '🙂', t: 'Хорошо', c: '#EAF6E3' },
    { e: '😐', t: 'По-разному', c: '#FFF8DB' },
    { e: '😫', t: 'Тяжело', c: '#FFF1E6' },
    { e: '🔥', t: 'Пожар', c: '#FDE8EC' },
  ];
  const cw = (1480 - 4 * 20) / 5;
  cols.forEach((c, k) => {
    const x = ox + 60 + k * (cw + 20);
    b.shape(x, 398, cw, 512, { color: c.c, radius: 22 });
    b.text(x, 418, cw, 56, c.e, { fontSize: 46, align: 'center' });
    b.text(x, 480, cw, 30, c.t, { fontSize: 21, fontWeight: 800, align: 'center' });
    b.shape(x + 16, 526, cw - 32, 368, { radius: 16, text: 'кружок сюда', textColor: '#A0A4B8', fontSize: 13, align: 'center', vAlign: 'top', padding: 12 });
  });
}

function healthCheck(b: Builder) {
  const ox = frameOrigin(2);
  header(b, ox, 2, 'Насколько хорошо работают наши процессы?', [
    'Возьми **точку из стопки** в строке процесса',
    'Поставь её в колонку с оценкой **от 1 до 5**',
    'Не работал с процессом — **пропусти** строку',
  ]);
  const gap = 8;
  const pw = 300;
  const dw = 170;
  const rw = (1480 - pw - dw - gap * 6) / 5;
  const x0 = ox + 60;
  const rx = (k: number) => x0 + pw + gap + dw + gap + k * (rw + gap);
  const ratings = [
    { t: '**1** · Очень плохо', c: '#E5484D', ink: '#FFFFFF', tint: '#FDECEC' },
    { t: '**2** · Серьёзные проблемы', c: '#F2994A', ink: '#FFFFFF', tint: '#FFF1E6' },
    { t: '**3** · Приемлемо', c: '#F5C518', ink: INK, tint: '#FFF8DB' },
    { t: '**4** · Хорошо', c: '#7BC950', ink: INK, tint: '#EDF7EA' },
    { t: '**5** · Отлично', c: '#1A9F4F', ink: '#FFFFFF', tint: '#E3F5EA' },
  ];
  const hy = 306;
  const head = { radius: 12, textColor: '#FFFFFF', fontSize: 15, fontWeight: 700, align: 'center' as const, vAlign: 'middle' as const };
  b.shape(x0, hy, pw, 50, { ...head, color: DARK, text: 'Процесс' });
  b.shape(x0 + pw + gap, hy, dw, 50, { ...head, color: DARK, text: 'Точки' });
  ratings.forEach((r, k) => b.shape(rx(k), hy, rw, 50, { ...head, color: r.c, textColor: r.ink, fontWeight: 500, text: r.t, fontSize: 14 }));

  const rows = [
    { t: '📋  Требования', c: '#4F46E5' },
    { t: '💬  Коммуникация', c: '#F76B15' },
    { t: '🤝  Взаимодействие BE / FE / Mobile / QA', c: '#8E4EC6' },
    { t: '🧪  Тестирование', c: '#0E93B0' },
    { t: '🚀  Релизы', c: '#D6409F' },
    { t: '📚  Документация', c: '#46A758' },
  ];
  const rh = 80;
  rows.forEach((r, k) => {
    const y = hy + 58 + k * (rh + gap);
    b.shape(x0, y, pw, rh, { radius: 12, borderColor: LINE, borderWidth: 2, text: r.t, fontSize: 16, fontWeight: 700, align: 'left', vAlign: 'middle', padding: 18 });
    b.shape(x0 + pw + gap, y, dw, rh, { radius: 12, borderColor: LINE, borderWidth: 2 });
    b.dispenser(x0 + pw + gap + 14, y + 18, dw - 28, 44, r.c);
    ratings.forEach((rt, j) => b.shape(rx(j), y, rw, rh, { radius: 12, color: rt.tint }));
  });
}

function sailboat(b: Builder) {
  const ox = frameOrigin(3);
  header(b, ox, 3, 'Что помогает нам двигаться вперёд, а что мешает?', [
    'Возьми **стикер из стопки** или нажми **N**',
    '**Одна мысль — один стикер**, пиши конкретно',
    'Минимум по одному в **«Ветер»** и **«Якоря»**',
  ]);
  const zones = [
    { t: '💨  ВЕТЕР', q: 'Что помогает?', h: 'Что работает хорошо? Что ускоряет? Что стоит сохранить?', c: '#E6F4FF', a: '#0090FF', s: '#BEDCFF' },
    { t: '⚓  ЯКОРЯ', q: 'Что тормозит?', h: 'Где теряем время? Что раздражает? Что повторяется?', c: '#FFF1E6', a: '#F76B15', s: '#FFC685' },
    { t: '🪨  РИФЫ', q: 'Какие есть риски?', h: 'Что может пойти не так? Где уязвимости? Что пугает?', c: '#F1F2F5', a: '#5B5F73', s: '#E6E6E6' },
    { t: '🏝️  ОСТРОВ', q: 'К чему стремимся?', h: 'Какой процесс хотим? Что изменится, если всё получится?', c: '#E6F6EC', a: '#2E9E5B', s: '#D5F692' },
  ];
  const zw = (1480 - 20) / 2;
  const zh = 300;
  zones.forEach((z, k) => {
    const x = ox + 60 + (k % 2) * (zw + 20);
    const y = 306 + Math.floor(k / 2) * (zh + 20);
    b.shape(x, y, zw, zh, { color: z.c, radius: 24, stickyColor: z.s });
    b.text(x + 26, y + 26, 220, 26, z.t, { fontSize: 18, fontWeight: 800, textColor: z.a });
    b.text(x + 26, y + 60, 220, 60, z.q, { fontSize: 24, fontWeight: 800 });
    b.text(x + 26, y + 128, 210, 84, z.h, { fontSize: 15, textColor: MUTED });
    // Стопка стикеров цвета зоны — тянешь и кладёшь.
    b.add({ type: 'dispenser', x: x + 26, y: y + zh - 74, w: 210, h: 52, color: z.s, spawn: 'sticky', locked: true, text: 'Стикеры — бери' });
    b.shape(x + 256, y + 18, zw - 274, zh - 36, {
      radius: 18, stickyColor: z.s, text: 'стикеры сюда', textColor: '#A0A4B8', fontSize: 13, align: 'center', vAlign: 'top', padding: 12,
    });
  });
}

function groupWork(b: Builder): { key: string; areaId: string }[] {
  const ox = frameOrigin(4);
  header(b, ox, 4, 'Обсудите наблюдения в мини-группе', [
    'Зайди в **комнату своей группы**',
    'Выберите **2 важные проблемы** с Sailboat',
    'Запишите, **почему важно** и возможную **причину**',
  ]);
  const cw = (1480 - 4 * 20) / 5;
  const areas: { key: string; areaId: string }[] = [];
  for (let k = 0; k < 5; k++) {
    const key = roomLetter(k);
    // Шапки всех групп — цветом шага Group Work.
    const color = STEPS[4].color;
    const x = ox + 60 + k * (cw + 20);
    const y = 306;
    const col = b.shape(x, y, cw, 612, { color: '#F6F4FF', radius: 22, roomKey: key });
    areas.push({ key, areaId: col.id });
    b.shape(x + 14, y + 14, cw - 28, 46, { color, radius: 12, text: `ГРУППА ${key}`, textColor: '#FFFFFF', fontSize: 16, fontWeight: 800, align: 'center', vAlign: 'middle' });
    const sections = ['Проблема 1', 'Проблема 2', 'Почему важно? Причина?'];
    sections.forEach((t, j) => {
      const sy = y + 76 + j * 178;
      b.text(x + 16, sy, cw - 32, 22, t, { fontSize: 15, fontWeight: 800 });
      b.sticky(x + 14, sy + 28, cw - 28, 140, { placeholder: j < 2 ? 'Проблема из Sailboat' : 'Почему это важно и в чём причина' });
    });
  }
  return areas;
}

function priorities(b: Builder) {
  const ox = frameOrigin(5);
  header(b, ox, 5, 'Какие проблемы решаем в первую очередь?', [
    'Перетащи **похожие стикеры** в одну категорию',
    'Назовите проблему на **жёлтой карточке**',
    'Голосуй за карточки: **3 голоса**, по одному на проблему',
  ]);
  const cats = ['Требования', 'Коммуникация', 'Разработка', 'QA / Качество', 'Релизы', 'Интеграции', '＋ Своя категория'];
  const gap = 14;
  const cw = (1480 - gap * (cats.length - 1)) / cats.length;
  cats.forEach((c, k) => {
    const x = ox + 60 + k * (cw + gap);
    const y = 306;
    b.shape(x, y, cw, 612, { radius: 18, borderColor: LINE, borderWidth: 2 });
    const own = k === cats.length - 1;
    b.shape(x + 10, y + 10, cw - 20, 42, {
      color: own ? '#FFFFFF' : '#FDE8EC', borderColor: own ? '#C9CCD8' : undefined, borderWidth: own ? 2 : undefined,
      radius: 10, text: c, textColor: own ? MUTED : INK, fontSize: 15, fontWeight: own ? 700 : 800, align: 'center', vAlign: 'middle',
    });
    b.shape(x + 10, y + 62, cw - 20, 330, { radius: 12, text: 'стикеры сюда', textColor: '#A0A4B8', fontSize: 13, align: 'center', vAlign: 'top', padding: 10 });
    b.shape(x + 10, y + 398, cw - 20, 28, { color: '#FFF3B0', radius: 8, text: 'Название проблемы 👇', fontSize: 13, fontWeight: 800, align: 'center', vAlign: 'middle', padding: 4 });
    b.sticky(x + 10, y + 430, cw - 20, 80, { placeholder: 'Название', fontSize: 15 });
    b.sticky(x + 10, y + 520, cw - 20, 80, { placeholder: 'Название', fontSize: 15 });
  });
}

function actionPlan(b: Builder) {
  const ox = frameOrigin(6);
  header(b, ox, 6, 'Превращаем проблемы в улучшения', [
    'Берём **2 проблемы** с наибольшим числом голосов',
    'Заполняем карточку **слева направо**',
    'Нет причины? Первое действие — **диагностика**',
  ]);
  const cols = [
    ['Проблема', 'Что именно происходит?'],
    ['Влияние', 'Какие последствия для команды?'],
    ['Причина', 'Какую причину предполагаем?'],
    ['Решение', 'Какое изменение попробуем?'],
    ['Владелец', 'Кто отвечает за результат?'],
    ['Срок', 'Когда проверяем выполнение?'],
    ['Критерий успеха', 'Как поймём, что стало лучше?'],
  ];
  const color = STEPS[6].color;
  [0, 1].forEach((n) => {
    const y = 306 + n * 310;
    b.shape(ox + 60, y, 1480, 292, { radius: 24, borderColor: LINE, borderWidth: 2 });
    // Мелкая подпись и крупный номер карточки.
    b.shape(ox + 76, y + 16, 150, 260, { color: STEPS[6].tint, radius: 18 });
    b.text(ox + 76, y + 96, 150, 22, 'ACTION CARD', { fontSize: 14, fontWeight: 700, textColor: color, align: 'center' });
    b.text(ox + 76, y + 122, 150, 70, `#${n + 1}`, { fontSize: 56, fontWeight: 800, textColor: color, align: 'center' });
    const x0 = ox + 246;
    const gap = 12;
    const cw = (1480 - 186 - 16 - gap * (cols.length - 1)) / cols.length;
    cols.forEach(([t, s], k) => {
      const x = x0 + k * (cw + gap);
      b.text(x, y + 20, cw, 22, t, { fontSize: 15, fontWeight: 800, align: 'center' });
      b.text(x, y + 44, cw, 34, s, { fontSize: 12, textColor: MUTED, align: 'center' });
      b.sticky(x, y + 84, cw, 190, { placeholder: t, fontSize: 15 });
    });
  });
}

function feedback(b: Builder) {
  const ox = frameOrigin(7);
  header(b, ox, 7, 'Помоги сделать следующее ретро лучше', [
    'Поставь **точку** в каждом из двух вопросов',
    'Напиши на стикере, **что изменить**',
    'Готово — **спасибо!** 🙌',
  ]);
  const qs = ['1. Насколько полезной была встреча?', '2. Насколько комфортно было говорить о проблемах?'];
  const faces = ['😞 **1**', '🙁 **2**', '😐 **3**', '🙂 **4**', '🤩 **5**'];
  const tints = ['#FDECEC', '#FFF1E6', '#FFF8DB', '#EDF7EA', '#E3F5EA'];
  qs.forEach((q, n) => {
    const y = 306 + n * 206;
    b.shape(ox + 60, y, 900, 190, { radius: 22, borderColor: LINE, borderWidth: 2 });
    b.text(ox + 84, y + 20, 840, 28, q, { fontSize: 19, fontWeight: 800 });
    b.shape(ox + 76, y + 62, 170, 112, { color: '#F1F2F6', radius: 14 });
    b.dispenser(ox + 86, y + 94, 150, 48, STEPS[7].color);
    const cw = 130;
    faces.forEach((f, k) => {
      b.shape(ox + 254 + k * (cw + 8), y + 62, cw, 112, { color: tints[k], radius: 14, text: f, fontSize: 18, fontWeight: 700, align: 'center', vAlign: 'top', padding: 10 });
    });
  });
  b.shape(ox + 980, 306, 560, 396, { color: '#FFF8D6', radius: 22, stickyColor: '#FFF9B1' });
  b.text(ox + 1004, 326, 512, 28, '3. Что изменить в следующем ретро?', { fontSize: 19, fontWeight: 800 });
  // Стопка стикеров и подсказка «возьми, перетащи ниже и напиши».
  b.add({ type: 'dispenser', x: ox + 1004, y: 362, w: 200, h: 48, color: '#FFF9B1', spawn: 'sticky', locked: true, text: 'Стикеры — бери' });
  b.text(ox + 1220, 362, 296, 48, '← возьми стикер, перетащи ниже и напиши', { fontSize: 14, textColor: MUTED, vAlign: 'middle' });
  b.shape(ox + 996, 426, 528, 260, { radius: 16, stickyColor: '#FFF9B1', text: 'стикеры сюда', textColor: '#A0A4B8', fontSize: 13, align: 'center', vAlign: 'top', padding: 12 });

  b.shape(ox + 60, 722, 1480, 196, { color: DARK, radius: 24 });
  b.text(ox + 92, 746, 1200, 32, 'Спасибо за конкретную обратную связь! 🙌', { fontSize: 24, fontWeight: 800, textColor: '#FFFFFF' });
  const thanks = [
    '🎯  2 улучшения из Action Plan — в работу',
    '👤  У каждого действия есть владелец и срок',
    '🔁  Следующее ретро начнём с проверки этих действий',
  ];
  const tw = (1416 - 2 * 18) / 3;
  thanks.forEach((t, k) => {
    b.shape(ox + 92 + k * (tw + 18), 800, tw, 94, { color: '#2A2A44', radius: 16, text: t, textColor: '#FFFFFF', fontSize: 16, align: 'left', vAlign: 'middle', padding: 20 });
  });
}

export interface TemplateResult {
  elements: Record<string, BoardElement>;
  rooms: Room[];
}

export function buildRetroTemplate(title: string): TemplateResult {
  const b = new Builder();
  STEPS.forEach((_, i) => frame(b, i));
  welcome(b, title);
  teamPulse(b);
  healthCheck(b);
  sailboat(b);
  const areas = groupWork(b);
  priorities(b);
  actionPlan(b);
  feedback(b);
  const elements: Record<string, BoardElement> = {};
  for (const e of b.els) elements[e.id] = e;
  const rooms: Room[] = areas.map((a, k) => ({
    id: newId(),
    name: `Группа ${a.key}`,
    color: ROOM_COLORS[k % ROOM_COLORS.length],
    memberIds: [],
    areaId: a.areaId,
  }));
  return { elements, rooms };
}
