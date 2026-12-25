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
import { fightWars, makePeace, peaceTerms } from "../src/sim/war.ts";
import { advanceWave, approach } from "../src/sim/occupation.ts";
import { findFronts } from "../src/sim/fronts.ts";
import type { Nation } from "../src/game/nation.ts";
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

function position(owner: (x: number, y: number) => number, player = 1) {
  const w = neighbours();
  const { map, territory } = w.opts;
  const owners = Uint16Array.from(map.terrain, (_, i) => owner(i % map.width, Math.floor(i / map.width)));
  for (let i = 0; i < owners.length; i++) if (!owners[i]) map.terrain[i] = Terrain.Ocean;
  territory.areas.fill(1);
  territory.restore(owners, [1, 2].map((id) => {
    const i = owners.indexOf(id);
    w.opts.nations.push({ nation: { name: "Country " + id } as Nation, mine: player === id, color: "#ffff00" });
    return { start: [i % map.width, Math.floor(i / map.width)], targetArea: 1, rolledArea: 1 };
  }));
  return w;
}

function wave(w: World, edge = 0.5): number[] {
  return advanceWave(w, w.wars[0], 1, 2, edge, approach(w, 1, 2)!);
}

test("the war marker follows an allied participant's actual breach and reports only this war's gains", () => {
  const w = position(x => x < 20 ? 1 : 2, 1);
  const { map, territory } = w.opts;
  fightWars(w);
  const battle = w.battles[0];
  assert.equal(battle.warId, w.wars[0].id);
  assert.ok(battle.area > 0);
  assert.equal(battle.area, territory.holding(1)!.area - 400);
  // The nominal leader has no shared border with the defender.
  w.wars[0].attackers.unshift(3);
  const [mark] = findFronts(map, territory, w).wars;
  assert.equal(mark.attacker, 1);
  assert.ok(mark.mine);
  assert.equal(mark.y * map.width + mark.x, battle.at);
});

test("a war across a strait can be located on the target shore before a land front exists", () => {
  const w = position(x => x < 15 ? 1 : x >= 20 ? 2 : 0, 1);
  const { map, territory } = w.opts;
  w.battles = [{ warId: w.wars[0].id, a: 1, d: 2, area: 0, at: 420, lostA: 1, lostD: 1, winner: 0, edge: 0 }];
  const fronts = findFronts(map, territory, w);
  assert.equal(fronts.byPair.size, 0);
  assert.equal(fronts.wars[0].x, 20);
  assert.equal(fronts.wars[0].y, 10);
});

test("a straight front grows in connected bands independent of saved holding order", () => {
  const w = position(x => x < 20 ? 1 : 2);
  const order = wave(w);
  assert.equal(order.length, 10);
  assert.ok(order.every(i => i % 40 === 20));
  assert.ok(order.every((i, k) => !k || order.slice(0, k).some(j => Math.abs(i - j) === 40)));
  w.opts.territory.holding(2)!.pixels.reverse();
  assert.deepEqual(wave(w), order);
  for (let turn = 0; turn < 10; turn++) {
    const pixels = wave(w);
    w.transferLand(pixels, 1);
    const widths = Array.from({ length: 20 }, (_, y) => w.opts.territory.owner.slice(y * 40, y * 40 + 40).indexOf(2));
    assert.ok(Math.max(...widths) - Math.min(...widths) <= 2, widths.join(","));
  }
});

test("war goals choose the breach without carving a tunnel, and pockets fill first", () => {
  const w = position(x => x < 20 ? 1 : 2);
  const goal = 40 * 4 + 20;
  w.paint[goal + 14] = 1;
  assert.equal(wave(w, 0.5)[0], goal);
  w.paint.fill(1, goal, goal + 20);
  const taken = wave(w, 0.8);
  assert.equal(taken[0], goal);
  assert.ok(taken.every(i => i % 40 <= 21));
  const pocket = position((x, y) => x === 4 && y === 4 || x >= 20 ? 2 : 1);
  assert.equal(wave(pocket)[0], 164);
});

test("tiny fortified mountain holdings resist a rush, but accumulated pressure can take a pass", () => {
  const w = position((x, y) => x === 20 && y === 10 ? 2 : 1, 2);
  const pass = 420;
  w.paint[pass] = 2;
  w.opts.map.terrain[pass] = Terrain.Mountains;
  for (let month = 0; month < 10; month++) assert.deepEqual(wave(w, 1), []);
  assert.deepEqual(wave(w, 1), [pass]);
  const flat = position((x, y) => x === 20 && y === 10 ? 2 : 1);
  assert.deepEqual(wave(flat, 1), []);
  assert.deepEqual(wave(flat, 1), [pass]);
});

test("one beachhead opens across short straits, unreachable forces cannot hurt or annex an island", () => {
  const w = position(x => x < 15 ? 1 : x >= 20 ? 2 : 0);
  const landing = wave(w, 1);
  assert.equal(landing.length, 1);
  assert.equal(landing[0] % 40, 20);
  w.transferLand(landing, 1);
  assert.equal(approach(w, 1, 2)?.crossing, false);
  assert.ok(wave(w, 1).every(i => Math.abs(Math.floor(i / 40) - Math.floor(landing[0] / 40)) <= 2));
  const remote = position(x => x < 24 ? 1 : x > 37 ? 2 : 0);
  assert.equal(approach(remote, 1, 2), undefined);
  fightWars(remote);
  assert.equal(remote.battles.length, 0);
  assert.equal(remote.wars[0].score, 0);
  remote.wars[0].score = 100;
  assert.notEqual(peaceTerms(remote, remote.wars[0]).kind, "annex");
  remote.opts.map.meta.wrapX = true;
  assert.ok(wave(remote).every(i => i % 40 === 39));
});

test("peace hands over only connected land in frontier order, with sites, painted goals and people", () => {
  const w = position(x => x < 30 ? 1 : x < 33 || x === 39 ? 2 : 0);
  const war = w.wars[0];
  war.score = 95;
  w.live[1].sites.push({ id: "farm", at: 32 });
  w.live[1].buildings.farm = 1;
  w.paint[32] = 1;
  const before = w.live[0].population + w.live[1].population;
  const terms = peaceTerms(w, war);
  assert.equal(terms.partial, true);
  assert.equal(terms.km, 60);
  assert.equal(w.opts.territory.owner[32], 2);
  makePeace(w, war);
  const changed = w.takeChanged();
  assert.equal(changed.length, 60);
  assert.ok(changed.every((i, index) => i % 40 === 30 + Math.floor(index / 20)));
  assert.equal(w.live[0].buildings.farm, 1);
  assert.equal(w.live[0].population + w.live[1].population, before);
  assert.equal(w.paint[32], 0);
  assert.equal(w.opts.territory.owner[39], 2);
  assert.equal(w.opts.territory.holding(2)?.area, 20);
});
