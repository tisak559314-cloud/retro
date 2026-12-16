// Имена для тех, кто входит без имени (если ведущий не потребовал его при создании доски).

const NAMES = [
  'Visitor', 'Creator', 'Explorer', 'Dreamer', 'Builder', 'Thinker', 'Navigator', 'Pioneer',
  'Inventor', 'Voyager', 'Wanderer', 'Maker', 'Seeker', 'Pathfinder', 'Storyteller', 'Architect',
  'Strategist', 'Innovator', 'Captain', 'Sailor', 'Scout', 'Ranger', 'Artist', 'Designer',
  'Curator', 'Mentor', 'Catalyst', 'Spark', 'Rocket', 'Comet', 'Phoenix', 'Falcon',
  'Owl', 'Fox', 'Panda', 'Tiger', 'Dolphin', 'Otter', 'Koala', 'Lynx',
  'Wizard', 'Ninja', 'Astronaut', 'Alchemist', 'Detective', 'Gardener', 'Lighthouse', 'Compass',
];

/** Свободное имя из списка; когда все заняты — с номером: «Visitor 2». */
export function anonymousName(taken: Iterable<string>): string {
  const used = new Set([...taken].map((n) => n.trim().toLowerCase()));
  const free = NAMES.filter((n) => !used.has(n.toLowerCase()));
  if (free.length) return free[Math.floor(Math.random() * free.length)];
  for (let i = 2; ; i++) {
    for (const n of NAMES) if (!used.has(`${n} ${i}`.toLowerCase())) return `${n} ${i}`;
  }
}
