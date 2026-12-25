// Conditional results of the ability wheel. Only the original rolls are saved.
// The current owner of a building gets its benefit, including after conquest.
import type { Nation } from "./nation.ts";
import type { FactorId, ModSet } from "./stats.ts";

interface Rule {
  needs: "farm" | "workshop" | "school" | "war" | "debt";
  pair: ["economy" | "military", string];
  factor: FactorId;
  points: number;
  unit: string;
  percent?: boolean;
}

const rules: Record<string, Rule> = {
  hearth: { needs: "farm", pair: ["economy", "granaries"], factor: "food", points: 10, unit: "food", percent: true },
  guild: { needs: "workshop", pair: ["economy", "guilds"], factor: "adminCost", points: -12, unit: "administration costs", percent: true },
  roads: { needs: "war", pair: ["military", "watch"], factor: "defence", points: 10, unit: "defence" },
  mirror: { needs: "school", pair: ["military", "cadets"], factor: "armyQuality", points: 7, unit: "army quality" },
  phoenix: { needs: "debt", pair: ["economy", "banks"], factor: "taxRate", points: 15, unit: "tax collection", percent: true },
  veil: { needs: "war", pair: ["military", "levy"], factor: "soldierCost", points: -15, unit: "soldier costs", percent: true },
};

export interface Ability {
  name: string;
  active: boolean;
  doubledBy?: string;
  effect: string;
  condition: string;
  set: ModSet;
}

export function nationalAbility(nation: Nation, buildings: Record<string, number>, inDebt: boolean, atWar: boolean): Ability | undefined {
  const roll = nation.results.ability;
  if (!roll || roll.none || !Object.hasOwn(rules, roll.sliceId)) return undefined;
  const rule = rules[roll.sliceId];
  const { needs, pair, factor, percent } = rule;
  const partner = nation.results[pair[0]];
  const doubled = partner?.sliceId === pair[1] && !partner.none;
  const points = rule.points * (doubled ? 2 : 1);
  return {
    name: roll.label,
    active: needs === "war" ? atWar : needs === "debt" ? inDebt : buildings[needs] > 0,
    doubledBy: doubled ? partner.label : undefined,
    condition: needs === "war" ? "at war" : needs === "debt" ? "in debt" : `with a ${needs}`,
    effect: `${points > 0 ? "+" : "−"}${Math.abs(points)}${percent ? "%" : ""} ${rule.unit}`,
    set: { [factor]: percent ? { kind: "pct", amount: points / 100 } : { kind: "flat", amount: points } },
  };
}
