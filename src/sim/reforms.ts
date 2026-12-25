// Estates vote on changes to the law. A vote uses accumulated loyalty, not this
// month's policy switch. Every government must win a majority and pay the bill.
import type { LiveState, ModSet } from "../game/stats.ts";
import type { Decision, NationLive, World } from "./world.ts";

export const estates = ["Nobles", "Clergy", "Traders", "Farmers", "Officers"] as const;
type Estate = typeof estates[number];
export const reformIds = ["schools", "guilds", "forces"] as const;
export type ReformId = typeof reformIds[number];

interface Law {
  label: string;
  short: string;
  summary: string;
  building: string;
  months: number;
  interest: Record<Estate, number>;
  mods: ModSet;
}

export const reforms: Record<ReformId, Law> = {
  schools: {
    label: "Public schooling", short: "Schools", building: "school", months: 4,
    summary: "+12 development target · +5 popularity · +18% administration costs",
    interest: { Nobles: -8, Clergy: -12, Traders: 8, Farmers: 14, Officers: 3 },
    mods: { development: { kind: "flat", amount: 12 }, popularity: { kind: "flat", amount: 5 }, adminCost: { kind: "pct", amount: 0.18 } },
  },
  guilds: {
    label: "Guild charters", short: "Guilds", building: "market", months: 3,
    summary: "+12 trade · +10% tax collection · −5 popularity",
    interest: { Nobles: -12, Clergy: 3, Traders: 16, Farmers: -8, Officers: 2 },
    mods: { trade: { kind: "flat", amount: 12 }, taxRate: { kind: "pct", amount: 0.10 }, popularity: { kind: "flat", amount: -5 } },
  },
  forces: {
    label: "Professional forces", short: "Forces", building: "barracks", months: 5,
    summary: "+12 army quality · +18% soldier costs · −10% recruitment rate",
    interest: { Nobles: 10, Clergy: -5, Traders: 4, Farmers: -12, Officers: 15 },
    mods: { armyQuality: { kind: "flat", amount: 12 }, soldierCost: { kind: "pct", amount: 0.18 }, recruitRate: { kind: "pct", amount: -0.10 } },
  },
};

export interface Politics {
  laws: ReformId[];
  loyalty: Record<Estate, number>;
  nextVote?: number;
}

function initial(): Politics {
  return { laws: [], loyalty: { Nobles: 50, Clergy: 50, Traders: 50, Farmers: 50, Officers: 50 } };
}

const sign = (n: number) => n > 0 ? "+" + n : "−" + Math.abs(n);
const patronage: Record<Estate, string> = { Nobles: "fort", Clergy: "temple", Traders: "market", Farmers: "farm", Officers: "barracks" };

/** The panel asks for a breakdown. Monthly updates only need the number. */
export function loyaltyTarget(w: World, id: number, estate: Estate, reasons?: string[]): number {
  const l = w.live[id - 1];
  const stats = w.sheets[id - 1].stats;
  let target = 50;
  const add = (n: number, reason: string) => {
    target += n;
    if (n && reasons) reasons.push(`${sign(n)} ${reason}`);
  };
  const site = patronage[estate];
  add(Math.min(12, 4 * (l.buildings[site] ?? 0)), site);
  if (l.policy?.tax === "high") add(estate === "Officers" ? 5 : -10, "high taxes");
  if (l.policy?.tax === "relief") add(estate === "Officers" ? -4 : 10, "tax relief");
  if (l.policy?.priority === "grain") {
    if (estate === "Farmers" || estate === "Nobles") add(9, "fields");
    if (estate === "Traders") add(-6, "fields");
  }
  if (l.policy?.priority === "tools") {
    if (estate === "Traders" || estate === "Officers") add(8, "forges");
    if (estate === "Farmers") add(-8, "forges");
  }
  if (l.treasury < 0) add(-10, "debt");
  if (stats.food.value < l.population && (estate === "Farmers" || estate === "Clergy")) add(-12, "hunger");
  for (const key of l.politics?.laws ?? []) add(reforms[key].interest[estate], reforms[key].short);
  return Math.max(0, Math.min(100, target));
}

export function updateEstates(w: World, id: number): void {
  const p = w.live[id - 1].politics ??= initial();
  for (const estate of estates) {
    p.loyalty[estate] += (loyaltyTarget(w, id, estate) - p.loyalty[estate]) / 8;
  }
}

export function applyReforms(l: NationLive, mods: NonNullable<LiveState["mods"]>): void {
  const p = l.politics;
  if (!p) return;
  for (const key of p.laws) mods.push({ label: reforms[key].label, set: reforms[key].mods });
  for (const estate of estates) {
    if (Math.round(p.loyalty[estate]) < 35) mods.push({ label: `${estate} resist`, set: { stability: { kind: "flat", amount: -4 } } });
  }
}

export function ballot(w: World, id: number, key: ReformId) {
  const l = w.live[id - 1];
  const p = l.politics ?? initial();
  const law = reforms[key];
  const repeal = p.laws.includes(key);
  const votes = estates.map((estate) => {
    const loyalty = Math.round(p.loyalty[estate]);
    const interest = law.interest[estate] * (repeal ? -1 : 1);
    return { estate, loyalty, interest, yes: loyalty + interest >= 50 };
  });
  const support = votes.filter((v) => v.yes).length;
  const cost = Math.max(1, Math.ceil(w.sheets[id - 1].stats.income.value * (repeal ? 1 : law.months) / 12));
  const wait = (p.nextVote ?? 0) - w.absMonth;
  const site = w.buildingSpec(law.building)?.name ?? law.building;
  const blocked = [
    !repeal && !l.buildings[law.building] && `Requires a completed ${site}`,
    wait > 0 && `Next vote in ${wait} mo`,
    support < 3 && "Needs 3 votes",
    cost > l.treasury && "Insufficient funds",
  ].filter(Boolean).join(" · ");
  return { repeal, cost, votes, support, blocked };
}

function pass(w: World, id: number, key: ReformId): Decision {
  const l = w.live[id - 1];
  if (!l?.alive) return { ok: false, reason: "No government in office." };
  const b = ballot(w, id, key);
  if (b.blocked) return { ok: false, reason: b.blocked };
  const p = l.politics ??= initial();
  l.treasury -= b.cost;
  if (b.repeal) p.laws = p.laws.filter((k) => k !== key);
  else p.laws.push(key);
  p.nextVote = w.absMonth + 36;
  w.touch(id);
  const reason = `${w.name(id)} ${b.repeal ? "repealed" : "adopted"} ${reforms[key].label} by ${b.support} votes to ${5 - b.support}.`;
  w.log("info", reason, [id]);
  return { ok: true, reason };
}

export function vote(w: World, key: ReformId): Decision {
  const result = pass(w, w.mineId, key);
  if (result.ok) w.recompute(false);
  return result;
}

/** Once a year, consider the most urgent affordable reform before new construction. */
export function considerReforms(w: World, id: number): void {
  const l = w.live[id - 1];
  if (id === w.mineId || !l.alive || (l.politics?.nextVote ?? 0) > w.absMonth) return;
  const s = w.sheets[id - 1].stats;
  const threatened = w.warsOf(id).length > 0 || !!l.plan;
  const priorities: ReformId[] = threatened ? ["forces", "guilds", "schools"] : ["schools", "guilds", "forces"];
  const deficit = s.net.value < 0;
  for (const key of priorities) {
    const active = l.politics?.laws.includes(key);
    if (active && (!deficit || key === "guilds" || (key === "forces" && threatened))) continue;
    if (!active && ((deficit && key !== "guilds") || (key === "forces" && !threatened && s.aggression.value < 55))) continue;
    const b = ballot(w, id, key);
    if (b.blocked || l.treasury - b.cost < s.upkeep.value / 4) continue;
    pass(w, id, key);
    break;
  }
}
