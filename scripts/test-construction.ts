// Run with npx tsx scripts/test-construction.ts. A tiny two-state world uses production
// stat rules, construction, territory transfers, monthly ticks and the actual save format.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ProvincePlan } from "../src/sim/provinces.ts";
import type { Nation } from "../src/game/nation.ts";
import { parseStatsData } from "../src/game/stats.ts";
import { Territory } from "../src/game/territory.ts";
import { GameMap } from "../src/map/gameMap.ts";
import { Terrain } from "../src/map/terrain.ts";
import { parseSimData } from "../src/sim/simData.ts";
import { settle, urbanPopulation } from "../src/sim/settlements.ts";
import { siteBenefit, World } from "../src/sim/world.ts";
import { goods, setPolicy } from "../src/sim/markets.ts";
import { wonderIncome, type WonderId } from "../src/sim/wonders.ts";
import { branches, fields, learningRates } from "../src/sim/discoveries.ts";
import { discoveriesHtml } from "../src/ui/discoveries.ts";
import { ballot, considerReforms, updateEstates, vote } from "../src/sim/reforms.ts";

const data = (name: string) => JSON.parse(readFileSync(new URL(`../public/${name}.json`, import.meta.url), "utf8"));

function scenario() {
  const map = new GameMap({ ...data("maps/earth"), width: 6, height: 2, wrapX: false },
    new Uint8Array(12).fill(Terrain.Plains), new Int16Array(12));
  const territory = new Territory(map, data("data/placement").growth);
  territory.areas.fill(2_000);
  territory.restore(Uint16Array.from([1, 1, 1, 2, 2, 2, 1, 1, 1, 2, 2, 2]), [0, 5].map(x => ({
    start: [x, 0], rolledArea: 12_000, targetArea: 12_000,
  })));
  const wheels = { ...data("data/eras/1500"), numberSuffixes: data("data/wheels").numberSuffixes };
  const stats = parseStatsData(data("data/eras/1500-stats"), wheels, "test");
  const sim = parseSimData(data("data/eras/1500-sim"));
  const nations = ["West", "East"].map((name, i) => ({
    nation: {
      name,
      results: {
        land: { estimate: { value: 12_000 } },
        density: { estimate: { value: 200_000 } },
        wealth: { estimate: { value: 300_000_000 } },
      },
      record: { spins: [], seed: i, chart: { x: 0, y: 0 } },
    } as unknown as Nation, color: "#aaaaaa", mine: !i,
  }));
  const w = new World({ map, territory, nations, stats, sim, seed: 123 });
  w.recompute();
  for (const country of w.live) country.thinkMonth = 0;
  return w;
}

function rollWonder(w: World, i: number, sliceId: WonderId) {
  w.nations[i].nation.results.wonder = { sliceId } as Nation["results"][string];
  w.recompute();
}

test("Mega Factory trades with Clockwork Nation and gains or loses its boost with a captured mine", () => {
  const w = scenario();
  const before = w.markets[0].goods;
  assert.ok(w.markets.every(m => m.wonder === undefined));
  assert.equal(wonderIncome(w.markets[0]), 0);
  rollWonder(w, 0, "factory");
  rollWonder(w, 1, "clock");
  const { iron, tools, grain } = w.markets[0].goods;
  assert.equal(grain.need, before.grain.need * 1.2);
  assert.equal(iron.need, before.iron.need * 1.5);
  assert.equal(tools.made, iron.made * 2);
  assert.equal(w.markets[1].goods.tools.need, before.tools.need * 1.5);
  assert.ok(tools.outbound > 0);
  assert.equal(tools.outbound, w.markets[1].goods.tools.inbound);
  const income = wonderIncome(w.markets[0]);
  assert.ok(income > Math.round(12 * iron.made / iron.need));
  w.live[1].buildings.mine = 1;
  w.live[1].sites.push({ id: "mine", at: 3 });
  w.transferLand([3], 1);
  w.recompute();
  const m = w.markets[0];
  assert.equal(m.wonder?.boosted, true);
  assert.equal(m.goods.tools.made, m.goods.iron.made * 3);
  const restored = new World(w.opts);
  restored.load(structuredClone(w.serialize()));
  assert.deepEqual(restored.markets[0], m);
  w.transferLand([3], 2);
  w.recompute();
  assert.equal(w.markets[0].wonder?.boosted, false);
});

test("Clockwork speeds new projects for all nations and never rewrites ongoing projects", () => {
  const w = scenario();
  const workshop = w.buildingSpec("workshop")!;
  assert.equal(w.buildMonths(1, workshop), 12);
  for (const i of [0, 1]) {
    rollWonder(w, i, "clock");
    w.startBuilding(i + 1, workshop);
    w.live[i].buildings.workshop = 1;
    assert.equal(w.buildMonths(i + 1, workshop), 6);
    assert.equal(w.live[i].building[0].monthsLeft, 8);
  }
});

test("the Library accelerates every branch and the Volcano feeds more people at a stability cost", () => {
  const w = scenario();
  const [west, east] = w.sheets;
  const grain = w.markets[1].goods.grain.made;
  rollWonder(w, 0, "library");
  rollWonder(w, 1, "volcano");
  assert.ok(w.sheets[0].factors.adminCost.value > west.factors.adminCost.value);
  assert.equal(w.markets[1].goods.grain.made, grain * 1.6);
  assert.ok(w.sheets[1].stats.food.value > east.stats.food.value);
  assert.equal(w.sheets[1].stabilityParts.lasting, east.stabilityParts.lasting - 10);
  for (const sites of [0, 1]) {
    w.live[0].buildings.school = sites;
    w.live[1].buildings.farm = sites;
    w.recompute();
    const m = w.markets[0];
    const control = learningRates(w.live[0], { ...m, wonder: undefined }, false);
    const rates = learningRates(w.live[0], m, false);
    for (const field of fields) assert.equal(rates[field], control[field] * (sites ? 2 : 1.6));
    assert.equal(w.markets[1].wonder?.value, sites ? 100 : 60);
  }
});

test("the Wall and Harbour raise costs, while Sky Harbour revenue needs actual trade", () => {
  const w = scenario();
  const [west, east] = w.sheets;
  rollWonder(w, 0, "wall");
  rollWonder(w, 1, "sky");
  assert.equal(w.sheets[0].stats.defence.value, west.stats.defence.value + 25);
  assert.equal(w.sheets[1].stats.trade.value, east.stats.trade.value + 25);
  assert.ok(w.sheets[0].factors.soldierCost.value > west.factors.soldierCost.value);
  assert.ok(w.sheets[1].factors.adminCost.value > east.factors.adminCost.value);
  assert.equal(wonderIncome(w.markets[1]), 0);
  setPolicy(w, "priority", "tools");
  assert.equal(wonderIncome(w.markets[1]), 5);
  w.live[0].buildings.fort = 1;
  w.live[1].buildings.market = 1;
  w.recompute();
  assert.ok(w.sheets[0].stats.defence.value >= west.stats.defence.value + 40);
  assert.ok(w.sheets[1].stats.trade.value >= east.stats.trade.value + 40);
  assert.equal(wonderIncome(w.markets[1]), 8);
  w.declareWar(1, 2);
  w.recompute();
  assert.equal(wonderIncome(w.markets[1]), 0);
});

test("discoveries advance through activity, respect era limits and survive a save", () => {
  const w = scenario();
  const l = w.live[0];
  const m = w.markets[0];
  const rates = learningRates(l, m, false);
  assert.ok(learningRates(l, m, true).military > rates.military);
  const scholarly = learningRates({ ...l, buildings: { school: 2 } }, m, false);
  for (const field of fields) assert.ok(scholarly[field] > rates[field]);
  assert.ok(learningRates({ ...l, buildings: { farm: 1 } }, m, false).husbandry > rates.husbandry);
  assert.ok(learningRates({ ...l, buildings: { workshop: 1 } }, m, false).industry > rates.industry);
  assert.match(discoveriesHtml(w, true), /Water mills/);
  assert.equal(l.knowledge, undefined);
  for (const nation of w.live) nation.knowledge = {
    industry: { progress: branches.industry.steps[0].cost - 0.001, years: [] },
    military: { progress: 0, years: [1444] },
  };
  const news = w.tick().events.filter(e => e.text.includes("Water mills"));
  assert.equal(news.length, 1);
  for (const nation of w.live) {
    assert.deepEqual(nation.knowledge?.industry?.years, [1444]);
    assert.equal(nation.knowledge?.military?.progress, 0);
  }
  const gdp = w.sheets[0].stats.gdp;
  assert.match(gdp.why.join(" "), /Water mills/);
  assert.match(discoveriesHtml(w, true), /Opens in 1490/);
  const restored = new World(w.opts);
  restored.load(structuredClone(w.serialize()));
  assert.deepEqual(restored.live[0].knowledge, l.knowledge);
  assert.equal(restored.sheets[0].stats.gdp.value, gdp.value);
  restored.live[0].knowledge = undefined;
  restored.recompute();
  assert.ok(restored.sheets[0].stats.gdp.value < gdp.value);
});

test("a completed iron mine puts idle smiths to work and increases tool supply", () => {
  const w = scenario();
  w.live[0].treasury = 1e9;
  const before = w.markets[0];
  assert.ok(before.jobs.idle > 0);
  assert.equal(w.pushBuild("mine").ok, true);
  assert.equal(w.markets[0].goods.iron.made, before.goods.iron.made);
  for (let i = 0; i < w.buildingSpec("mine")!.months; i++) w.tick();
  assert.equal(w.live[0].buildings.mine, 1);
  const after = w.markets[0];
  assert.ok(after.goods.iron.made / after.jobs.miners > before.goods.iron.made / before.jobs.miners);
  assert.ok(after.jobs.idle < before.jobs.idle);
  assert.ok(after.goods.tools.made > before.goods.tools.made);
});

test("estate votes, treasury and a completed building gate reforms, then a vote survives a save", () => {
  const w = scenario();
  const player = w.live[0];
  assert.match(vote(w, "schools").reason, /School/);
  player.buildings.school = 1;
  player.treasury = 0;
  assert.match(vote(w, "schools").reason, /funds/);
  player.treasury = 1e9;
  w.recompute();
  const before = w.sheets[0].factors;
  const price = ballot(w, 1, "schools").cost;
  assert.equal(vote(w, "schools").ok, true);
  assert.equal(player.treasury, 1e9 - price);
  assert.equal(w.sheets[0].factors.development.value, before.development.value + 12);
  assert.ok(w.sheets[0].factors.adminCost.value > before.adminCost.value);
  assert.match(vote(w, "schools").reason, /36 mo/);
  const restored = new World(w.opts);
  restored.load(structuredClone(w.serialize()));
  assert.deepEqual(restored.live[0].politics, player.politics);
  assert.ok(ballot(restored, 1, "schools").repeal);
  restored.year += 3;
  for (let i = 0; i < 36; i++) updateEstates(restored, 1);
  assert.equal(vote(restored, "schools").ok, true);
  assert.deepEqual(restored.live[0].politics?.laws, []);
  assert.ok(!restored.sheets[0].factors.development.lines.some(line => line.includes("Public schooling")));
});

test("opposition takes time to change and cannot be bypassed with a paused tax switch", () => {
  const w = scenario();
  const player = w.live[0];
  player.buildings.school = 1;
  player.treasury = 1e9;
  setPolicy(w, "tax", "high");
  setPolicy(w, "priority", "tools");
  for (let i = 0; i < 24; i++) updateEstates(w, 1);
  const b = ballot(w, 1, "schools");
  assert.ok(b.support < 3);
  setPolicy(w, "tax", "relief");
  assert.ok(w.sheets[0].stabilityParts.lastingLines.some(line => line.includes("Farmers resist")));
  assert.equal(vote(w, "schools").ok, false);
  assert.equal(player.treasury, 1e9);
  for (let i = 0; i < 24; i++) updateEstates(w, 1);
  assert.equal(vote(w, "schools").ok, true);
});

test("the AI passes a funded charter for its own country and leaves the player in charge", () => {
  const w = scenario();
  for (const country of w.live) {
    country.buildings.market = 1;
    country.treasury = 1e9;
  }
  w.recompute();
  const before = w.sheets[1].stats.trade.value;
  considerReforms(w, 1);
  considerReforms(w, 2);
  w.recompute();
  assert.equal(w.live[0].politics, undefined);
  assert.deepEqual(w.live[1].politics?.laws, ["guilds"]);
  assert.equal(w.sheets[1].stats.trade.value, before + 12);
});

test("province edits preserve assets, survive saves and follow new borders", () => {
  const w = scenario();
  const { territory, map } = w.opts;
  const west = territory.holding(1)!;
  const before = structuredClone(w.serialize());
  const owners = territory.owner.slice();
  const draft = new ProvincePlan(map, west);
  assert.equal(draft.parts.length, 2);
  draft.split();
  assert.equal(draft.parts.length, 3);
  assert.ok(!draft.rename("Province 1"));
  assert.ok(draft.rename("  River Gate  "));
  const selected = draft.parts[draft.selected];
  const other = draft.parts.find((p) => p !== selected && p.pixels.length >= 2)!;
  const i = other.pixels[0];
  assert.ok(draft.paint(i % 6, Math.floor(i / 6), 0));
  assert.equal(draft.membership.get(i), draft.selected);
  assert.equal(draft.paint(3, 0, 1), false);
  draft.merge(0);
  assert.equal(draft.parts.length, 2);
  assert.equal(draft.parts[draft.selected].name, "River Gate");
  assert.deepEqual(w.serialize(), before);
  assert.deepEqual(territory.owner, owners);
  w.live[0].provinces = draft.parts;
  const restored = new World(w.opts);
  restored.load(structuredClone(w.serialize()));
  const plan = new ProvincePlan(map, west, restored.live[0].provinces);
  assert.deepEqual(plan.parts, draft.parts);
  plan.split();
  assert.deepEqual(restored.live[0].provinces, draft.parts);
  restored.transferLand([3], 1);
  restored.transferLand([0], 2);
  const borders = new ProvincePlan(map, territory.holding(1)!, restored.live[0].provinces);
  assert.equal(borders.membership.has(0), false);
  assert.equal(borders.membership.has(3), true);
  assert.deepEqual(borders.parts.flatMap(p => Array.from(p.pixels)).sort(), Array.from(territory.holding(1)!.pixels).sort());
});

test("council policies change public support, taxes and jobs, then survive a reload", () => {
  const w = scenario();
  const base = w.sheets[0].stats;
  const balanced = w.markets[0];
  setPolicy(w, "tax", "high");
  assert.ok(w.sheets[0].stats.income.value > base.income.value);
  assert.ok(w.sheets[0].stats.popularity.value < base.popularity.value);
  setPolicy(w, "tax", "relief");
  assert.ok(w.sheets[0].stats.income.value < base.income.value);
  assert.ok(w.sheets[0].stats.popularity.value > base.popularity.value);
  setPolicy(w, "priority", "tools");
  assert.ok(w.markets[0].jobs.miners > balanced.jobs.miners);
  assert.ok(w.markets[0].goods.grain.made < balanced.goods.grain.made);
  assert.ok(w.sheets[0].stats.food.value < base.food.value);
  const restored = new World(w.opts);
  restored.load(structuredClone(w.serialize()));
  assert.deepEqual(restored.live[0].policy, { priority: "tools", tax: "relief" });
  assert.deepEqual(restored.markets[0], w.markets[0]);
  assert.equal(restored.sheets[0].stats.income.value, w.sheets[0].stats.income.value);
});

test("trade conserves goods, gets smiths back to work and ends at war", () => {
  const w = scenario();
  w.nations[1].nation.results.resource = { picks: [{ sliceId: "iron" }] } as Nation["results"][string];
  w.live[1].buildings.farm = 3;
  setPolicy(w, "priority", "tools");
  const [west, east] = w.markets;
  assert.ok(west.goods.grain.inbound > 0 && west.goods.iron.inbound > 0);
  for (const good of goods) {
    assert.equal(west.goods[good].inbound, east.goods[good].outbound);
    assert.equal(west.goods[good].outbound, east.goods[good].inbound);
  }
  const { iron, tools } = west.goods;
  assert.equal(tools.made, Math.min(iron.need, iron.made + iron.inbound));
  const exportGDP = w.sheets[1].stats.gdp.value;
  const food = w.sheets[0].stats.food.value;
  w.declareWar(1, 2);
  w.recompute();
  const closed = w.markets[0];
  assert.equal(closed.partners.size, 0);
  assert.ok(closed.goods.grain.price > west.goods.grain.price);
  assert.ok(closed.goods.tools.made < tools.made);
  assert.ok(closed.jobs.idle > west.jobs.idle);
  assert.ok(w.sheets[1].stats.gdp.value < exportGDP);
  assert.ok(w.sheets[0].stats.food.value < food);
});

test("settlements draw residents from the countryside, grow with jobs and follow the land", () => {
  const w = scenario();
  const [west, east] = w.live;
  const initial = west.population;
  west.sites.push({ id: "school", at: 1 });
  assert.equal(settle(west, w.opts.map, 42), undefined);
  west.sites.push({ id: "workshop", at: 2 });
  west.buildings.workshop = 1;
  w.recompute();
  const initialGDP = w.sheets[0].stats.gdp.value;
  const town = settle(west, w.opts.map, 42)!;
  assert.ok(town.residents > 0);
  assert.equal(west.population, initial);
  w.recompute();
  assert.ok(w.sheets[0].stats.gdp.value > initialGDP);
  assert.ok(w.sheets[0].stats.population.why.some((line) => line.includes(town.name)));
  const before = town.residents;
  const control = structuredClone(west);
  west.sites.push({ id: "market", at: 1 });
  settle(west, w.opts.map, 42);
  settle(control, w.opts.map, 42);
  assert.ok(town.residents > before && town.residents > urbanPopulation(control));
  assert.equal(west.towns?.length, 1);
  const restored = new World(w.opts);
  restored.load(structuredClone(w.serialize()));
  assert.deepEqual(restored.live[0].towns, west.towns);
  const moved = town.residents + (initial - town.residents) / 6;
  w.transferLand([2], 2);
  assert.equal(urbanPopulation(west), 0);
  assert.equal(east.towns?.[0].name, town.name);
  assert.ok(Math.abs(initial - moved - west.population) < 1e-6);
  assert.equal(west.population + east.population, 2 * initial);
});

test("annual migration works on saves with no town data", () => {
  const w = scenario();
  const west = w.live[0];
  assert.equal(west.towns, undefined);
  west.building.push({ id: "market", at: 1, monthsLeft: 1 });
  west.thinkMonth = 1;
  const result = w.tick();
  assert.ok(urbanPopulation(west) > 0 && urbanPopulation(west) < west.population);
  assert.ok(result.events.some((e) => e.text.includes("local jobs")));
});

test("a sixth workshop is retained, increases output per person and survives a save", () => {
  const w = scenario();
  const [west, east] = w.live;
  west.sites = [0, 1, 2, 6, 7].map(at => ({ id: "workshop", at }));
  west.buildings.workshop = 5;
  east.sites = [{ id: "workshop", at: 3 }, { id: "farm", at: 4 }];
  east.buildings = { workshop: 1, farm: 1 };
  east.building = [{ id: "school", at: 3, monthsLeft: 1 }];
  w.recompute();
  const people = west.population + east.population;
  const before = w.sheets[0].stats.gdp.value / west.population;
  const income = w.sheets[0].stats.income.value;
  w.transferLand([3], 1);
  w.markChanged([3]);
  w.recompute();
  assert.equal(west.buildings.workshop, 6);
  assert.equal(west.sites.length, 6);
  assert.equal(east.buildings.workshop, 0);
  assert.deepEqual(east.sites, [{ id: "farm", at: 4 }]);
  assert.equal(east.building.length, 0);
  assert.equal(west.building[0].monthsLeft, 1);
  assert.equal(west.population + east.population, people);
  assert.ok(w.sheets[0].stats.gdp.value / west.population > before);
  assert.ok(w.sheets[0].stats.income.value > income);
  assert.ok(w.events.some(event => event.text.includes("Workshop ×1")));
  const restored = new World(w.opts);
  restored.load(structuredClone(w.serialize()));
  assert.equal(restored.sheets[0].stats.gdp.value, w.sheets[0].stats.gdp.value);
  restored.tick();
  assert.equal(restored.live[0].buildings.school, 1);
  restored.transferLand([3], 2);
  assert.equal(restored.live[0].buildings.workshop, 5);
  assert.equal(restored.live[1].buildings.school, 1);
  assert.equal(restored.live[1].buildings.workshop, 1);
});

test("orders can pass five and wait for a free crew, with rising prices and diminishing bonuses", () => {
  const w = scenario();
  const west = w.live[0];
  const farm = w.buildingSpec("farm")!;
  west.buildings.farm = 5;
  west.sites = [0, 1, 2, 6, 7].map(at => ({ id: "farm", at }));
  west.treasury = 1e9;
  const price = w.buildCost(1, farm);
  assert.equal(w.buildSlots(1), 2);
  assert.equal(w.pushBuild("port").ok, false);
  for (let i = 0; i < 3; i++) assert.equal(w.pushBuild("farm").ok, true);
  assert.equal(west.building.length, 2);
  assert.ok(west.building.every(project => project.commissionedBy === 1 && project.monthsTotal === farm.months));
  assert.deepEqual(west.buildQueue, ["farm"]);
  assert.ok(w.buildCost(1, farm) > price);
  for (let i = 0; i < farm.months; i++) w.tick();
  assert.equal(west.buildings.farm, 7);
  assert.equal(west.building.length, 1);
  assert.deepEqual(west.buildQueue, []);
  assert.equal(west.building[0].commissionedBy, 1);
  assert.ok(w.events.some(e => e.at === west.building[0].at && e.text.includes("Your order")));
  west.population = 3_000_000;
  assert.equal(w.buildSlots(1), 4);
  for (const n of [5, 10, 100, 300]) {
    assert.ok(siteBenefit(n + 1) > siteBenefit(n));
    assert.ok(siteBenefit(n + 1) - siteBenefit(n) < siteBenefit(n) - siteBenefit(n - 1));
  }
});

test("brush quotes match border clipping, refunds and partial strokes without spending influence", () => {
  const w = scenario();
  const original = w.paint.slice();
  const cost = w.sim.brushes.cost.develop;
  w.influence = cost * 2.5;
  const preview = w.planPaint("develop", 1, 0, 3);
  assert.equal(preview.changed.length, 2);
  assert.ok(preview.changed.every(i => w.opts.territory.owner[i] === w.mineId));
  assert.deepEqual(w.paint, original);
  assert.equal(w.influence, cost * 2.5);
  assert.deepEqual(w.paintAt("develop", 1, 0, 3), preview.changed);
  assert.equal(w.influence, preview.remaining);
  const refund = w.planPaint(null, 1, 0, 3);
  assert.ok(refund.remaining > w.influence);
  assert.deepEqual(w.paintAt(null, 1, 0, 3), refund.changed);
  assert.deepEqual(w.paint, original);
  assert.equal(w.influence, refund.remaining);
});
