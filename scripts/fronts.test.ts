// Run with npx tsx --test scripts/fronts.test.ts. Two neighbours share a flat border.
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { startingDivisions } from "../src/game/army.ts";
import type { StatSheet, StatsData } from "../src/game/stats.ts";
import { Territory } from "../src/game/territory.ts";
import { GameMap } from "../src/map/gameMap.ts";
import { Terrain } from "../src/map/terrain.ts";
import { fieldStrength, frontPower, organizeArmies } from "../src/sim/armies.ts";
import { parseSimData } from "../src/sim/simData.ts";
import { fightWars } from "../src/sim/war.ts";
import { World } from "../src/sim/world.ts";

const data = (name: string) => JSON.parse(readFileSync(new URL(`../public/data/${name}.json`, import.meta.url), "utf8"));
const sim = parseSimData(data("eras/1500-sim"));
const rules = data("eras/1500-stats").divisions;

function neighbours() {
  const width = 40;
  const height = 20;
  const meta = { name: "Border", image: "", width, height, projection: "miller" as const, latTop: 25, latBottom: 20 };
  const map = new GameMap(meta, new Uint8Array(width * height).fill(Terrain.Plains), new Int16Array(width * height));
  const territory = new Territory(map, data("placement").growth);
  const owners = Uint16Array.from(map.terrain, (_, i) => i % width < width / 2 ? 1 : 2);
  territory.restore(owners, [5, 35].map((x) => ({ start: [x, 10], rolledArea: 1, targetArea: 1 })));
  const w = new World({ map, territory, sim, seed: 42, nations: [], stats: { divisions: rules } as StatsData });
  w.wars.push({ id: 1, name: "Border war", attackers: [1], defenders: [2], score: 0, months: 0 });
  for (const population of [2_000_000, 200_000]) {
    // The same half percent of each population serves in the field.
    const baseArmy = population / 200;
    w.live.push({
      alive: true, population, treasury: 10, development: 50, buildings: {}, building: [], sites: [],
      divisions: startingDivisions(baseArmy, rules), tributes: [], thinkMonth: 0,
    });
    w.sheets.push({ baseArmy, stats: {
      armyQuality: { value: 50 }, stability: { value: 50 }, popularity: { value: 50 }, defence: { value: 20 },
    } } as StatSheet);
  }
  organizeArmies(w, 1);
  organizeArmies(w, 2);
  return w;
}

test("small nations can field the headcount they can actually afford", () => {
  for (const n of [0, 2, 59, 130, 199, 201, 399, 699, 1201, 18000]) {
    const divisions = startingDivisions(n + 0.9, rules);
    assert.equal(divisions.reduce((sum, unit) => sum + unit.troops, 0), n);
    assert.ok(divisions.every((unit) => unit.troops >= 1 && unit.troops <= rules.size));
  }
});

test("superior numbers still help without giving ten times the power", () => {
  const w = neighbours();
  const ratio = w.strength(1) / w.strength(2);
  assert.ok(ratio > 2 && ratio < 3, `ratio was ${ratio}`);
  fightWars(w);
  assert.ok(w.wars[0].score > 0);
  assert.ok(w.opts.territory.holding(1)!.pixels.length > 400);
});

test("a smaller professional force can hold its ground and earn war score", () => {
  const w = neighbours();
  const defenders = w.sheets[1].stats;
  defenders.armyQuality.value = 85;
  defenders.popularity.value = defenders.stability.value = 80;
  organizeArmies(w, 1);
  organizeArmies(w, 2);
  const before = fieldStrength(w, 1);
  for (let i = 0; i < 6; i++) fightWars(w);
  assert.ok(w.wars[0].score < 0);
  assert.equal(w.opts.territory.holding(2)!.pixels.length, 400);
  assert.ok(fieldStrength(w, 1).morale < before.morale);
  assert.ok(w.battles[0].lostA / 10000 > w.battles[0].lostD / 1000);
});

test("army splitting and training reserves cannot create attack power", () => {
  const w = neighbours();
  const attacker = w.live[0];
  const original = frontPower(w, 1, 2);
  assert.ok(original.attack > 0);
  for (const d of attacker.divisions) d.army = 1;
  attacker.armies = [attacker.armies![0]];
  attacker.divisions.push({ troops: 100_000, training: 2 });
  assert.ok(Math.abs(original.attack - frontPower(w, 1, 2).attack) < 1e-8);
  assert.ok(Math.abs(original.attack - w.strength(1)) < 1e-8);
  attacker.treasury = -10;
  assert.equal(fieldStrength(w, 1).morale, 35);
  assert.ok(w.strength(1) < original.attack);
});

test("two entrenched sides cannot farm war score or take land", () => {
  const w = neighbours();
  for (const l of w.live) for (const a of l.armies!) a.stance = "defend";
  fightWars(w);
  assert.equal(w.wars[0].score, 0);
  assert.equal(w.battles.length, 0);
  assert.equal(w.takeChanged().length, 0);
});
