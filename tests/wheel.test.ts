// Run from the repository root with node --import tsx --test tests/wheel.test.ts
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createRng } from "../src/game/random.ts";
import { isRequested, requestWonder, rerollNation } from "../src/game/reroll.ts";
import { NationRoller, rollNation } from "../src/game/roller.ts";
import { loadWheelData, spinWheel } from "../src/game/wheels.ts";
import { chainBase, makeEstimate, type Nation } from "../src/game/nation.ts";

const fetchFile = globalThis.fetch;
globalThis.fetch = async (url) => new Response(await readFile("public" + url, "utf8"));
const data = await loadWheelData().finally(() => { globalThis.fetch = fetchFile; });

function checkChain(nation: Nation): void {
  for (const wheel of data.wheels) {
    if (!wheel.number) continue;
    const outcome = nation.results[wheel.id];
    const e = outcome.estimate!;
    const slice = wheel.slices.find((s) => s.id === outcome.sliceId)!;
    assert.deepEqual(e, makeEstimate(data, wheel, slice, e.rate, chainBase(wheel, nation.results), e.boost));
  }
}

test("the final wonder is guaranteed even without a golden spin", () => {
  const seen = new Set<string>();
  for (let seed = 0; seed < 1024 && seen.size < 12; seed++) {
    const nation = rollNation(data, "earth", createRng(seed));
    const result = nation.results.wonder;
    assert.equal(result.chance, 1 / 6);
    assert.equal(nation.record.spins.at(-1), result);
    assert.equal(isRequested(result), false);
    seen.add(result.sliceId + (nation.results.golden.none ? "-plain" : "-gold"));
  }
  for (const id of ["factory", "volcano", "library", "wall", "sky", "clock"]) {
    assert.ok(seen.has(id + "-plain") && seen.has(id + "-gold"), id);
  }
});

test("requests survive a JSON round trip and unrelated rerolls without spending or replenishing the budget", () => {
  const original = rollNation(data, "earth", createRng(21));
  assert.equal(requestWonder(data, original, "invalid"), null);
  const requested = requestWonder(data, original, "factory")!;
  assert.equal(isRequested(original.results.wonder), false);
  assert.equal(requested.record.spins.at(-1), requested.results.wonder);
  assert.equal(requested.record.rerolls, undefined);
  const saved = JSON.parse(JSON.stringify(requested));
  const first = rerollNation(data, saved, "land")!;
  assert.equal(first.results.wonder.sliceId, "factory");
  assert.ok(isRequested(first.results.wonder));
  const second = rerollNation(data, first, "wonder")!;
  assert.equal(isRequested(second.results.wonder), false);
  assert.deepEqual(second.results, rerollNation(data, rerollNation(data, original, "land")!, "wonder")!.results);
  const third = rerollNation(data, second, "golden")!;
  const last = requestWonder(data, third, "clock")!;
  assert.deepEqual(last.record.rerolls, ["land", "wonder", "golden"]);
  assert.equal(last.results.wonder.sliceId, "clock");
  assert.equal(rerollNation(data, last, "land"), null);
});

test("one shared budget after manual spins, Spin the rest, and name changes", () => {
  const rng = createRng(481);
  const roller = new NationRoller(data, rng);
  roller.land(spinWheel(roller.current!.wheel, rng).slice);
  roller.rollRest();
  const original = roller.nation("earth");
  assert.deepEqual(original.results, rollNation(data, "earth", createRng(481)).results);
  assert.equal(rerollNation(data, original, "invalid"), null);
  original.name = "Harbour Republic";
  const first = rerollNation(data, original, "land")!;
  const second = rerollNation(data, first, "resource")!;
  const third = rerollNation(data, second, "government")!;
  assert.deepEqual(third.record.rerolls, ["land", "resource", "government"]);
  assert.equal(third.name, original.name);
  assert.equal(original.record.rerolls, undefined);
  assert.equal(rerollNation(data, third, "land"), null);
  assert.deepEqual(original.results.resource, first.results.resource);
  assert.deepEqual(first.results.government, second.results.government);
  const picks = second.results.resource.picks!;
  assert.equal(new Set(picks.map((p) => p.sliceId)).size, 3);
  checkChain(first);
  checkChain(second);
  checkChain(third);
});

test("changing a branch preserves unrelated draws and recalculates rare and gated outcomes", () => {
  let rareChanged = false;
  let gateChanged = false;
  let landChanged = false;
  for (let seed = 0; seed < 250; seed++) {
    const original = rollNation(data, "earth", createRng(seed));
    const gov = rerollNation(data, original, "government")!;
    const land = rerollNation(data, gov, "land")!;
    const gold = rerollNation(data, land, "golden")!;
    rareChanged ||= gov.results.government.rare !== original.results.government.rare;
    gateChanged ||= gold.results.golden.none !== land.results.golden.none;
    landChanged ||= gov.results.land.estimate!.value !== land.results.land.estimate!.value;
    assert.deepEqual(original.results.resource, gov.results.resource);
    assert.ok(gov.record.spins.filter((s) => s.rare).length <= (data.rareLimit ?? 1));
    assert.equal(gold.record.spins.length, data.wheels.length);
    assert.equal(gold.results.golden.none ?? false, gold.results.golden.sliceId === "none");
    if (gold.results.golden.none) assert.equal(gold.results.golden.chance, 1 - gold.record.goldenChance!);
    assert.deepEqual(rerollNation(data, land, "golden")!.results, gold.results);
    checkChain(gold);
  }
  assert.ok(rareChanged && gateChanged && landChanged);
});
