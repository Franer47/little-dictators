// Exercise the actual wheel data and a reduced world through every month of a campaign.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createRng } from "../src/game/random.ts";
import { rollNation } from "../src/game/roller.ts";
import { parseStatsData } from "../src/game/stats.ts";
import { Territory } from "../src/game/territory.ts";
import { loadWheelData } from "../src/game/wheels.ts";
import { GameMap } from "../src/map/gameMap.ts";
import { Terrain } from "../src/map/terrain.ts";
import { parseSimData } from "../src/sim/simData.ts";
import { World } from "../src/sim/world.ts";
import { urbanPopulation } from "../src/sim/settlements.ts";
import { goods } from "../src/sim/markets.ts";

const json = async (name: string) => JSON.parse(await readFile(`public/data/${name}.json`, "utf8"));
const original = globalThis.fetch;
globalThis.fetch = async (url) => new Response(await readFile("public" + url, "utf8"));
const wheels = await loadWheelData().finally(() => { globalThis.fetch = original; });
const stats = parseStatsData(await json(`eras/${wheels.era}-stats`), wheels, "founding");
const sim = parseSimData(await json(`eras/${wheels.era}-sim`));
const growth = (await json("placement")).growth;

test("the founding data offers 18 categories, six ability tiers and no doubled starting resources", () => {
  assert.equal(wheels.wheels.length, 18);
  assert.deepEqual(wheels.wheels.slice(-2).map(w => w.id), ["golden", "wonder"]);
  assert.deepEqual(wheels.wheels.find(w => w.id === "ability")!.slices.map(s => s.weight), [30,28,22,13,5,2]);
  assert.ok(wheels.wheels.find(w => w.id === "golden")!.slices.every(s => !s.effect?.multiply));
  const sample = rollNation(wheels, "earth", createRng(4831));
  assert.equal(sample.results.density.estimate?.rateText, "1.6 people/km²");
  assert.equal(sample.results.density.estimate?.text, "~114K people");
});

const dense = process.env.DENSE_WORLD === "1";
const years = dense ? 24 : 392;
const columns = dense ? 37 : 6;
const count = dense ? 370 : 24;
test(`${count} countries run ${years} years with a mid-campaign reload`, () => {
  const width = columns * 12, height = count / columns * 12;
  const map = new GameMap({ name: "Trial", image: "", projection: "miller", width, height,
    latTop: 40, latBottom: 20, wrapX: true }, new Uint8Array(width * height).fill(Terrain.Plains),
    new Int16Array(width * height));
  const initial = Array.from({ length: count }, (_, k) => ({
    start: [k % columns * 12 + 6, Math.floor(k / columns) * 12 + 6] as [number, number],
    rolledArea: 144000, targetArea: 144000,
  }));
  const nations = initial.map((_, i) => ({
    nation: rollNation(wheels, "trial", createRng(1700 + i)), mine: i === 0, color: "#557788",
  }));
  for (const { nation } of nations) {
    assert.equal(nation.record.spins.filter(s => s.wheelId === "wonder").length, 1);
    assert.equal(nation.results.wonder.chance, 1 / 6);
  }
  function create(owner: Uint16Array) {
    const territory = new Territory(map, growth);
    territory.areas.fill(1000);
    territory.restore(owner, initial);
    return new World({ map, territory, nations, stats, sim, seed: 888 });
  }
  let world = create(Uint16Array.from(map.terrain, (_, i) => 1 + Math.floor(i % width / 12) + Math.floor(i / width / 12) * columns));
  world.recompute();
  for (let i = 0; i < years * 12; i++) {
    if (i === years * 6) {
      const save = structuredClone(world.serialize());
      world = create(world.opts.territory.owner.slice());
      world.load(save);
    }
    world.tick();
    if (world.month !== 0) continue;
    assert.ok(world.live.some(l => l.alive));
    for (const good of goods) {
      const imbalance = world.markets.reduce((sum, m) => sum + m.goods[good].inbound - m.goods[good].outbound, 0);
      assert.ok(Math.abs(imbalance) < 1e-6, `Unmatched ${good} shipment in ${world.year}`);
    }
    let area = 0;
    world.live.forEach((l, k) => {
      const holding = world.opts.territory.holding(k+1)!;
      area += holding.pixels.length;
      assert.equal(l.alive, holding.pixels.length > 0);
      assert.ok(urbanPopulation(l) <= l.population + 0.001);
      for (const town of l.towns ?? []) assert.equal(world.opts.territory.owner[town.at], k+1);
      if (!l.alive) return;
      assert.ok(Number.isFinite(l.population) && l.population >= 0 && Number.isFinite(l.treasury));
      assert.ok(Number.isFinite(world.strength(k+1)));
      for (const site of [...l.sites, ...l.building]) assert.equal(world.opts.territory.owner[site.at], k+1);
      assert.equal(Object.values(l.buildings).reduce((a,b) => a+b, 0), l.sites.length);
    });
    assert.equal(area, width * height);
  }
  assert.equal(world.year, sim.clock.startYear + years);
  assert.equal(world.month, 0);
});
