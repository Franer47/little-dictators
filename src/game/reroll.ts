import { makeOutcome, type Nation, type WheelOutcome } from "./nation.ts";
import { createRng, type Rng } from "./random.ts";
import { NationRoller } from "./roller.ts";
import type { LandRoom } from "./room.ts";
import { spinWheel, type WheelData } from "./wheels.ts";

export const REROLLS = 3;

export function isRequested(outcome: WheelOutcome): boolean {
  return outcome.wheelId === "wonder" && outcome.tags?.includes("requested") === true;
}

/** A request replaces only the final, independent wonder. No random draw or retry is spent. */
export function requestWonder(data: WheelData, nation: Nation, id: string): Nation | null {
  const wheel = data.wheels.find(w => w.id === "wonder");
  const slice = wheel?.slices.find(s => s.id === id);
  if (!wheel || !slice || !nation.results.wonder) return null;
  const wonder = makeOutcome(wheel, slice, data);
  wonder.tags = [...(wonder.tags ?? []), "requested"];
  wonder.effectText = "Requested";
  wonder.chance = 1;
  const spins = nation.record.spins.map(s => s.wheelId === "wonder" ? wonder : s);
  return { ...nation, results: { ...nation.results, wonder }, record: { ...nation.record, spins } };
}

/**
 * Replay the same draws with fresh randomness only for the chosen category.
 * Keep a separate sequence per category so extra picks or a newly opened rare
 * wheel never shift the unrelated results. The normal roller recalculates all
 * dependent values, chart weights, rare limits and golden effects from scratch.
 */
export function rerollNation(data: WheelData, nation: Nation, id: string, room?: LandRoom): Nation | null {
  const record = nation.record;
  const history = record.rerolls ?? [];
  if (history.length >= REROLLS || !data.wheels.some((w) => w.id === id)) return null;

  const seed = record.seed;
  const source = createRng(seed);
  const draws = new Map<string, number[]>();
  const roll = (again?: string): NationRoller => {
    if (again) draws.delete(again);
    const roller = new NationRoller(data, source, room);
    for (const wheel of data.wheels) {
      const values = draws.get(wheel.id) ?? [];
      let i = 0;
      const rng: Rng = { seed, next: () => (values[i++] ??= source.next()) };
      while (roller.current?.base === wheel) roller.land(spinWheel(roller.current.wheel, rng).slice);
      draws.set(wheel.id, values);
    }
    return roller;
  };

  // Name edits must never change the result of a future reroll. Rebuild the
  // short history using only the seed and the category IDs in the record.
  roll();
  for (const previous of history) roll(previous);
  const roller = roll(id);
  const next = roller.nation(record.map);
  const nameChanged = [data.names.titlesBy, data.names.placesBy, data.names.modifiersBy]
    .some((key) => key && nation.results[key]?.sliceId !== next.results[key]?.sliceId);
  if (!nameChanged || nation.name !== record.firstName) next.name = nation.name;
  if (!nameChanged) next.record.firstName = record.firstName;
  next.record.createdAt = record.createdAt;
  next.record.rerolls = [...history, id];
  const wonder = nation.results.wonder;
  if (id !== "wonder" && wonder && isRequested(wonder)) return requestWonder(data, next, wonder.sliceId);
  return next;
}
