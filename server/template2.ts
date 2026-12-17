// Шаблон «Ретро-квест»: 8 шагов, на каждом участники что-то делают руками на доске.
import type { BoardElement, Room } from '../shared/types.ts';
import { ROOM_COLORS, roomLetter } from '../shared/palette.ts';
import { FRAME_GAP, FRAME_H, FRAME_W, type TemplateResult } from './template.ts';
import { newId } from './util.ts';

const INK = '#050038';
const MUTED = '#6B6F80';
const LINE = '#E4E6EE';
const DARK = '#1A1A2E';
const HINT = '#A0A4B8';

interface Step {
  title: string;
  short: string;
  emoji: string;
  color: string;
  tint: string;
  minutes: number;
}

const STEPS2: Step[] = [
  { title: 'СТАРТ', short: 'Старт', emoji: '🧭', color: '#4262FF', tint: '#E9EEFF', minutes: 6 },
  { title: 'ПРОВЕРКА', short: 'Проверка', emoji: '✅', color: '#2E9E5B', tint: '#E6F6EC', minutes: 7 },
  { title: 'КАРТА СПРИНТА', short: 'Карта спринта', emoji: '📈', color: '#0090FF', tint: '#E6F4FF', minutes: 14 },
  { title: 'КОРЗИНЫ', short: 'Корзины', emoji: '🧺', color: '#F76B15', tint: '#FFF1E6', minutes: 8 },
  { title: 'ГОЛОСОВАНИЕ', short: 'Голосование', emoji: '🗳️', color: '#E5484D', tint: '#FDE8EC', minutes: 10 },
  { title: 'ГРУППЫ', short: 'Группы', emoji: '👥', color: '#7B61FF', tint: '#F1EBFF', minutes: 17 },
  { title: 'ПЛАН', short: 'План', emoji: '🎯', color: '#D6409F', tint: '#FCE5F3', minutes: 20 },
  { title: 'ФИНИШ', short: 'Финиш', emoji: '🏁', color: '#E5A000', tint: '#FFF8D6', minutes: 8 },
];

/** Сборщик элементов. Все координаты — внутри рамки, сдвиг рамки (ox) добавляет сам. */
class Builder {
  els: BoardElement[] = [];
  z = 0;
  ox = 0;
  add(e: Omit<BoardElement, 'id' | 'z'>): BoardElement {
    const el: BoardElement = { ...e, id: newId(), z: ++this.z, updatedAt: Date.now() };
    this.els.push(el);
    return el;
  }
  /** Фон, подпись, плашка — всё закреплено, чтобы не сдвинуть случайно. */
  shape(x: number, y: number, w: number, h: number, o: Partial<BoardElement> = {}): BoardElement {
    return this.add({ type: 'shape', x: this.ox + x, y, w, h, color: '#FFFFFF', radius: 16, locked: true, ...o });
  }
  text(x: number, y: number, w: number, h: number, text: string, o: Partial<BoardElement> = {}): BoardElement {
    return this.add({
      type: 'text', x: this.ox + x, y, w, h, text, fontSize: 16, textColor: INK, align: 'left', vAlign: 'top', locked: true, ...o,
    });
  }
  sticky(x: number, y: number, w: number, h: number, o: Partial<BoardElement> = {}): BoardElement {
    return this.add({ type: 'sticky', x: this.ox + x, y, w, h, color: '#FFF9B1', text: '', ...o });
  }
  dispenser(x: number, y: number, w: number, h: number, color: string, text = 'Тяни кружок'): BoardElement {
    return this.add({ type: 'dispenser', x: this.ox + x, y, w, h, color, locked: true, text });
  }
  stickyDispenser(x: number, y: number, w: number, h: number, color: string): BoardElement {
    return this.add({ type: 'dispenser', x: this.ox + x, y, w, h, color, spawn: 'sticky', locked: true, text: 'Стикеры — бери' });
  }
  /** Пустое место «… сюда»: серый текст сверху по центру. */
  well(x: number, y: number, w: number, h: number, text: string, o: Partial<BoardElement> = {}): BoardElement {
    return this.shape(x, y, w, h, { text, textColor: HINT, fontSize: 13, align: 'center', vAlign: 'top', padding: 10, ...o });
  }
}

function frameOrigin(i: number): number {
  return i * (FRAME_W + FRAME_GAP);
}

function frame(b: Builder, i: number): BoardElement {
  const s = STEPS2[i];
  return b.add({
    type: 'frame', x: frameOrigin(i), y: 0, w: FRAME_W, h: FRAME_H, color: '#FFFFFF', locked: true,
    title: `${String(i + 1).padStart(2, '0')} · ${s.title} · ${s.minutes} мин`,
  });
}

function progress(b: Builder, step: number, color: string) {
  const n = STEPS2.length;
  const gap = 12;
  const segW = (1480 - gap * (n - 1)) / n;
  for (let k = 0; k < n; k++) {
    b.shape(60 + k * (segW + gap), 36, segW, 8, { radius: 4, color: k <= step ? color : LINE });
  }
}

function header(b: Builder, i: number, subtitle: string, steps: [string, string, string]) {
  const s = STEPS2[i];
  progress(b, i, s.color);
  b.shape(60, 82, 76, 76, { radius: 38, color: s.tint, text: s.emoji, fontSize: 36, align: 'center', vAlign: 'middle' });
  b.text(156, 82, 400, 20, `ШАГ ${i + 1} ИЗ ${STEPS2.length}`, { fontSize: 14, fontWeight: 800, textColor: s.color });
  b.text(156, 102, 1000, 56, s.title, { fontSize: 46, fontWeight: 800 });
  b.text(156, 160, 1000, 28, subtitle, { fontSize: 19, textColor: MUTED });
  b.shape(1380, 96, 160, 54, {
    radius: 14, color: DARK, text: `⏱ ${s.minutes} мин`, textColor: '#FFFFFF', fontSize: 19, fontWeight: 700,
    align: 'center', vAlign: 'middle', timerMin: s.minutes,
  });
  b.shape(60, 210, 1480, 72, { radius: 18, color: s.tint });
  steps.forEach((t, k) => {
    const x = 84 + k * 490;
    b.shape(x, 230, 32, 32, { radius: 16, color: s.color, text: String(k + 1), textColor: '#FFFFFF', fontSize: 15, fontWeight: 800, align: 'center', vAlign: 'middle' });
    b.text(x + 46, 226, 420, 44, t, { fontSize: 16, vAlign: 'middle' });
  });
}

/** Подсказка ведущему внизу каждой рамки. */
function hostStrip(b: Builder, text: string) {
  b.shape(60, 880, 1480, 44, {
    radius: 14, color: '#F1F2F6', fontSize: 15, align: 'left', vAlign: 'middle', padding: 20,
    text: `🎙 **Ведущему:** ${text}`,
  });
}

// ───────────── 01 · СТАРТ ─────────────
function start(b: Builder, title: string) {
  b.ox = frameOrigin(0);
  const s = STEPS2[0];
  progress(b, 0, s.color);
  b.text(60, 74, 1480, 22, title.toUpperCase(), { fontSize: 15, fontWeight: 800, textColor: s.color, align: 'center' });
  b.text(60, 100, 1480, 78, 'РЕТРО-КВЕСТ', { fontSize: 64, fontWeight: 800, align: 'center' });
  b.text(60, 180, 1480, 30, 'Вспоминаем, разбираем, договариваемся — каждый ход на доске', { fontSize: 22, textColor: MUTED, align: 'center' });
  b.shape(590, 224, 420, 48, {
    radius: 24, color: DARK, text: '⏱ 90 минут · 8 шагов · играем вместе', textColor: '#FFFFFF', fontSize: 17, fontWeight: 600,
    align: 'center', vAlign: 'middle',
  });
  b.shape(1380, 224, 160, 48, {
    radius: 14, color: DARK, text: `⏱ ${s.minutes} мин`, textColor: '#FFFFFF', fontSize: 17, fontWeight: 700,
    align: 'center', vAlign: 'middle', timerMin: s.minutes,
  });

  // Маршрут: 8 плиток шагов.
  b.text(60, 290, 600, 28, 'Маршрут', { fontSize: 21, fontWeight: 800 });
  const tw = (1480 - 7 * 14) / 8;
  STEPS2.forEach((st, k) => {
    b.shape(60 + k * (tw + 14), 326, tw, 92, {
      color: st.tint, radius: 16, align: 'center', vAlign: 'middle', fontSize: 14,
      text: `${st.emoji}\n**${String(k + 1).padStart(2, '0')} · ${st.short}**\n${st.minutes} мин`,
    });
  });

  // Слева: «Кто ты сегодня» — кружок на карточку героя.
  b.text(60, 442, 440, 28, 'Кто ты сегодня в этом спринте?', { fontSize: 21, fontWeight: 800 });
  b.dispenser(520, 436, 280, 44, s.color);
  const heroes = [
    { e: '🧭', t: 'Проводник', h: 'вёл других за собой', c: '#E9EEFF' },
    { e: '📸', t: 'Наблюдатель', h: 'замечал детали', c: '#E6F4FF' },
    { e: '🏋️', t: 'Носильщик', h: 'тащил много, устал', c: '#FFF1E6' },
    { e: '🐣', t: 'Новичок', h: 'многое впервые', c: '#FFF8DB' },
    { e: '🛟', t: 'Спасатель', h: 'тушил пожары', c: '#FDE8EC' },
    { e: '🏕️', t: 'На привале', h: 'спокойно, всё под контролем', c: '#E6F6EC' },
  ];
  heroes.forEach((hr, k) => {
    const x = 60 + (k % 3) * 252;
    const y = 486 + Math.floor(k / 3) * 196;
    b.shape(x, y, 236, 184, { color: hr.c, radius: 18 });
    b.text(x, y + 12, 236, 44, hr.e, { fontSize: 34, align: 'center' });
    b.text(x, y + 58, 236, 24, hr.t, { fontSize: 17, fontWeight: 800, align: 'center' });
    b.text(x, y + 84, 236, 20, hr.h, { fontSize: 13, textColor: MUTED, align: 'center' });
    b.well(x + 12, y + 110, 212, 62, 'кружок сюда', { radius: 12, padding: 8 });
  });

  // Справа: правила и как ходить по доске.
  b.text(840, 442, 400, 28, 'Правила игры', { fontSize: 21, fontWeight: 800 });
  const rules: [string, string][] = [
    ['🤝', 'Обсуждаем **процессы**, а не людей'],
    ['🗣️', 'Слово — **каждому**, без перебивания'],
    ['🎯', 'Ищем **действия**, а не виноватых'],
    ['🔒', 'Комментарии **не передаются лидам** с авторами'],
  ];
  rules.forEach(([icon, t], k) => {
    const x = 840 + (k % 2) * 358;
    const y = 480 + Math.floor(k / 2) * 92;
    b.shape(x, y, 342, 80, { borderColor: LINE, borderWidth: 2, ...(k === 3 ? { color: '#F1EBFF' } : {}) });
    b.shape(x + 14, y + 12, 56, 56, { radius: 28, color: '#F1F2F6', text: icon, fontSize: 24, align: 'center', vAlign: 'middle', padding: 0 });
    b.text(x + 80, y, 248, 80, t, { fontSize: 15, vAlign: 'middle' });
  });

  b.text(840, 672, 400, 28, 'Как ходить по доске', { fontSize: 21, fontWeight: 800 });
  const tips = [
    '✋\n**Двигаться**\nтяни пустое место',
    '🔍\n**Масштаб**\nCtrl/⌘ + колесо',
    '✍️\n**Стикер**\nклавиша N',
    '🗳️\n**Голос**\nнажми на стикер',
  ];
  tips.forEach((t, k) => {
    b.shape(840 + k * 179, 710, 163, 150, { text: t, fontSize: 14, align: 'center', vAlign: 'middle', borderColor: LINE, borderWidth: 2 });
  });

  hostStrip(b, 'нажми ⏱, дай 2 минуты на кружки и спроси 2–3 человек «почему?» у самых полных и пустых карточек.');
}

// ───────────── 02 · ПРОВЕРКА ─────────────
function check(b: Builder) {
  b.ox = frameOrigin(1);
  header(b, 1, 'Сделали ли мы то, что обещали в прошлый раз?', [
    'Прочитай **действие** в жёлтом стикере',
    'Поставь **кружок**: сделано, частично или нет',
    'Не сделано? Напиши, **что помешало**',
  ]);
  const head = { radius: 12, textColor: '#FFFFFF', fontSize: 15, fontWeight: 700, align: 'center' as const, vAlign: 'middle' as const };
  b.shape(60, 306, 380, 44, { ...head, color: DARK, text: 'Действие с прошлого ретро' });
  const status = [
    { x: 450, t: '✅ Сделано', c: '#2E9E5B', tint: '#E3F5EA' },
    { x: 690, t: '🟡 Частично', c: '#E5A000', tint: '#FFF8DB' },
    { x: 930, t: '❌ Не сделано', c: '#E5484D', tint: '#FDECEC' },
  ];
  status.forEach((st) => b.shape(st.x, 306, 230, 44, { ...head, color: st.c, text: st.t }));

  const rowColors = ['#4262FF', '#D6409F', '#12A594'];
  rowColors.forEach((c, k) => {
    const y = 358 + k * 170;
    b.shape(60, y, 380, 162, { radius: 12, borderColor: LINE, borderWidth: 2 });
    b.sticky(72, y + 12, 356, 92, { fontSize: 15, placeholder: `Действие №${k + 1} — впишите сюда` });
    b.dispenser(72, y + 112, 356, 40, c);
    status.forEach((st) => b.well(st.x, y, 230, 162, 'кружки сюда', { radius: 12, color: st.tint }));
  });

  // Справа: зона «Что помешало?» со стопкой оранжевых стикеров.
  b.shape(1180, 306, 360, 560, { color: '#FFF1E6', radius: 22, stickyColor: '#FFC685' });
  b.text(1204, 326, 312, 26, '🧩 Что помешало?', { fontSize: 19, fontWeight: 800 });
  b.text(1204, 358, 312, 40, 'Одна причина — один стикер', { fontSize: 14, textColor: MUTED });
  b.stickyDispenser(1204, 404, 312, 48, '#FFC685');
  b.well(1196, 468, 328, 382, 'стикеры сюда', { stickyColor: '#FFC685' });

  hostStrip(b, 'заранее впиши прошлые действия в жёлтые стикеры. Их не было — пропусти шаг, 7 минут уйдут в запас.');
}

// ───────────── 03 · КАРТА СПРИНТА ─────────────
function sprintMap(b: Builder) {
  b.ox = frameOrigin(2);
  header(b, 2, 'Как прошёл спринт — от начала до финиша?', [
    'Поставь **3 кружка**: настроение в начале, середине и финише',
    'Возьми **стикер нужного цвета** — до 3 штук',
    'Клади его, **когда было** и **как ощущалось**',
  ]);
  // Ряд инструментов: кружки и три стопки стикеров с подписями.
  b.shape(60, 306, 1480, 56, { borderColor: LINE, borderWidth: 2 });
  b.text(84, 306, 90, 56, 'Кружки', { fontSize: 16, fontWeight: 700, vAlign: 'middle' });
  b.dispenser(180, 314, 220, 40, '#F76B15', 'Тяни 3 кружка');
  b.text(430, 306, 100, 56, 'Стикеры', { fontSize: 16, fontWeight: 700, vAlign: 'middle' });
  const kinds = [
    { c: '#D5F692', t: '😀 Порадовало' },
    { c: '#FFC685', t: '😣 Расстроило' },
    { c: '#BEDCFF', t: '💡 Удивило' },
  ];
  kinds.forEach((kd, k) => {
    const x = 540 + k * 300;
    b.stickyDispenser(x, 314, 172, 40, kd.c);
    b.text(x + 180, 306, 114, 56, kd.t, { fontSize: 14, fontWeight: 700, vAlign: 'middle' });
  });

  // График: сверху «круто», снизу «тяжело», слева направо — время спринта.
  b.shape(200, 378, 1340, 236, { color: '#E6F6EC', radius: 18, stickyColor: '#D5F692' });
  b.shape(200, 622, 1340, 244, { color: '#FDECEC', radius: 18, stickyColor: '#FFC685' });
  // Тонкие линии — без внутреннего отступа, иначе фигура раздувается.
  b.shape(200, 616, 1340, 4, { color: '#D9DCE6', radius: 2, padding: 0 });
  b.shape(646, 378, 3, 488, { color: '#D9DCE6', radius: 0, padding: 0 });
  b.shape(1093, 378, 3, 488, { color: '#D9DCE6', radius: 0, padding: 0 });
  const period = { fontSize: 14, fontWeight: 800, textColor: MUTED, align: 'center' as const };
  b.text(200, 386, 446, 22, 'Начало', period);
  b.text(649, 386, 444, 22, 'Середина', period);
  b.text(1096, 386, 444, 22, 'Финиш', period);
  b.text(60, 378, 124, 236, '😀\nКруто', { fontSize: 18, fontWeight: 800, align: 'center', vAlign: 'middle' });
  b.text(60, 604, 124, 26, '— ровно —', { fontSize: 13, textColor: MUTED, align: 'center', vAlign: 'middle' });
  b.text(60, 622, 124, 244, '😣\nТяжело', { fontSize: 18, fontWeight: 800, align: 'center', vAlign: 'middle' });

  hostStrip(b, '3 мин — кружки, 6 мин — стикеры молча, потом пройди слева направо: где кружки внизу и что там случилось.');
}

// ───────────── 04 · КОРЗИНЫ ─────────────
function baskets(b: Builder) {
  b.ox = frameOrigin(3);
  header(b, 3, 'Собираем похожие стикеры в темы', [
    'Отдали доску: видны **карта** и **корзины**',
    'Перетащи стикер **к похожим**, молча',
    'Не подходит никуда — в **«Разное»**',
  ]);
  for (let k = 0; k < 8; k++) {
    const x = 60 + (k % 4) * 374;
    const y = 306 + Math.floor(k / 4) * 288;
    b.shape(x, y, 358, 272, { color: '#FFF6EE', radius: 22, borderColor: '#FFD8B8', borderWidth: 2 });
    b.shape(x + 14, y + 14, 40, 40, { radius: 20, color: '#F76B15', text: String(k + 1), textColor: '#FFFFFF', fontSize: 17, fontWeight: 800, align: 'center', vAlign: 'middle', padding: 0 });
    b.text(x + 66, y + 20, 280, 28, k === 7 ? 'Корзина 8 · Разное' : `Корзина ${k + 1}`, { fontSize: 16, fontWeight: 800 });
    b.well(x + 14, y + 62, 330, 198, 'стикеры сюда');
  }
  hostStrip(b, '5 минут сортируем молча, 3 минуты — пройдитесь по корзинам вслух. Пустые корзины — нормально.');
}

// ───────────── 05 · ГОЛОСОВАНИЕ ─────────────
function voting(b: Builder) {
  b.ox = frameOrigin(4);
  header(b, 4, 'Какие темы разбираем сегодня?', [
    'Впиши **название корзины** в карточку с её номером',
    'Голосуй: **3 голоса**, жми на карточку',
    'Кружок: **согласен(на)** с итогом?',
  ]);
  // Зона голосования: здесь только 8 карточек-тем, ведущий выбирает её местом голосования.
  b.shape(60, 306, 1000, 464, {
    color: '#FFF6F7', radius: 22, borderColor: '#F7DADF', borderWidth: 2, stickyColor: '#FFF9B1',
    text: '🗳️ Зона голосования', fontSize: 15, fontWeight: 800, textColor: '#E5484D', align: 'left', vAlign: 'top', padding: 16,
  });
  for (let k = 0; k < 8; k++) {
    const x = 76 + (k % 4) * 245;
    const y = 346 + Math.floor(k / 4) * 212;
    b.shape(x, y, 233, 200, { radius: 16, borderColor: '#F7DADF', borderWidth: 2 });
    b.shape(x + 12, y + 12, 30, 30, { radius: 15, color: '#E5484D', text: String(k + 1), textColor: '#FFFFFF', fontSize: 14, fontWeight: 800, align: 'center', vAlign: 'middle', padding: 0 });
    b.text(x + 50, y + 16, 170, 22, `Тема ${k + 1}`, { fontSize: 15, fontWeight: 800 });
    b.sticky(x + 12, y + 52, 209, 130, { fontSize: 16, placeholder: `Название корзины ${k + 1}` });
  }

  // Пьедестал: топ-3 темы после голосования.
  b.text(1080, 306, 460, 28, '🏆 Пьедестал', { fontSize: 21, fontWeight: 800 });
  const lanes = [
    { m: '🥇', c: '#FFF8D6' },
    { m: '🥈', c: '#F1F2F6' },
    { m: '🥉', c: '#FFF1E6' },
  ];
  lanes.forEach((ln, k) => {
    const y = 342 + k * 142;
    b.shape(1080, y, 460, 136, { color: ln.c, radius: 18 });
    b.shape(1094, y + 36, 64, 64, { radius: 32, text: ln.m, fontSize: 28, align: 'center', vAlign: 'middle', padding: 0 });
    b.well(1170, y + 8, 356, 120, 'карточку сюда', { radius: 14 });
  });

  // Согласие с итогом: кружок от каждого.
  b.text(60, 786, 300, 80, 'Согласен(на) с итогом?\n**кружок — каждый**', { fontSize: 17, vAlign: 'middle' });
  b.dispenser(370, 804, 200, 44, '#E5484D');
  const agree = [
    { t: '👍 Да', c: '#E3F5EA' },
    { t: '🤔 Сомневаюсь', c: '#FFF8DB' },
    { t: '👎 Нет', c: '#FDECEC' },
  ];
  agree.forEach((a, k) => {
    b.shape(590 + k * 316, 786, 308, 80, { color: a.c, radius: 14, text: a.t, fontSize: 15, fontWeight: 700, align: 'center', vAlign: 'top', padding: 8 });
  });

  hostStrip(b, 'Голосование → Где голосуем → «🗳️ Зона голосования» → 3 голоса, итоги скрыты. Топ-3 — на пьедестал. Много «Нет» — дай слово 1–2 людям.');
}

// ───────────── 06 · ГРУППЫ ─────────────
function groups(b: Builder): { key: string; areaId: string }[] {
  b.ox = frameOrigin(5);
  header(b, 5, 'Почему это происходит и что с этим сделать?', [
    'Зайди в **комнату своей группы**',
    'Спуститесь до **корня**: почему → а почему?',
    'Запишите 2 идеи, **кружок — лучшей**',
  ]);
  const color = STEPS2[5].color;
  const plates = ['🥇 тема', '🥈 тема', '🥉 тема', 'своя тема'];
  const chips = ['👥 Люди', '🔄 Процесс', '🛠 Техника', '🌍 Снаружи'];
  const label = { fontSize: 14, fontWeight: 800 };
  const areas: { key: string; areaId: string }[] = [];
  for (let k = 0; k < 4; k++) {
    const key = roomLetter(k);
    const X = 60 + k * 375;
    const area = b.shape(X, 306, 355, 560, { color: '#F6F4FF', radius: 22, roomKey: key });
    areas.push({ key, areaId: area.id });
    b.shape(X + 14, 318, 327, 40, {
      color, radius: 12, text: `ГРУППА ${key} · ${plates[k]}`, textColor: '#FFFFFF', fontSize: 16, fontWeight: 800, align: 'center', vAlign: 'middle',
    });
    b.text(X + 16, 368, 323, 20, '🎯 Тема', label);
    b.sticky(X + 14, 390, 327, 52, { color: '#FFC685', fontSize: 15, placeholder: 'Тема с пьедестала' });
    b.text(X + 16, 452, 323, 20, '⬇ Почему так происходит?', label);
    b.sticky(X + 14, 474, 327, 44, { color: '#D9CCFF', fontSize: 13, placeholder: 'Почему?' });
    b.sticky(X + 14, 522, 327, 44, { color: '#D9CCFF', fontSize: 13, placeholder: 'А почему так?' });
    b.sticky(X + 14, 570, 327, 44, { color: '#FFCEE0', fontSize: 13, placeholder: '🌱 Корень проблемы' });
    b.text(X + 16, 624, 323, 20, 'Где корень? Кружок на тип', label);
    chips.forEach((c, j) => {
      b.shape(X + 14 + j * 83.3, 648, 77, 40, {
        radius: 10, borderColor: '#D9CCFF', borderWidth: 2, text: c, fontSize: 12, fontWeight: 700, align: 'center', vAlign: 'middle', padding: 4,
      });
    });
    b.text(X + 16, 700, 200, 24, '💡 Идеи', label);
    b.dispenser(X + 221, 692, 120, 38, color);
    b.sticky(X + 14, 732, 327, 62, { color: '#D5F692', fontSize: 14, placeholder: 'Идея 1' });
    b.sticky(X + 14, 800, 327, 62, { color: '#D5F692', fontSize: 14, placeholder: 'Идея 2' });
  }
  hostStrip(b, 'Комнаты → Раздать поровну на 3–4 → открыть на 15 мин. Меньше 7 человек — все в группу A.');
  return areas;
}

// ───────────── 07 · ПЛАН ─────────────
function plan(b: Builder) {
  b.ox = frameOrigin(6);
  header(b, 6, 'Что реально сделаем до следующего ретро?', [
    'Перенеси **лучшую идею** группы в матрицу',
    'Быстрые победы → **карточки действий**',
    'Готов(а) помочь? Кружок **«Я помогу»**',
  ]);
  // Матрица «польза × усилия».
  b.text(60, 306, 200, 24, '↑ больше пользы', { fontSize: 14, fontWeight: 800, textColor: MUTED });
  b.text(300, 302, 430, 32, 'Идея осталась в комнате? Перепиши →', { fontSize: 13, textColor: MUTED, align: 'right', vAlign: 'middle' });
  b.stickyDispenser(740, 300, 200, 36, '#D5F692');
  const quads = [
    { t: '⚡ Быстрые победы', h: 'много пользы, мало усилий — берём', c: '#E6F6EC', s: '#D5F692', border: true },
    { t: '🏔 Большие ставки', h: 'много пользы, много усилий — дробим на шаги', c: '#E6F4FF', s: '#BEDCFF', border: false },
    { t: '🧩 Мелочи', h: 'мало пользы, мало усилий — сделаем попутно', c: '#FFF8DB', s: '#FFF9B1', border: false },
    { t: '🕳 Ловушки', h: 'мало пользы, много усилий — не берём', c: '#F1F2F5', s: '#E6E6E6', border: false },
  ];
  quads.forEach((q, k) => {
    const qx = k % 2 === 0 ? 60 : 506;
    const qy = k < 2 ? 338 : 590;
    b.shape(qx, qy, 434, 244, {
      color: q.c, radius: 20, stickyColor: q.s, ...(q.border ? { borderColor: '#2E9E5B', borderWidth: 3 } : {}),
    });
    b.text(qx + 20, qy + 14, 394, 24, q.t, { fontSize: 17, fontWeight: 800 });
    b.text(qx + 20, qy + 40, 394, 20, q.h, { fontSize: 13, textColor: MUTED });
  });
  b.text(60, 842, 880, 24, '← мало усилий · много усилий →', { fontSize: 14, fontWeight: 800, textColor: MUTED, align: 'center' });

  // Карточки действий: что, кто, когда, как проверим + «Я помогу».
  const color = STEPS2[6].color;
  b.text(960, 306, 360, 28, 'Берём в работу — не больше 3', { fontSize: 19, fontWeight: 800 });
  b.dispenser(1340, 298, 200, 40, color, 'Тяни «Я помогу»');
  const fields = ['Что делаем', 'Кто ведёт — одно имя', 'К какому числу', 'Как поймём, что сработало'];
  for (let n = 0; n < 3; n++) {
    const y = 342 + n * 176;
    b.shape(960, y, 580, 168, { radius: 20, borderColor: '#F3D3E6', borderWidth: 2 });
    b.shape(968, y + 8, 48, 152, {
      color: STEPS2[6].tint, radius: 14, text: `#${n + 1}`, textColor: color, fontSize: 26, fontWeight: 800, align: 'center', vAlign: 'middle', padding: 0,
    });
    fields.forEach((f, j) => {
      b.sticky(1024 + (j % 2) * 168, y + 10 + Math.floor(j / 2) * 76, 160, 72, { fontSize: 13, placeholder: f });
    });
    b.shape(1364, y + 10, 168, 148, {
      color: STEPS2[6].tint, radius: 12, text: '🙋 Я помогу\nкружок сюда', fontSize: 13, fontWeight: 700, align: 'center', vAlign: 'top', padding: 8,
    });
  }
  hostStrip(b, 'не больше 3 действий. У каждого одно имя и дата. Нет ни одного «Я помогу» — спроси, реально ли это.');
}

// ───────────── 08 · ФИНИШ ─────────────
function finish(b: Builder) {
  b.ox = frameOrigin(7);
  header(b, 7, 'Как прошла встреча и верим ли мы в план?', [
    'Поставь **кружок** на каждую шкалу',
    'Напиши **одно слово** о встрече',
    'Готово — **спасибо!** 🙌',
  ]);
  const qs = [
    { q: '1. Стоило ли это потраченного времени?', c: '#F76B15', labels: ['😞 1', '😕 2', '😐 3', '🙂 4', '😍 5'] },
    { q: '2. Верю, что мы сделаем наши действия?', c: '#4262FF', labels: ['😬 1', '😕 2', '🤞 3', '🙂 4', '💪 5'] },
  ];
  const tints = ['#FDECEC', '#FFF1E6', '#FFF8DB', '#EDF7EA', '#E3F5EA'];
  qs.forEach((q, n) => {
    const y = 306 + n * 206;
    b.shape(60, y, 900, 190, { radius: 22, borderColor: LINE, borderWidth: 2 });
    b.text(84, y + 20, 840, 28, q.q, { fontSize: 19, fontWeight: 800 });
    b.dispenser(84, y + 90, 150, 48, q.c);
    q.labels.forEach((l, k) => {
      b.shape(254 + k * 138, y + 62, 130, 112, { color: tints[k], radius: 14, text: l, fontSize: 18, fontWeight: 700, align: 'center', vAlign: 'top', padding: 10 });
    });
  });

  b.shape(980, 306, 560, 396, { color: '#FFF8D6', radius: 22, stickyColor: '#FFF9B1' });
  b.text(1004, 326, 512, 28, '3. Одно слово о встрече', { fontSize: 19, fontWeight: 800 });
  b.stickyDispenser(1004, 362, 200, 48, '#FFF9B1');
  b.text(1220, 362, 296, 48, '← возьми стикер и напиши слово', { fontSize: 14, textColor: MUTED, vAlign: 'middle' });
  b.well(996, 426, 528, 260, 'слова сюда', { stickyColor: '#FFF9B1', padding: 12 });

  b.shape(60, 722, 1480, 144, { color: DARK, radius: 24 });
  b.text(92, 738, 1200, 30, 'Квест пройден! Спасибо 🙌', { fontSize: 22, fontWeight: 800, textColor: '#FFFFFF' });
  const thanks = [
    '🎯 До 3 действий — **в работу сегодня**',
    '👤 У каждого — **одно имя и дата**',
    '🔁 Следующий квест начнём с **шага 2 · Проверка**',
  ];
  thanks.forEach((t, k) => {
    b.shape(92 + k * 478, 780, 460, 70, { color: '#2A2A44', radius: 14, text: t, textColor: '#FFFFFF', fontSize: 15, align: 'left', vAlign: 'middle', padding: 18 });
  });
  hostStrip(b, 'прочитай слова вслух. Много кружков на 1–2 во втором вопросе — убери одно действие прямо сейчас.');
}

export function buildRetroTemplate2(title: string): TemplateResult {
  const b = new Builder();
  STEPS2.forEach((_, i) => frame(b, i));
  start(b, title);
  check(b);
  sprintMap(b);
  baskets(b);
  voting(b);
  const areas = groups(b);
  plan(b);
  finish(b);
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

/** То же под именем из описания шаблона. */
export const buildQuestTemplate = buildRetroTemplate2;
