import { createRng, type Rng } from "../game/random.ts";
import { Terrain } from "./terrain.ts";

export const ATLAS_WIDTH = 1500;
export const ATLAS_HEIGHT = 833;

/** Smooth random field. Every octave meets itself across the date line. */
function layer(rng: Rng, cells: number) {
  const grid = Float32Array.from({ length: cells * cells }, () => 2 * rng.next() - 1);
  return (u: number, v: number): number => {
    const x = (u + 1) * cells;
    const y = (v + 1) * cells;
    const ix = Math.floor(x), iy = Math.floor(y);
    const x0 = ix % cells, x1 = (ix + 1) % cells;
    const y0 = (iy % cells) * cells, y1 = ((iy + 1) % cells) * cells;
    const tx = x - ix, ty = y - iy;
    const fx = tx * tx * (3 - 2 * tx), fy = ty * ty * (3 - 2 * ty);
    const a = grid[y0 + x0] * (1 - fx) + grid[y0 + x1] * fx;
    const b = grid[y1 + x0] * (1 - fx) + grid[y1 + x1] * fx;
    return a * (1 - fy) + b * fy;
  };
}

/** Build one cylindrical world. The save stores the atlas version and seed in its map ID. */
export function generateAtlas(seed: number) {
  const rng = createRng(seed);
  const width = ATLAS_WIDTH, height = ATLAS_HEIGHT;
  const n = width * height;
  const [west, south, main, shelf, bays, islands, coast, detail, ridges, folds] =
    [9, 9, 5, 10, 21, 46, 112, 345, 8, 35].map((k) => layer(rng, k));
  const relief = new Float32Array(n);
  const peaks = new Float32Array(n);
  const distribution = new Uint32Array(4096);
  for (let y = 0; y < height; y++) {
    const v = y / width;
    const pole = Math.max(0, Math.abs(2 * y / height - 1) - 0.82) * 7;
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const u = x / width;
      const a = u + 0.045 * west(u, v) + 0.011 * folds(u, v);
      const b = v + 0.045 * south(u, v) + 0.011 * islands(u, v);
      const rock = folds(a, b);
      const score = main(a, b) + 0.51 * shelf(a, b) + 0.29 * bays(a, b)
        + 0.145 * islands(a, b) + 0.08 * coast(u, v) + 0.045 * detail(u, v) - pole;
      relief[i] = score;
      distribution[Math.max(0, Math.floor(score * 512) + 2048)]++;
      const ridge = Math.max(0, 1 - Math.abs(ridges(a, b) + rock * 0.18) * 3.4);
      peaks[i] = ridge * ridge * (0.7 + 0.3 * rock);
    }
  }
  // Choose sea level from this world's height distribution so every seed has enough land.
  let level = 0, flooded = 0;
  while (flooded < n * 0.674) flooded += distribution[level++];
  const sea = (level - 2048) / 512;
  const elevation = new Int16Array(n);
  const terrain = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const d = relief[i] - sea;
    if (d <= 0) {
      elevation[i] = Math.max(-6600, 5200 * d);
      terrain[i] = d > -0.072 ? Terrain.ShallowWater : Terrain.Ocean;
    } else {
      const h = 1 + 930 * d + 4900 * peaks[i] * Math.min(1, 3 * d);
      elevation[i] = h;
      const latitude = Math.abs(2 * Math.floor(i / width) / height - 1);
      terrain[i] = latitude > 0.89 ? Terrain.Ice : h >= 2000 ? Terrain.Mountains :
        latitude > 0.79 ? Terrain.Snow : h >= 700 ? Terrain.Highlands : Terrain.Plains;
    }
  }
  rivers(terrain, elevation, width);
  return { terrain, elevation };
}

/** Flood inland from the coast in order of spill height. A depression drains through
 * its lowest pass. Accumulate runoff in reverse order to form unbroken tributaries. */
function rivers(terrain: Uint8Array, elevation: Int16Array, width: number): void {
  const n = terrain.length;
  const outlet = new Int32Array(n).fill(-1);
  const order = new Int32Array(n);
  const flow = new Uint32Array(n);
  const buckets: number[][] = [];
  let count = 0;
  const visit = (i: number, from: number, level: number): void => {
    if (terrain[i] < Terrain.Plains || outlet[i] !== -1) return;
    outlet[i] = from;
    const spill = Math.max(level, elevation[i]);
    (buckets[spill] ??= []).push(i);
  };
  const expand = (i: number, level: number): void => {
    const x = i % width;
    visit(x ? i - 1 : i + width - 1, i, level);
    visit(x + 1 < width ? i + 1 : i + 1 - width, i, level);
    if (i >= width) visit(i - width, i, level);
    if (i + width < n) visit(i + width, i, level);
  };
  for (let i = 0; i < n; i++) if (terrain[i] < Terrain.Plains) expand(i, 0);
  for (let level = 0; level < buckets.length; level++) {
    const queue = buckets[level];
    if (!queue) continue;
    for (const i of queue) {
      order[count++] = i;
      expand(i, level);
    }
  }
  while (count) {
    const i = order[--count];
    flow[i]++;
    flow[outlet[i]] += flow[i];
    if (flow[i] > 1350) terrain[i] = Terrain.River;
  }
}
