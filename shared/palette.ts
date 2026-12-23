// Цвета стикеров, участников и комнат.

export const STICKY_COLORS: { key: string; name: string; fill: string }[] = [
  { key: 'yellow', name: 'Жёлтый', fill: '#FFF9B1' },
  { key: 'orange', name: 'Оранжевый', fill: '#FFC685' },
  { key: 'green', name: 'Зелёный', fill: '#D5F692' },
  { key: 'teal', name: 'Бирюзовый', fill: '#A8E8DC' },
  { key: 'blue', name: 'Голубой', fill: '#BEDCFF' },
  { key: 'violet', name: 'Сиреневый', fill: '#D9CCFF' },
  { key: 'pink', name: 'Розовый', fill: '#FFCEE0' },
  { key: 'red', name: 'Красный', fill: '#FFB3B3' },
  { key: 'gray', name: 'Серый', fill: '#E6E6E6' },
  { key: 'white', name: 'Белый', fill: '#FFFFFF' },
];

export const DEFAULT_STICKY = STICKY_COLORS[0].fill;

/** Сторона нового стикера и кружка, в единицах доски. */
export const STICKY_SIZE = 96;
export const DOT_SIZE = 15;

export const USER_COLORS = [
  '#4262FF',
  '#E5484D',
  '#12A594',
  '#F76B15',
  '#8E4EC6',
  '#D6409F',
  '#0090FF',
  '#46A758',
  '#E5A000',
  '#6E56CF',
  '#00A2C7',
  '#CA244D',
];

export const ROOM_COLORS = ['#7B61FF', '#12A594', '#F76B15', '#0090FF', '#D6409F', '#46A758', '#E5A000', '#E5484D'];

export const SHAPE_COLORS = [
  '#FFFFFF',
  '#F4F4F6',
  '#E9EEFF',
  '#E6F6EC',
  '#FFF1E0',
  '#FDE8EC',
  '#F1EBFF',
  '#FFF8D6',
  '#1A1A2E',
];

export const DOT_COLORS = ['#F76B15', '#4262FF', '#12A594', '#E5484D', '#8E4EC6', '#D6409F', '#E5A000', '#0090FF'];

export function roomLetter(i: number): string {
  return String.fromCharCode(65 + (i % 26));
}
