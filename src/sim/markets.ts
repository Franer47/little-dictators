// Private households produce and trade monthly batches. Grain feeds people,
// iron feeds smithies and tools lift productivity. All flows are derived, so
// re-opening the panel, pausing or reloading can never grant a second payout.
import type { LiveState, ModSet } from "../game/stats.ts";
import { Terrain } from "../map/terrain.ts";
import type { World } from "./world.ts";
import { nationalWonder, wonderIncome, wonderMods, type Wonder } from "./wonders.ts";

export function mineYield(sites: number): number {
  return 1 + 0.24 * Math.log1p(sites);
}

export const priorities = {
  balanced: { label: "Balanced", hint: "Split labour between fields, mines and forges.", farm: 0.52, mine: 0.08, smith: 0.14 },
  grain: { label: "Fields", hint: "Grow more grain with fewer miners and smiths.", farm: 0.64, mine: 0.05, smith: 0.09 },
  tools: { label: "Forges", hint: "Mine more iron and make more tools. Fewer hands grow food.", farm: 0.39, mine: 0.13, smith: 0.21 },
};

export const levies = {
  relief: { label: "Relief", hint: "−15% tax collection · +8 popularity", mods: { taxRate: { kind: "pct", amount: -0.15 }, popularity: { kind: "flat", amount: 8 } } },
  standard: { label: "Standard", hint: "Keep customary taxes and public support.", mods: {} },
  high: { label: "High", hint: "+20% tax collection · −12 popularity", mods: { taxRate: { kind: "pct", amount: 0.2 }, popularity: { kind: "flat", amount: -12 } } },
} satisfies Record<string, { label: string; hint: string; mods: ModSet }>;

export interface Policy {
  priority: keyof typeof priorities;
  tax: keyof typeof levies;
}

export function setPolicy(w: World, key: string, value: string): void {
  const l = w.live[w.mineId - 1];
  if (!l?.alive) return;
  const policy = l.policy ?? { priority: "balanced", tax: "standard" };
  if (key === "priority" && Object.hasOwn(priorities, value)) policy.priority = value as Policy["priority"];
  else if (key === "tax" && Object.hasOwn(levies, value)) policy.tax = value as Policy["tax"];
  else return;
  l.policy = policy;
  w.recompute();
}

export const goods = ["grain", "iron", "tools"] as const;
export type Good = typeof goods[number];

function batch(made: number, need: number) {
  return { made, need, inbound: 0, outbound: 0, price: 100 };
}

export interface Market {
  wonder?: Wonder;
  goods: Record<Good, ReturnType<typeof batch>>;
  jobs: { farmers: number; miners: number; smiths: number; idle: number };
  partners: Map<number, number>;
}

function produce(w: World, i: number): Market {
  const wonder = nationalWonder(w, i);
  const l = w.live[i];
  const land = w.land[i];
  const results = w.nations[i].nation.results;
  const has = (id: string) => results.resource?.picks?.some((r) => r.sliceId === id);
  const economy = results.economy?.sliceId;
  const priority = priorities[l.policy?.priority ?? "balanced"];
  const people = l.alive ? Math.max(0, l.population) : 0;
  const workforce = Math.floor(people * 0.42);
  const farmers = Math.floor(workforce * priority.farm);
  const miners = Math.floor(workforce * priority.mine);
  const smiths = Math.floor(workforce * priority.smith);
  const plains = land.terrainKm[Terrain.Plains] / Math.max(land.km, 1);
  const hills = (land.terrainKm[Terrain.Highlands] + land.terrainKm[Terrain.Mountains]) / Math.max(land.km, 1);
  const fertility = 0.78 + 0.23 * plains + (has("grain") || has("rice") ? 0.28 : 0)
    + (economy === "granaries" ? 0.18 : 0) + 0.16 * Math.log1p(l.buildings.farm ?? 0);
  const ore = 0.8 + 0.55 * hills + (has("iron") ? 0.65 : 0) + (has("copper") ? 0.2 : 0)
    + (economy === "mines" ? 0.55 : 0);
  const output = 1 + (economy === "guilds" ? 0.2 : 0) + 0.24 * Math.log1p(l.buildings.workshop ?? 0);
  const factory = wonder?.id === "factory";
  const grainYield = wonder?.id === "volcano" ? 1 + wonder.value / 100 : 1;
  return {
    wonder,
    goods: {
      grain: batch(farmers * fertility / 215 * grainYield, people / 1000 * (factory ? 1.2 : 1)),
      iron: batch(miners * ore * mineYield(l.buildings.mine ?? 0) / 290, smiths * output / 530 * (factory ? 1.5 : 1)),
      tools: batch(0, people / 8200 * (wonder?.id === "clock" ? 1.5 : 1)),
    },
    jobs: { farmers, miners, smiths, idle: 0 },
    partners: new Map(),
  };
}

/** Local supply relative to demand, including trade. */
export function supplied(b: ReturnType<typeof batch>): number {
  return b.need > 0 ? (b.made + b.inbound - b.outbound) / b.need : 1;
}

/** Match each shortage only to genuinely available surplus from peaceful neighbours. */
function exchange(markets: Market[], routes: number[][], good: Good): void {
  for (let i = 0; i < markets.length; i++) {
    const buyer = markets[i];
    const b = buyer.goods[good];
    let missing = b.need - b.made;
    if (missing <= 0) continue;
    for (const j of routes[i]) {
      const seller = markets[j];
      const s = seller.goods[good];
      const sent = Math.min(missing, s.made - s.need - s.outbound);
      if (sent <= 0) continue;
      s.outbound += sent;
      b.inbound += sent;
      buyer.partners.set(j + 1, (buyer.partners.get(j + 1) ?? 0) + sent);
      seller.partners.set(i + 1, (seller.partners.get(i + 1) ?? 0) + sent);
      missing -= sent;
      if (missing <= 0) break;
    }
  }
  for (const m of markets) {
    const b = m.goods[good];
    b.price = Math.round(100 * Math.min(2, Math.max(0.6, 2 - supplied(b))));
  }
}

export function clearMarkets(w: World): Market[] {
  const markets = w.live.map((_, i) => produce(w, i));
  const routes = w.neighbours.map((set, i) => {
    const a = i + 1;
    return [...set].filter((b) => w.alive(b) && !w.atWar(a, b) && w.relation(a, b) > -50)
      .sort((b, c) => w.relation(a, c) - w.relation(a, b) || b - c)
      .map((b) => b - 1);
  });
  exchange(markets, routes, "grain");
  exchange(markets, routes, "iron");
  for (const m of markets) {
    const { iron, tools } = m.goods;
    const yieldPerBatch = m.wonder?.id === "factory" ? m.wonder.value : 1;
    tools.made = Math.max(0, Math.min(iron.need, iron.made + iron.inbound - iron.outbound)) * yieldPerBatch;
    m.jobs.idle = Math.round(m.jobs.smiths * (1 - Math.min(1, supplied(iron))));
    m.jobs.smiths -= m.jobs.idle;
  }
  exchange(markets, routes, "tools");
  return markets;
}

/** Goods change real output and food capacity. Private merchants keep export proceeds. */
export function marketEffects(m: Market) {
  const grain = Math.min(1, supplied(m.goods.grain));
  const tools = Math.min(1, supplied(m.goods.tools));
  const exports = goods.reduce((sum, g) => sum + m.goods[g].outbound, 0);
  return {
    food: Math.round(35 * (grain - 1)),
    productivity: Math.round(8 * tools),
    exports: Math.round(5 * Math.min(1, exports / Math.max(0.001, m.goods.grain.need * 0.25))),
  };
}

export function applyMarket(m: Market, policy: Policy | undefined, mods: NonNullable<LiveState["mods"]>, output: NonNullable<LiveState["output"]>): void {
  const effects = marketEffects(m);
  if (m.wonder) {
    const label = m.wonder.name;
    const set = wonderMods(m.wonder);
    if (set) mods.push({ label, set });
    const share = wonderIncome(m) / 100;
    if (share) output.push({ label, share });
  }
  if (effects.food) mods.push({ label: "Grain shortage", set: { food: { kind: "pct", amount: effects.food / 100 } } });
  if (effects.productivity) output.push({ label: "Tools in use", share: effects.productivity / 100 });
  if (effects.exports) output.push({ label: "Export orders", share: effects.exports / 100 });
  const tax = levies[policy?.tax ?? "standard"];
  if (tax) mods.push({ label: tax.label + " taxes", set: tax.mods });
}
