import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { Nation } from "../src/game/nation.ts";
import { parseStatsData } from "../src/game/stats.ts";
import { Territory } from "../src/game/territory.ts";
import { GameMap } from "../src/map/gameMap.ts";
import { Terrain } from "../src/map/terrain.ts";
import { parseSimData } from "../src/sim/simData.ts";
import { World } from "../src/sim/world.ts";
import { activityRows } from "../src/ui/activity.ts";

const data = (name: string) => JSON.parse(readFileSync(new URL(`../public/data/${name}.json`, import.meta.url), "utf8"));
const sim = parseSimData(data("eras/1500-sim"));
const wheels = { ...data("eras/1500"), numberSuffixes: data("wheels").numberSuffixes };
const stats = parseStatsData(data("eras/1500-stats"), wheels, "test");

function scenario(): World {
  const map = new GameMap({ name: "Test", image: "", projection: "miller", width: 4, height: 2,
    latTop: 50, latBottom: 40 }, new Uint8Array(8).fill(Terrain.Plains), new Int16Array(8));
  const territory = new Territory(map, data("placement").growth);
  territory.areas.fill(1500);
  territory.restore(new Uint16Array(8).fill(1), [{ start: [0, 0], rolledArea: 12000, targetArea: 12000 }]);
  const nation = {
    name: "Republic", results: {
      land: { estimate: { value: 12000 } }, density: { estimate: { value: 240000 } },
      wealth: { estimate: { value: 320000000 } },
    }, record: { spins: [], seed: 12, chart: { x: 0, y: 0 } },
  } as unknown as Nation;
  const w = new World({ map, territory, nations: [{ nation, color: "#468", mine: true }], stats, sim, seed: 12 });
  w.recompute();
  w.live[0].thinkMonth = 10;
  return w;
}

test("paid projects follow completion order, keep the original duration and jump to the right site", () => {
  const w = scenario();
  const l = w.live[0];
  l.building = [{ id: "market", at: 3, monthsLeft: 5 }];
  const job = { id: "farm", at: 0, monthsTotal: 8, monthsLeft: 2, commissionedBy: 1 };
  l.building.push(job);
  l.buildQueue = ["fort", "fort", "market"];
  const before = structuredClone(l);
  const rows = activityRows(w);
  assert.deepEqual(l, before);
  assert.deepEqual(rows[0].target, { at: 0 });
  assert.equal(rows[0].progress, .75);
  assert.match(rows[0].detail, /Your order/);
  assert.equal(rows[1].progress, undefined);
  assert.equal(rows[2].target, "build");
  assert.match(rows[2].detail, /crews/);
  assert.match(rows[2].title, /×2/);
  assert.equal(rows[3].time, "Queue #3");
  w.tick();
  assert.equal(activityRows(w)[0].progress, .875);
  l.treasury = -1e12;
  w.tick();
  const queue = activityRows(w).find(row => row.target === "build")!;
  assert.match(queue.detail, /treasury/);
  assert.ok(queue.blocked);
  assert.equal(l.buildings.farm, 1);
});

test("local and inherited work stay distinguishable while player orders wait", () => {
  const w = scenario();
  const local = { id: "market", at: 3, monthsTotal: 10, monthsLeft: 4, commissionedBy: 0 };
  w.live[0].building.push(local, { ...local, at: 2, commissionedBy: 2 });
  w.live[0].buildQueue = ["market"];
  const [first, second, queued] = activityRows(w);
  assert.match(first.detail, /Local project/);
  assert.match(second.detail, /Inherited order/);
  assert.equal(queued.target, "build");
  w.live[0].building.length = 0;
  w.live[0].treasury = 1e12;
  assert.equal(activityRows(w)[0].blocked, false);
});

test("training cohorts, recruitment blocks and voting countdowns follow the current state", () => {
  const w = scenario();
  const l = w.live[0];
  l.divisions = [3, 0, 1, 1].map(training => ({ troops: 100, training }));
  l.recruitQueue = 8;
  w.sheets[0].stats.stability.value = 0;
  l.politics = { nextVote: w.absMonth + 6, laws: [], loyalty: { Farmers: 50, Clergy: 50, Officers: 50, Nobles: 50, Traders: 50 } };
  const items = activityRows(w);
  const army = items.filter(row => row.target === "army");
  assert.equal(army.length, 3);
  assert.match(army[0].title, /2 divisions/);
  assert.equal(army[0].time, "1 mo");
  assert.equal(army[2].detail, w.queueText(1));
  assert.ok(army[2].blocked);
  assert.equal(items.find(row => row.target === "council")?.time, "6 mo");
});

test("only the nearest eligible discovery appears and the summary vanishes on defeat", () => {
  const w = scenario();
  const l = w.live[0];
  l.knowledge = { industry: { progress: 17.99, years: [] } };
  const [research] = activityRows(w).filter(row => row.target === "discoveries");
  assert.equal(research.title, "Water mills");
  assert.equal(research.time, "≈ 1 mo");
  w.tick();
  assert.ok(!activityRows(w).some(row => row.title === "Water mills" || row.title === "Printed manuals"));
  l.alive = false;
  assert.deepEqual(activityRows(w), []);
});
