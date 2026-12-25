// Run with npx tsx --test scripts/abilities.test.ts from the project root.
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { nationalAbility } from "../src/game/ability.ts";
import type { Nation, WheelOutcome } from "../src/game/nation.ts";
import type { WheelData } from "../src/game/wheels.ts";
import { parseStatsData, statSheet, surveyLand } from "../src/game/stats.ts";
import { GameMap } from "../src/map/gameMap.ts";
import { Terrain } from "../src/map/terrain.ts";

const json = (file: string) => JSON.parse(readFileSync(new URL(`../public/data/${file}.json`, import.meta.url), "utf8"));
const data: WheelData = { ...json("wheels"), ...json("eras/1500") };
const stats = parseStatsData(json("eras/1500-stats"), data, "1500-stats");
const meta = { name: "Plain", image: "", width: 5, height: 5, projection: "miller" as const, latTop: 10, latBottom: 9 };
const map = new GameMap(meta, new Uint8Array(25).fill(Terrain.Plains), new Int16Array(25));
const [land] = surveyLand(map, new Uint16Array(25).fill(1), new Float64Array(5).fill(100), 1);

function roll(wheelId: string, sliceId: string): WheelOutcome {
  const slice = data.wheels.find((w) => w.id === wheelId)?.slices.find((s) => s.id === sliceId);
  assert.ok(slice, `${wheelId} must include ${sliceId}`);
  return { wheelId, sliceId, label: slice.label } as WheelOutcome;
}

const cases = [
  ["hearth", "economy", "granaries", "farm", "food", 0.10],
  ["guild", "economy", "guilds", "workshop", "adminCost", -0.12],
  ["roads", "military", "watch", "war", "defence", 10],
  ["mirror", "military", "cadets", "school", "armyQuality", 7],
  ["phoenix", "economy", "banks", "debt", "taxRate", 0.15],
  ["veil", "military", "levy", "war", "soldierCost", -0.15],
] as const;

for (const [id, partner, slice, needs, factor, amount] of cases) {
  test(`${id} switches on, doubles with ${slice} and switches off again`, () => {
    const results: Nation["results"] = { ability: roll("ability", id) };
    const nation = { results, record: { chart: { x: 0, y: 0 }, spins: [] } } as unknown as Nation;
    const get = (on: boolean) => nationalAbility(nation, on ? { [needs]: 3 } : {}, on && needs === "debt", on && needs === "war");
    const sheet = (on: boolean) => statSheet(nation, land, stats, { ability: get(on) });
    const base = sheet(false).factors[factor].value;
    const delta = (Math.abs(amount) < 1 ? stats.factors[factor].base : 1) * amount;
    assert.equal(get(false)?.active, false);
    assert.ok(Math.abs(sheet(true).factors[factor].value - base - delta) < 1e-8);
    results[partner] = roll(partner, slice);
    assert.equal(get(true)?.doubledBy, results[partner].label);
    assert.ok(Math.abs(sheet(true).factors[factor].value - base - 2 * delta) < 1e-8);
    assert.ok(sheet(true).factors[factor].lines.some((line) => line.includes("×2")));
    assert.equal(sheet(false).factors[factor].value, base);
  });
}

test("old saves without the ability wheel keep their original results", () => {
  assert.equal(nationalAbility({ results: {} } as Nation, {}, true, true), undefined);
});
