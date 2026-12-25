// The roll belongs to the country. Its stronger effect follows ownership of a
// completed site, so construction, conquest and losing the last site all count.
import type { ModSet } from "../game/stats.ts";
import type { Market } from "./markets.ts";
import type { World } from "./world.ts";

const designs = {
  factory: { name: "Mega Factory", site: "mine", base: 2, boost: 3 },
  volcano: { name: "Bread Volcano", site: "farm", base: 60, boost: 100 },
  library: { name: "Infinite Library", site: "school", base: 60, boost: 100 },
  wall: { name: "Walking Wall", site: "fort", base: 25, boost: 40 },
  sky: { name: "Sky Harbour", site: "market", base: 25, boost: 40 },
  clock: { name: "Clockwork Nation", site: "workshop", base: 3, boost: 2 },
};
export type WonderId = keyof typeof designs;

export function nationalWonder(w: World, i: number) {
  const id = w.nations[i].nation.results.wonder?.sliceId as WonderId | undefined;
  if (!id || !Object.hasOwn(designs, id)) return;
  const d = designs[id];
  const boosted = w.live[i].buildings[d.site] > 0;
  return { id, ...d, boosted, value: boosted ? d.boost : d.base };
}
export type Wonder = NonNullable<ReturnType<typeof nationalWonder>>;

export function wonderMods(a: Wonder): ModSet | undefined {
  switch (a.id) {
    case "volcano": return {
      stability: { kind: "flat", amount: -10 },
      food: { kind: "pct", amount: a.boosted ? 0.35 : 0.2 },
    };
    case "library": return { adminCost: { kind: "pct", amount: 0.25 } };
    case "wall": return {
      defence: { kind: "flat", amount: a.value },
      soldierCost: { kind: "pct", amount: 0.2 },
    };
    case "sky": return {
      trade: { kind: "flat", amount: a.value },
      adminCost: { kind: "pct", amount: 0.2 },
    };
  }
}

/** Percentage of base GDP. Reward iron supply and actual trade, never a stockpile. */
export function wonderIncome(m: Market): number {
  const a = m.wonder;
  if (a?.id === "sky") return Math.min(2, m.partners.size) * (a.boosted ? 8 : 5);
  if (a?.id !== "factory") return 0;
  const { iron, tools } = m.goods;
  const used = tools.made / a.value;
  const utilisation = iron.need > 0 ? used / iron.need : 0;
  const exportBonus = tools.need > 0 ? Math.min(10, 10 * tools.outbound / tools.need) : 0;
  return Math.round(utilisation * (a.boosted ? 20 : 12)) + Math.round(exportBonus);
}
