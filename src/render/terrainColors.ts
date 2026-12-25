// Atlas tints, coastal shelves and shaded relief derived from the elevation grid.
//
// - Each land terrain has a colour ramp that gets lighter with height
//   (green plains → tan highlands → white mountains).
// - A soft hillshade (light from the north-west) makes slopes read as relief.
// - Land touching water gets a light sandy outline.
// - Water gets darker the deeper it is, and lighter near the coast.
// - Rivers are a flat, bright blue line so they stand out on any land. Land along a river
//   gets no sandy outline (only sea and lake coasts do), so the river stays 1 pixel thin.
//
// This only affects what you see. Game logic reads the terrain grid, not these colours.

import { Terrain } from "../map/terrain.ts";
import type { GameMap } from "../map/gameMap.ts";

type RGB = [number, number, number];

interface Ramp {
  /** Elevation (metres) where the ramp starts and ends; heights outside are clamped. */
  from: number;
  to: number;
  low: RGB;
  high: RGB;
}

const LAND_RAMPS: Partial<Record<Terrain, Ramp>> = {
  [Terrain.Plains]: { from: 0, to: 700, low: [117, 157, 124], high: [177, 190, 142] },
  [Terrain.Highlands]: { from: 700, to: 2000, low: [178, 173, 137], high: [174, 162, 143] },
  [Terrain.Mountains]: { from: 2000, to: 5500, low: [144, 141, 145], high: [249, 245, 230] },
  [Terrain.Ice]: { from: 0, to: 4000, low: [190, 207, 207], high: [240, 241, 237] },
  [Terrain.Snow]: { from: 0, to: 1500, low: [184, 190, 174], high: [229, 228, 209] },
};

const SEA_SHALLOW: RGB = [38, 104, 117];
const SEA_DEEP: RGB = [14, 44, 65];
/** Depth (metres) at which the sea reaches its darkest colour. */
const SEA_DEEPEST = 5000;
/** Colour Shallow-water pixels are blended towards: more right next to land, less further out. */
const COASTAL_WATER: RGB = [151, 201, 181];
const COASTAL_WATER_NEXT_TO_LAND = 0.58;
const COASTAL_WATER_FURTHER = 0.18;
/** Rivers: a bit brighter and bluer than coastal water, so they read clearly on green, tan and white land. */
const RIVER: RGB = [66, 133, 155];

/** Light outline on land next to water. */
const SHORE: RGB = [243, 225, 170];
const SHORE_MIX = 0.31;

/** How strong the hillshade is (0 = off). */
const HILLSHADE_STRENGTH = 0.84;
/**
 * Height difference (metres) between neighbouring pixels that counts as a 45° slope, on a
 * 1500-px-wide world map. Smaller = more dramatic. On a wider map a pixel covers less
 * ground, so neighbours differ less in height; the relief is scaled to look the same.
 */
const HILLSHADE_RELIEF = 1540;
const HILLSHADE_TUNED_AT_WIDTH = 1500;
// Light from the north-west, a bit above the horizon (x right, y down, z up).
const LIGHT = normalize([-1, -1, 1.2]);

function normalize(v: RGB): RGB {
  const len = Math.hypot(...v);
  return [v[0] / len, v[1] / len, v[2] / len];
}

function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function clamp01(t: number): number {
  return Math.min(1, Math.max(0, t));
}

/**
 * Independent colour plates for the vector shore mask. A bilinear sample on
 * either side of the coastline now sees colours from that side alone. Extend
 * sand and coastal water beneath the opposite plate by one texel or more.
 */
export function separateTerrain(map: GameMap, source: Uint8ClampedArray, land: Uint8ClampedArray, water: Uint8ClampedArray): void {
  const terrain = map.terrain;
  for (let i = 0; i < terrain.length; i++) {
    const sea = terrain[i] <= Terrain.ShallowWater;
    const river = terrain[i] === Terrain.River;
    const n = 4*i;
    land[n] = sea || river ? 180 : source[n];
    land[n+1] = sea || river ? 182 : source[n+1];
    land[n+2] = sea || river ? 145 : source[n+2];
    land[n+3] = 255;
    water[n] = sea ? source[n] : 95;
    water[n+1] = sea ? source[n+1] : 158;
    water[n+2] = sea ? source[n+2] : 152;
    water[n+3] = 255;
  }
}

/** Fills `out` (RGBA, one pixel per map pixel) with the shaded map. */
export function paintTerrain(map: GameMap, out: Uint8ClampedArray): void {
  const { width, height, terrain, elevation } = map;
  /** Sea or lake water (not rivers). */
  const water = (x: number, y: number): boolean => {
    const t = terrain[y * width + x];
    return t === Terrain.Ocean || t === Terrain.ShallowWater;
  };
  // Neighbour x across the left/right edge on a wrapping map; clamped at the edge otherwise.
  const nx = (x: number): number => (map.wraps ? map.wrapX(x) : Math.min(width - 1, Math.max(0, x)));
  const landHeight = (x: number, y: number): number => Math.max(0, elevation[y * width + x]);
  const relief = (HILLSHADE_RELIEF * HILLSHADE_TUNED_AT_WIDTH) / width;

  for (let y = 0; y < height; y++) {
    const up = Math.max(0, y - 1);
    const down = Math.min(height - 1, y + 1);
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const t = terrain[i];
      const h = elevation[i];
      const left = nx(x - 1);
      const right = nx(x + 1);
      let color: RGB;

      const ramp = LAND_RAMPS[t as Terrain];
      if (t === Terrain.River) {
        color = RIVER;
      } else if (ramp) {
        color = mix(ramp.low, ramp.high, clamp01((h - ramp.from) / (ramp.to - ramp.from)));

        // Hillshade: compare the surface's slope with the light direction. Flat ground = 1.
        const dx = (landHeight(right, y) - landHeight(left, y)) / (2 * relief);
        const dy = (landHeight(x, down) - landHeight(x, up)) / (2 * relief);
        const normal = normalize([-dx, -dy, 1]);
        const lit = (normal[0] * LIGHT[0] + normal[1] * LIGHT[1] + normal[2] * LIGHT[2]) / LIGHT[2];
        const shade = Math.min(1.28, Math.max(0.53, 1 + HILLSHADE_STRENGTH * (lit - 1)));
        // Cooler valleys and warm, sunlit ridges.
        color = [color[0] * shade, color[1] * shade, color[2] * (0.7 * shade + 0.3)];

        if (water(left, y) || water(right, y) || water(x, up) || water(x, down)) {
          color = mix(color, SHORE, SHORE_MIX);
        }
      } else {
        color = mix(SEA_SHALLOW, SEA_DEEP, Math.sqrt(clamp01(-h / SEA_DEEPEST)));
        if (t === Terrain.ShallowWater) {
          const nextToLand = !water(left, y) || !water(right, y) || !water(x, up) || !water(x, down);
          color = mix(color, COASTAL_WATER, nextToLand ? COASTAL_WATER_NEXT_TO_LAND : COASTAL_WATER_FURTHER);
        }
      }

      // Fixed, very light paper grain. Never consume simulation randomness.
      const hash = Math.imul(i ^ (i >>> 11), 0x57ad5b1d);
      const grain = ((hash ^ (hash >>> 13)) & 7) - 3.5;
      out[i * 4] = color[0] + grain;
      out[i * 4 + 1] = color[1] + grain;
      out[i * 4 + 2] = color[2] + grain;
      out[i * 4 + 3] = 255;
    }
  }
}
