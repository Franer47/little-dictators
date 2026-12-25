import test from "node:test";
import assert from "node:assert/strict";
import type { Territory } from "../src/game/territory.ts";
import { TerritoryLayer } from "../src/render/territoryLayer.ts";
import type { Nation } from "../src/game/nation.ts";
import { GameMap } from "../src/map/gameMap.ts";
import { Terrain } from "../src/map/terrain.ts";
import { mapDisplay } from "../src/render/mapDisplay.ts";
import { LabelLayer } from "../src/render/labelLayer.ts";
import { paintTerrain } from "../src/render/terrainColors.ts";
import { flagDesign, heraldry } from "../src/ui/heraldry.ts";

test("standards preserve the nation card heraldry across modes and map copies", t => {
  const initial = { ...mapDisplay };
  t.after(() => Object.assign(mapDisplay, initial));
  const fills: string[] = [], labels: string[] = [];
  class Path { constructor(readonly d: string) {} }
  const original = Object.getOwnPropertyDescriptor(globalThis, "Path2D");
  Object.defineProperty(globalThis, "Path2D", { value: Path, configurable: true });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "Path2D", original);
    else Reflect.deleteProperty(globalThis, "Path2D");
  });
  const ctx = new Proxy({
    measureText: (name: string) => ({ width: 8 * name.length }),
    fillText: (name: string) => labels.push(name),
    fill: (p?: Path) => { if (p) fills.push(p.d); },
  }, { get: (target, key) => Reflect.get(target, key) ?? (() => {}) }) as unknown as CanvasRenderingContext2D;
  const v = { scale: 4, dpr: 2, mapWidth: 400, copies: [0, 1], offsetX: 0, offsetY: 0, screenWidth: 2200, screenHeight: 1600 };
  const country = { nation: { results: { government: { sliceId: "monarchy" } } } as Nation, color: "#c59e3c", mine: true };
  const design = flagDesign(country.nation, country.color);
  const svg = heraldry(country.nation, country.color);
  assert.ok(svg.includes(design.division) && svg.includes(design.charge));
  const layer = new LabelLayer();
  const entry = { text: "West", country, spot: { x: 440, y: 93, angle: 0, length: 70, thickness: 48 } };
  layer.set([entry]);
  layer.obstacles = [{ x: 80, y: 186, width: 32, height: 32 }];
  layer.draw(ctx, v);
  assert.deepEqual(labels, ["WEST", "WEST"]);
  assert.deepEqual(layer.occupied.map(b => b.x), [80, 80, 880]);
  assert.ok(Math.abs(layer.occupied[1].y-186) > 35);
  assert.ok(fills.includes(design.division) && fills.includes(design.charge));
  labels.length = fills.length = 0;
  mapDisplay.names = false;
  layer.draw(ctx, v);
  assert.equal(labels.length, 0);
  assert.ok(fills.includes(design.charge));
  for (const mode of ["political","terrain"] as const) {
    mapDisplay.mode = mode;
    mapDisplay.names = true;
    labels.length = fills.length = 0;
    layer.draw(ctx, v);
    assert.equal(fills.length, 0);
    assert.equal(labels.length, 2);
  }
  mapDisplay.mode = "banners";
  layer.obstacles = [];
  layer.set([entry, { ...entry, country: { ...country, mine: false }, text: "East" }]);
  labels.length = 0;
  layer.draw(ctx, { ...v, scale: 0.5, copies: [0] });
  assert.deepEqual(labels, ["WEST"]);
});

test("distant borders switch on and off without changing owners or waiting for conquest", t => {
  let frame: Uint8ClampedArray;
  class Surface {
    getContext() {
      return {
        createImageData: (w: number,h: number) => ({ data: new Uint8ClampedArray(w*h*4) }),
        putImageData: (img: ImageData) => { frame = img.data.slice(); },
      };
    }
  }
  const original = Object.getOwnPropertyDescriptor(globalThis, "OffscreenCanvas");
  Object.defineProperty(globalThis, "OffscreenCanvas", { value: Surface, configurable: true });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "OffscreenCanvas", original);
    else Reflect.deleteProperty(globalThis, "OffscreenCanvas");
    mapDisplay.borders = true;
  });
  const meta = { name: "Land", image: "", projection: "patterson" as const, width: 6, height: 3, latTop: 60, latBottom: 0 };
  const m = new GameMap(meta, new Uint8Array(18).fill(Terrain.Plains), new Int16Array(18));
  const owner = Uint16Array.from({ length: 18 }, (_, i) => i % 6 < 3 ? 1 : 2);
  const before = owner.slice();
  const layer = new TerritoryLayer(m, { owner } as Territory);
  layer.setColor(1, "#a05d54");
  layer.setColor(2, "#6b7b9f");
  layer.reveal([...owner.keys()]);
  assert.ok(layer.flush());
  const borders = frame!.slice();
  assert.notEqual(borders[9*4], borders[10*4]);
  mapDisplay.borders = false;
  assert.ok(layer.flush());
  assert.equal(frame![9*4], frame![10*4]);
  mapDisplay.borders = true;
  assert.ok(layer.flush());
  assert.deepEqual(frame!, borders);
  assert.deepEqual(owner, before);
});

test("coastal shallows read lighter than the open ocean and relief is deterministic", () => {
  const meta = { name:"Sea", image:"", projection:"patterson" as const, width:4, height:1, latTop:60, latBottom:0 };
  const m = new GameMap(meta, Uint8Array.of(Terrain.Ocean, Terrain.ShallowWater, Terrain.Plains, Terrain.Mountains),
    Int16Array.of(-5000, -30, 300, 3500));
  const image = new Uint8ClampedArray(16);
  paintTerrain(m, image);
  assert.ok(image[5] > image[1] + 50);
  assert.notDeepEqual(image.slice(8,12), image.slice(12,16));
  const replay = new Uint8ClampedArray(16);
  paintTerrain(m, replay);
  assert.deepEqual(image, replay);
});
