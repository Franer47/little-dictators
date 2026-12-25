// A settlement counts people already in the national census. Migration moves them
// between rural land and places of work, never creating extra residents.
import type { NationLive } from "./world.ts";
import type { GameMap } from "../map/gameMap.ts";
import { Terrain } from "../map/terrain.ts";

export interface Settlement {
  name: string;
  at: number;
  residents: number;
}

// A place of work can attract households. Nearby schools and temples help a town
// grow, but never found one by themselves.
const attraction: Record<string, number> = {
  farm: 0.5, market: 1.3, port: 1.6, workshop: 1.8, mine: 1.5, school: 0.4, temple: 0.25,
};

const roots = ["Alder", "Cal", "Dun", "Arden", "Raven", "Bel", "Lor", "Kern", "Elden", "Varen", "Holm", "Ros", "Tarn", "Sel", "Haven", "Meren"];
const endings = ["wick", "ford", "mere", "fell", "haven", "bridge", "field", "ton", "bury", "wald", "dale", "hall", "mont", "mark", "holm", "gate"];

function townName(at: number, seed: number, towns: Settlement[]): string {
  const key = Math.imul(at ^ seed, 0x9e3779b9) >>> 16;
  const base = roots[key % roots.length] + endings[(key >> 8) % endings.length];
  let name = base;
  for (let i = 2; towns.some((town) => town.name === name); i++) name = base + " " + i;
  return name;
}

export const urbanPopulation = (l: NationLive): number =>
  l.towns?.reduce((sum, town) => sum + town.residents, 0) ?? 0;

/** Shared workshops and local customers lift output in proportion to the urban share. */
export const urbanProductivity = (l: NationLive): number =>
  l.population > 0 ? 0.3 * Math.min(1, urbanPopulation(l) / l.population) : 0;

/** One annual migration wave per nation. Return a newly founded town for the news feed. */
export function settle(l: NationLive, map: GameMap, seed: number): Settlement | undefined {
  if (!l.sites.length && !l.towns?.length) return;
  const towns = (l.towns ??= []);
  const jobs = towns.map(() => 0);
  const radius = Math.max(1, 14 * map.width / 2000);
  let candidate: NationLive["sites"][number] | undefined;
  let best = 0;
  for (const site of l.sites) {
    const weight = attraction[site.id] ?? 0;
    if (!weight || map.terrain[site.at] === Terrain.River) continue;
    let nearest = -1;
    let distance = radius * radius;
    const x = site.at % map.width;
    const y = Math.floor(site.at / map.width);
    for (let i = 0; i < towns.length; i++) {
      const at = towns[i].at;
      const dx = Math.abs(at % map.width - x);
      const wx = map.wraps ? Math.min(dx, map.width - dx) : dx;
      const dy = Math.floor(at / map.width) - y;
      const d = wx * wx + dy * dy;
      if (d <= distance) {
        distance = d;
        nearest = i;
      }
    }
    if (nearest >= 0) jobs[nearest] += weight;
    else if (weight >= 0.5 && weight > best) {
      candidate = site;
      best = weight;
    }
  }

  // Growth draws from existing households. Space for new centres depends on the
  // workforce. Older towns survive a population shock and can later recover.
  let founded: Settlement | undefined;
  if (candidate && l.population >= 2_000 + towns.length * 25_000) {
    founded = { name: townName(candidate.at, seed, towns), at: candidate.at, residents: 0 };
    towns.push(founded);
    jobs.push(best);
  }
  const total = jobs.reduce((sum, n) => sum + n, 0);
  const urbanShare = Math.min(0.45, Math.log1p(total) * (0.045 + l.development / 2000));
  // A lone workshop cannot absorb millions of people. A larger labour pool and
  // higher development support more households around the same infrastructure.
  const capacity = 9_000 * Math.sqrt(l.population / 200_000) * (1 + l.development / 100);
  const urbanTarget = Math.min(l.population * urbanShare, total * capacity);
  for (let i = 0; i < towns.length; i++) {
    const target = total ? urbanTarget * jobs[i] / total : 0;
    const town = towns[i];
    town.residents += (target - town.residents) * 0.2;
  }
  l.towns = towns.filter((town, i) => jobs[i] > 0 || town.residents >= 10);
  return founded;
}

/** Town residents follow their location exactly. Remaining people follow rural area. */
export function transferResidents(from: NationLive, to: NationLive, taken: Set<number>, share: number): number {
  if (!from.towns?.length) return from.population * share;
  let people = Math.max(0, from.population - urbanPopulation(from)) * share;
  from.towns = from.towns.filter((town) => {
    if (!taken.has(town.at)) return true;
    (to.towns ??= []).push(town);
    people += town.residents;
    return false;
  });
  return Math.min(from.population, people);
}
