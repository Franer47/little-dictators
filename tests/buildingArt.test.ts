import { strict as assert } from "node:assert";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { buildingArt } from "../src/render/buildingArt.ts";
import { layoutSites, WorldLayer, type BuildingMark } from "../src/render/worldLayer.ts";
import { mapDisplay } from "../src/render/mapDisplay.ts";
import type { MapView } from "../src/render/mapRenderer.ts";

const view = (zoom: number, dpr = 1): MapView => ({
  offsetX: 0, offsetY: 0, scale: zoom * dpr, dpr, copies: [0], mapWidth: 100,
  screenWidth: 800 * dpr, screenHeight: 600 * dpr,
});
const farm: BuildingMark = { id: "farm", x: 20, y: 20, nation: 1, mine: true, building: false };
const school: BuildingMark = { ...farm, id: "school", x: 21, building: true, progress: 0.5, monthsLeft: 6 };
const fort: BuildingMark = { ...farm, id: "fort", x: 47, mine: false, nation: 2 };

test("every building in the era has distinct self-contained art with a safe fallback", () => {
  const data = JSON.parse(readFileSync(new URL("../public/data/eras/1500-sim.json", import.meta.url), "utf8"));
  const ids = Object.keys(data.buildings).filter(key => key !== "about");
  const plates = new Set(ids.map(buildingArt));
  assert.equal(plates.size, ids.length);
  assert.equal(plates.has(buildingArt("unknown")), false);
  assert.equal(buildingArt("constructor"), buildingArt('"><script>'));
  for (const svg of plates) {
    assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'));
    assert.ok(svg.endsWith("</svg>"));
    assert.doesNotMatch(svg, /<script|href=|url\(|NaN|undefined/);
    assert.ok(new Set(svg.match(/#[\da-f]{6}/g)).size >= 5);
  }
});

test("medium zoom prioritises domestic construction, dense sites separate as the map grows", () => {
  const marks = [farm, school, fort];
  assert.equal(layoutSites(marks, view(2), []).length, 0);
  assert.deepEqual(layoutSites(marks, view(2.5), [])[0].marks, [school, farm]);
  assert.equal(layoutSites(marks, view(6), []).length, 2);
  assert.deepEqual(layoutSites(marks, view(6), []), layoutSites(marks, view(6, 2), []));
  const close = { ...view(50), offsetX: -930, offsetY: -950 };
  assert.equal(layoutSites(marks, close, []).length, 2);
  assert.equal(layoutSites([farm, { ...fort, x: farm.x }], view(8), [])[0].marks.length, 1);
});

test("a project behind a wonder shifts clear, keeps its anchor and respects wrapped map copies", () => {
  const wonder = { x: 129, y: 123, width: 110, height: 140 };
  const [g] = layoutSites([school], view(6), [wonder]);
  assert.equal(g.anchorX, 129);
  assert.equal(g.anchorY, 123);
  assert.ok(Math.abs(g.x - wonder.x) > 55 + g.radius || Math.abs(g.y - wonder.y) > 70 + g.radius);
  const copies = layoutSites([school], { ...view(6), copies: [-1, 0, 1] }, []);
  assert.deepEqual(copies.map(c => c.x), [129, 729]);
});

test("hover follows drawn clusters at high DPI and disappears with the layer", () => {
  const old = Object.getOwnPropertyDescriptor(globalThis, "Image");
  const enabled = mapDisplay.buildings;
  const arcs: number[][] = [];
  const ctx = new Proxy({ arc: (...coords: number[]) => arcs.push(coords) }, {
    get: (target, prop) => Reflect.get(target, prop) ?? (() => undefined),
  }) as unknown as CanvasRenderingContext2D;
  try {
    Object.defineProperty(globalThis, "Image", { configurable: true, value: class { complete = true; naturalWidth = 96; } });
    const layer = new WorldLayer(() => {}, "buildings");
    layer.buildings = [farm, school];
    layer.obstacles = [{ x: 129, y: 123, width: 110, height: 140 }];
    layer.draw(ctx, view(6, 2));
    const { x, y } = layer.obstacles[1];
    assert.deepEqual(layer.hitTest(x, y), [school, farm]);
    assert.equal(layer.hitTest(129, 123), null);
    assert.ok(arcs.some(a => a[4] - a[3] === Math.PI));
    mapDisplay.buildings = false;
    layer.draw(ctx, view(6, 2));
    assert.equal(layer.hitTest(x, y), null);
    assert.equal(layer.obstacles.length, 1);
  } finally {
    if (old) Object.defineProperty(globalThis, "Image", old);
    else Reflect.deleteProperty(globalThis, "Image");
    mapDisplay.buildings = enabled;
  }
});
