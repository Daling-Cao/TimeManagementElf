// 每一页配哪首诗、哪幅画：按季节分组，组内按日期轮换，同一天永远是同一页。
import { PAINTINGS, type Painting } from './paintings.ts';
import { POEMS, type Poem } from './poems.ts';

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

export function seasonOf(key: string): Season {
  const month = Number(key.slice(5, 7));
  if (month >= 3 && month <= 5) return 'spring';
  if (month >= 6 && month <= 8) return 'summer';
  if (month >= 9 && month <= 11) return 'autumn';
  return 'winter';
}

function dayNumber(key: string): number {
  const [y, m, d] = key.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

function pick<T extends { season: Season }>(list: readonly T[], key: string): T {
  const season = seasonOf(key);
  const group = list.filter((item) => item.season === season);
  return group[dayNumber(key) % group.length];
}

export const poemFor = (key: string): Poem => pick(POEMS, key);
export const paintingFor = (key: string): Painting => pick(PAINTINGS, key);
