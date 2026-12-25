import assert from "node:assert/strict";
import test from "node:test";
import { GameMap } from "../src/map/gameMap.ts";
import { Terrain } from "../src/map/terrain.ts";
import { useContours } from "../src/render/mapRenderer.ts";
import { elevationLines } from "../src/render/contours.ts";
import { separateTerrain } from "../src/render/terrainColors.ts";

test("normal zoom on Full HD and high zoom on 4K both use vector shores", () => {
  assert.equal(useContours(1920,1080,1), false);
  assert.equal(useContours(1920,1080,1.75), true);
  assert.equal(useContours(1920,1080,4), true);
  assert.equal(useContours(3840,2160,4), true);
  assert.equal(useContours(3840,2160,48), true);
});

test("water cannot muddy land samples or leak into river banks", () => {
  const map = new GameMap({ name:"Coast", image:"", projection:"patterson", width:3, height:1,
    latTop:80, latBottom:0 }, Uint8Array.of(Terrain.Ocean, Terrain.Plains, Terrain.River), new Int16Array(3));
  const source = Uint8ClampedArray.of(0,0,220,255, 80,154,90,255, 64,128,255,255);
  const land = new Uint8ClampedArray(12);
  const water = new Uint8ClampedArray(12);
  separateTerrain(map, source, land, water);
  assert.deepEqual(water.slice(0,4),source.slice(0,4));
  assert.deepEqual(land.slice(4,8),source.slice(4,8));
  const before = land.slice();
  source.set([250,100,150,255],0);
  source.set([240,255,50,255],8);
  separateTerrain(map, source, land, water);
  assert.deepEqual(land, before);
  const beforeWater = water.slice();
  source.set([250,120,90,255],4);
  separateTerrain(map, source, land, water);
  assert.deepEqual(water, beforeWater);
});

test("height contours cross a slope at fractional map coordinates and skip sea cliffs", t => {
  const points: number[][] = [];
  class Path {
    moveTo(x:number,y:number) { points.push([x,y]); }
    lineTo(x:number,y:number) { points.push([x,y]); }
  }
  const original = Object.getOwnPropertyDescriptor(globalThis, "Path2D");
  Object.defineProperty(globalThis, "Path2D", { value: Path, configurable: true });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "Path2D", original);
    else Reflect.deleteProperty(globalThis, "Path2D");
  });
  const bounds = { left:1, top:1, right:2, bottom:2 };
  elevationLines(bounds, x => x ? 800 : 0, 300);
  assert.equal(points.length, 8);
  for (const [x,y] of points) {
    assert.ok(x === 0.875 || x === 1.25);
    assert.ok(y >= 0.5 && y <= 1.5);
  }
  points.length = 0;
  elevationLines(bounds, x => x ? 800 : -1, 300);
  assert.deepEqual(points, []);
});
