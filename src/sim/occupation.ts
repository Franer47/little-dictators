// Plan a month's advance against a snapshot. Ownership changes once, in World.transferLand,
// after the order of the wave is known. The same order drives the on-screen reveal.
import type { GameMap } from "../map/gameMap.ts";
import { Terrain } from "../map/terrain.ts";
import { middleOf } from "./fronts.ts";
import type { War, World } from "./world.ts";

export interface Approach {
  line: number[];
  crossing: boolean;
}

// Most calls scan the interior of a holding. Avoid allocating coordinate pairs there.
function sides(map: GameMap, i: number, visit: (j: number) => void): void {
  const width = map.width;
  const x = i % width;
  if (x) visit(i - 1);
  else if (map.wraps) visit(i + width - 1);
  if (x + 1 < width) visit(i + 1);
  else if (map.wraps) visit(i - width + 1);
  if (i >= width) visit(i - width);
  if (i + width < map.terrain.length) visit(i + width);
}

/** Enemy cells with a shared edge, never just a corner. Inspect the smaller holding. */
function border(w: World, winner: number, loser: number): number[] {
  const { map, territory } = w.opts;
  const own = territory.holding(winner)?.pixels;
  const other = territory.holding(loser)?.pixels;
  if (!own?.length || !other?.length) return [];
  const line = new Set<number>();
  const fromOwn = own.length < other.length;
  let current = 0;
  const neighbour = (j: number) => {
    if (fromOwn ? territory.owner[j] === loser : territory.owner[j] === winner) {
      line.add(fromOwn ? j : current);
    }
  };
  for (current of fromOwn ? own : other) sides(map, current, neighbour);
  // Holdings are stored in capture order in play and row order after loading.
  return [...line].sort((a, b) => a - b);
}

/** With no land route, search outward over water for the nearest reachable shore.
 * Stop at that distance. Distant allies cannot deal damage or earn score by proxy. */
export function approach(w: World, winner: number, loser: number): Approach | undefined {
  const line = border(w, winner, loser);
  if (line.length) return { line, crossing: false };
  const { map, territory } = w.opts;
  const own = territory.holding(winner)?.pixels;
  const range = Math.round(w.sim.war.seaCrossing * territory.pixelScale);
  if (!range || !own?.length || !territory.holding(loser)?.pixels.length) return;
  const reached = new Set<number>();
  const shore = new Set<number>();
  const sea: number[] = [];
  const visit = (i: number) => {
    if (territory.owner[i] === loser) shore.add(i);
    else if ((map.terrain[i] === Terrain.Ocean || map.terrain[i] === Terrain.ShallowWater)
      && !territory.owner[i] && !reached.has(i)) {
      reached.add(i);
      sea.push(i);
    }
  };
  for (const i of own) sides(map, i, visit);
  let head = 0;
  for (let distance = 1; distance <= range && head < sea.length; distance++) {
    const end = sea.length;
    while (head < end) sides(map, sea[head++], visit);
    if (shore.size) return { line: [...shore].sort((a, b) => a - b), crossing: true };
  }
}

/** Surrender spreads inland. A separate island with no beachhead stays independent. */
export function surrenderWave(w: World, winner: number, loser: number): number[] {
  const { map, territory } = w.opts;
  const wave = border(w, winner, loser);
  const seen = new Set(wave);
  const add = (i: number) => {
    if (territory.owner[i] === loser && !seen.has(i)) {
      wave.push(i);
      seen.add(i);
    }
  };
  for (let k = 0; k < wave.length; k++) sides(map, wave[k], add);
  return wave;
}

/** Pay for each crossing or land step. Pressure carries over for hard passes but
 * cannot accumulate unused movement for a sudden breakthrough several rows deep. */
export function advanceWave(w: World, war: War, winner: number, loser: number, edge: number, front: Approach): number[] {
  const { map, territory } = w.opts;
  const { width } = map;
  const { owner, pixelScale } = territory;
  const { line, crossing } = front;
  const mine = w.mineId;
  const rules = w.sim.war;
  const price = (i: number) => (rules.conquestCost[map.terrain[i]] ?? 1)
    * (loser === mine && w.paint[i] === 2 ? rules.defendPaintCost : 1)
    * (crossing ? rules.seaCost : 1);
  const key = `${winner}-${loser}`;
  const progress = war.progress ??= {};
  delete progress[`${loser}-${winner}`];
  const size = territory.holding(loser)!.pixels.length;
  const strength = Math.max(line.length * rules.pushRate * pixelScale, rules.minPush * pixelScale ** 2);
  let budget = (progress[key] ?? 0) + Math.min(strength * edge, Math.max(0.75, size * rules.maxShare));
  const taken = new Set<number>();
  const depthLimit = Math.ceil(2 * pixelScale);
  const centre = middleOf(map, line);
  let focus = centre;
  const distance = (i: number, target: number) => {
    const dx = Math.abs(i % width - target % width);
    return (map.wraps ? Math.min(dx, width - dx) : dx) + Math.abs(Math.floor(i / width) - Math.floor(target / width));
  };
  // A goal behind the line guides the initial breach as well. Do not allow it
  // to bypass a ridge, create a disconnected claim or dictate a narrow tunnel.
  if (winner === mine) {
    let nearest = Infinity;
    for (const i of territory.holding(loser)!.pixels) {
      if (w.paint[i] !== 1) continue;
      const d = distance(i, centre);
      if (d < nearest || (d === nearest && i < focus)) { nearest = d; focus = i; }
    }
  }

  // Integer priorities in descending buckets. Only the eight cells around a
  // captured cell can change rank, so the rest of a long front never needs re-sorting.
  const pending = new Map<number, { rank: number; depth: number }>();
  const buckets = new Map<number, number[]>();
  let top = -Infinity;
  let bottom = Infinity;
  const offer = (i: number, depth: number) => {
    if (owner[i] !== loser || taken.has(i)) return;
    const previous = pending.get(i);
    depth = Math.min(depth, previous?.depth ?? Infinity);
    if (depth > depthLimit) return;
    let support = 0;
    let linked = false;
    let goal = winner === mine && w.paint[i] === 1 ? 10 : 0;
    const x = i % width;
    const y = Math.floor(i / width);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const p = map.normalize(x + dx, y + dy);
      if (!p) continue;
      const j = p[1] * width + p[0];
      const side = !dx || !dy;
      const occupied = taken.has(j);
      if (owner[j] === winner || occupied) support += side ? 6 : 2;
      if (side && occupied) linked = true;
      if (!goal && winner === mine && owner[j] === loser && w.paint[j] === 1) goal = 3;
    }
    // Close pockets, reinforce the flanks of a breakthrough and follow painted
    // objectives. A one-cell spearhead is less attractive than widening its base.
    const rank = support + (linked ? 8 : 0) + goal - 14 * depth - Math.round(4 * Math.log2(Math.max(1, price(i))));
    if (previous?.rank === rank && previous.depth === depth) return;
    pending.set(i, { rank, depth });
    if (!buckets.has(rank)) buckets.set(rank, []);
    buckets.get(rank)!.push(i);
    top = Math.max(rank, top);
    bottom = Math.min(rank, bottom);
  };
  // Ties start near the objective, or mid-front. Later ties favour the latest gain.
  for (const i of line.sort((a, b) => distance(b, focus) - distance(a, focus) || b - a)) offer(i, 1);
  let reserve = 0;
  while (top >= bottom) {
    const i = buckets.get(top)?.pop();
    if (i === undefined) { top--; continue; }
    const item = pending.get(i);
    if (item?.rank !== top) continue;
    pending.delete(i);
    const cost = price(i);
    if (cost > budget) {
      reserve = Math.max(reserve, cost);
      continue;
    }
    budget -= cost;
    taken.add(i);
    if (crossing) break; // a single beachhead this month, then a normal land front
    const x = i % width;
    const y = Math.floor(i / width);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const p = map.normalize(x + dx, y + dy);
      if (!p) continue;
      const j = p[1] * width + p[0];
      if (!dx || !dy || pending.has(j)) offer(j, item.depth + 1);
    }
  }
  progress[key] = Math.min(budget, taken.size ? 1 : reserve);
  return [...taken];
}
