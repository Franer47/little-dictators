// Long-term learning from everyday activity. Progress uses relative production,
// so a busy small country can keep up with an empire. No research queue or RNG.
import type { LiveState, ModSet } from "../game/stats.ts";
import type { Market } from "./markets.ts";
import type { NationLive, World } from "./world.ts";

export const fields = ["husbandry", "industry", "commerce", "military"] as const;
export type Field = typeof fields[number];
export type Knowledge = Partial<Record<Field, { progress: number; years: number[] }>>;
export interface Discovery {
  name: string;
  year: number;
  cost: number;
  benefit: string;
  mods?: ModSet;
  output?: number;
}

// A new age opens opportunities for those with the earlier techniques. Experience
// starts accumulating only once the relevant date and prerequisites are met.
export const branches: Record<Field, { title: string; hint: string; steps: Discovery[] }> = {
  husbandry: {
    title: "Agriculture", hint: "Build farms and grow more grain per resident.",
    steps: [
      { name: "Field surveys", year: 1444, cost: 10, benefit: "+6% food capacity", mods: { food: { kind: "pct", amount: 0.06 } } },
      { name: "Irrigation channels", year: 1480, cost: 55, benefit: "+8% food capacity", mods: { food: { kind: "pct", amount: 0.08 } } },
      { name: "Seed selection", year: 1550, cost: 74, benefit: "+3% base GDP", output: 0.03 },
      { name: "Enclosed pastures", year: 1610, cost: 82, benefit: "+7% food capacity", mods: { food: { kind: "pct", amount: 0.07 } } },
      { name: "Seed drills", year: 1690, cost: 90, benefit: "+4% base GDP", output: 0.04 },
      { name: "Four-course rotation", year: 1760, cost: 95, benefit: "+12% food capacity", mods: { food: { kind: "pct", amount: 0.12 } } },
    ],
  },
  industry: {
    title: "Industry", hint: "Build workshops and make tools. Idle smiths need iron.",
    steps: [
      { name: "Water mills", year: 1444, cost: 18, benefit: "+4% base GDP", output: 0.04 },
      { name: "Printed manuals", year: 1490, cost: 62, benefit: "+4 target development", mods: { development: { kind: "flat", amount: 4 } } },
      { name: "Water hammers", year: 1550, cost: 70, benefit: "+5% base GDP", output: 0.05 },
      { name: "Precision lathes", year: 1630, cost: 86, benefit: "+4% base GDP", output: 0.04 },
      { name: "Steam pumps", year: 1700, cost: 90, benefit: "+6% base GDP", output: 0.06 },
      { name: "Mechanised mills", year: 1770, cost: 98, benefit: "+9% base GDP", output: 0.09 },
    ],
  },
  commerce: {
    title: "Commerce", hint: "Build markets or ports. Trade with several neighbours.",
    steps: [
      { name: "Double-entry ledgers", year: 1444, cost: 14, benefit: "−6% administration costs", mods: { adminCost: { kind: "pct", amount: -0.06 } } },
      { name: "Bills of exchange", year: 1485, cost: 60, benefit: "+4% tax collection", mods: { taxRate: { kind: "pct", amount: 0.04 } } },
      { name: "Marine insurance", year: 1560, cost: 76, benefit: "+6 trade", mods: { trade: { kind: "flat", amount: 6 } } },
      { name: "Joint-stock companies", year: 1610, cost: 80, benefit: "+4% base GDP", output: 0.04 },
      { name: "Central banking", year: 1680, cost: 92, benefit: "−8% administration costs", mods: { adminCost: { kind: "pct", amount: -0.08 } } },
      { name: "National clearing houses", year: 1760, cost: 95, benefit: "+6% tax collection", mods: { taxRate: { kind: "pct", amount: 0.06 } } },
    ],
  },
  military: {
    title: "Military", hint: "Build forts and barracks. Armies learn faster at war.",
    steps: [
      { name: "Drill manuals", year: 1444, cost: 12, benefit: "+3 army quality", mods: { armyQuality: { kind: "flat", amount: 3 } } },
      { name: "Star forts", year: 1490, cost: 57, benefit: "+6 defence", mods: { defence: { kind: "flat", amount: 6 } } },
      { name: "Quartermasters", year: 1555, cost: 78, benefit: "−5% soldier costs", mods: { soldierCost: { kind: "pct", amount: -0.05 } } },
      { name: "Line formations", year: 1620, cost: 84, benefit: "+4 army quality", mods: { armyQuality: { kind: "flat", amount: 4 } } },
      { name: "Field hospitals", year: 1690, cost: 94, benefit: "+5 defence", mods: { defence: { kind: "flat", amount: 5 } } },
      { name: "Staff colleges", year: 1765, cost: 90, benefit: "+5 army quality", mods: { armyQuality: { kind: "flat", amount: 5 } } },
    ],
  },
};

/** Points per year at the present pace. Building returns saturate after a few sites. */
export function learningRates(l: NationLive, m: Market, atWar: boolean): Record<Field, number> {
  const count = (key: string) => l.buildings[key] ?? 0;
  const sites = (n: number) => n / (n + 2);
  const base = 0.46 + l.development / 100 + 0.62 * sites(count("school"));
  const production = (item: "grain" | "tools") => {
    const { made, need } = m.goods[item];
    return need > 0 ? Math.min(1.5, made / need) : 0;
  };
  const speed = m.wonder?.id === "library" ? 1 + m.wonder.value / 100 : 1;
  return {
    husbandry: speed * (base + sites(count("farm")) + 0.58 * production("grain")),
    industry: speed * (base + sites(count("workshop")) + 0.66 * production("tools")),
    commerce: speed * (base + sites(count("port") + count("market")) + sites(m.partners.size)),
    military: speed * (base + sites(count("fort") + count("barracks")) + (atWar ? 0.85 : 0)),
  };
}

export function advanceDiscoveries(w: World, id: number, atWar: boolean): void {
  const l = w.live[id - 1];
  const knowledge = l.knowledge ??= {};
  const rates = learningRates(l, w.markets[id - 1], atWar);
  for (const field of fields) {
    const track = knowledge[field] ??= { progress: 0, years: [] };
    const step = branches[field].steps[track.years.length];
    if (!step || step.year > w.year) continue;
    track.progress += rates[field] / 12;
    if (track.progress < step.cost) continue;
    track.progress = 0;
    track.years.push(w.year);
    w.touch(id);
    // Announce world firsts and domestic news. Hundreds of identical notices
    // for subsequent adopters would crowd wars and treaties out of the feed.
    const first = !w.live.some((other) => other !== l && (other.knowledge?.[field]?.years.length ?? 0) >= track.years.length);
    if (first || id === w.mineId) {
      w.log("info", `${w.name(id)} ${first ? "pioneered" : "adopted"} ${step.name} (${step.benefit}).`, [id]);
    }
  }
}

/** Derive the bonuses from the record once per stat refresh. Loading never grants a bonus twice. */
export function applyDiscoveries(knowledge: Knowledge | undefined, mods: NonNullable<LiveState["mods"]>, output: NonNullable<LiveState["output"]>): void {
  if (!knowledge) return;
  for (const field of fields) {
    const steps = branches[field].steps;
    const completed = Math.min(steps.length, knowledge[field]?.years.length ?? 0);
    for (let i = 0; i < completed; i++) {
      const step = steps[i];
      if (step.mods) mods.push({ label: step.name, set: step.mods });
      if (step.output) output.push({ label: step.name, share: step.output });
    }
  }
}
