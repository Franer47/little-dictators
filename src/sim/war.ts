// Wars with front lines (milestone 5). Every month:
// - each side's armies clash: the war score moves toward the stronger side, and the armies on
//   the fronts lose troops (fewer when they dig in, see armies.ts);
// - along every front (each pair of enemies) the armies there fight: a side whose attacking
//   armies beat the other's defence pushes into its land, pixel by pixel: the bigger its edge,
//   the further. Terrain slows it (mountains, highlands, rivers cost more), and so does the
//   player's "Defend" paint. "War goal" paint directs the breach. Conquered land
//   belongs to the conqueror at once.
// When one side is clearly winning (or the war drags on too long) peace is signed: everyone
// keeps what they hold, and the winner may also get tribute, or all of a small loser.
// The numbers are in public/data/eras/<era>-sim.json ("war", "peace").

import { approach, advanceWave, surrenderWave, type Approach } from "./occupation.ts";
import { middleOf } from "./fronts.ts";
import { enemiesOf, frontPower } from "./armies.ts";
import { stabilityEvent } from "./stability.ts";
import type { War, World } from "./world.ts";

export interface PeaceTerms {
  text: string;
}

/** What a peace would give on top of the land already held, worked out without signing it. */
export interface Terms {
  winner: number;
  loser: number;
  kind: "draw" | "tribute" | "annex";
  /** km² of the loser's land the winner takes in the peace (annex only). */
  km: number;
  /** Reachable surrender area, in front-to-back order. */
  wave?: number[];
  partial?: boolean;
}

/**
 * The terms the current war score gives: below 'tributeAt' nothing more (everyone keeps what
 * they hold). From 'tributeAt' the loser pays tribute. From 'annexAt' a small
 * loser surrenders every connected territory reached by the winner's army.
 */
export function peaceTerms(w: World, war: War): Terms {
  const p = w.sim.peace;
  const attackersWon = war.score >= 0;
  const score = Math.abs(war.score);
  const winner = attackersWon ? war.attackers[0] : war.defenders[0];
  const loser = attackersWon ? war.defenders[0] : war.attackers[0];
  const none: Terms = { winner, loser, kind: "draw", km: 0 };
  if (!winner || !loser || score < p.tributeAt) return none;
  const { territory } = w.opts;
  const loserKm = territory.holding(loser)?.area ?? 0;
  const winnerKm = territory.holding(winner)?.area ?? 0;
  if (!territory.holding(loser)?.pixels.length || !territory.holding(winner)?.pixels.length) return none;
  if (score >= p.annexAt && loserKm <= winnerKm * p.annexSize) {
    const wave = surrenderWave(w, winner, loser);
    if (wave.length) {
      const km = wave.reduce((sum, i) => sum + territory.areas[Math.floor(i / w.opts.map.width)], 0);
      return { ...none, kind: "annex", km, wave, partial: wave.length < territory.holding(loser)!.pixels.length };
    }
  }
  return { ...none, kind: "tribute" };
}

/** "you keep what you hold, and X pays you tribute" etc., for the Wars panel. */
export function describeTerms(w: World, t: Terms): string {
  const mine = w.mineId;
  const km = `${Math.round(t.km).toLocaleString("en-US")} km²`;
  const we = t.winner === mine;
  const p = w.sim.peace;
  switch (t.kind) {
    case "draw":
      return "everyone keeps the land they hold now, nothing more";
    case "tribute":
      return we
        ? `you keep the land you hold, and ${w.name(t.loser)} pays you ${Math.round(p.tributeShare * 100)}% of its income for ${p.tributeYears} years`
        : `${w.name(t.winner)} keeps what it holds, and you pay it tribute for ${p.tributeYears} years`;
    case "annex":
      if (t.partial) return `${we ? "you take" : w.name(t.winner) + " takes"} ${km} of connected land. Separate territories stay with ${w.name(t.loser)}`;
      return we ? `you take all of ${w.name(t.loser)} (${km})` : `${w.name(t.winner)} takes all of your land`;
  }
}

/** One month of every war: battles, losses, war score, the fronts moving, and peace where it's due. */
export function fightWars(w: World): void {
  const rules = w.sim.war;
  const peace = w.sim.peace;
  // Resolve every front from the same snapshot. A division taking losses on one front
  // cannot change the apparent strength of its nation's other armies mid-month.
  const fights: { war: War; a: number; d: number; sa: number; sd: number; winner: number; loser: number; advance: number; front: Approach }[] = [];
  const edge = (attack: number, guard: number): number => attack > guard ? (attack - guard) / (attack + guard) : 0;
  for (const war of [...w.wars]) {
    war.attackers = war.attackers.filter((id) => w.alive(id));
    war.defenders = war.defenders.filter((id) => w.alive(id));
    if (!war.attackers.length || !war.defenders.length) {
      w.wars = w.wars.filter((x) => x !== war);
      continue;
    }
    war.months++;
    let ours = 0;
    let theirs = 0;
    for (const a of war.attackers) for (const d of war.defenders) {
      const pa = frontPower(w, a, d);
      const pd = frontPower(w, d, a);
      if (!pa.attack && !pd.attack) continue;
      // A defensive stand can win the battle and war score, but never advances.
      // If both sides attack, count the two assaults equally.
      const guardA = pa.defence * (1 + defence(w, a));
      const guardD = pd.defence * (1 + defence(w, d));
      const attempts = pa.attack && pd.attack ? 2 : 1;
      const sa = (pa.attack + (pd.attack ? guardA : 0)) / attempts;
      const sd = (pd.attack + (pa.attack ? guardD : 0)) / attempts;
      const ea = edge(pa.attack, guardD);
      const ed = edge(pd.attack, guardA);
      const [winner, loser, advance] = ea >= ed ? [a, d, ea] : [d, a, ed];
      const front = approach(w, winner, loser);
      if (!front) continue;
      ours += sa;
      theirs += sd;
      fights.push({ war, a, d, sa, sd, winner, loser, advance, front });
    }
    if (ours + theirs > 0) {
      const balance = (ours - theirs) / (ours + theirs);
      war.score = Math.max(-100, Math.min(100, war.score + balance * rules.scorePerMonth));
    }
  }

  w.battles = [];
  const loss = (own: number, other: number): number =>
    Math.min(rules.maxLosses, rules.losses * Math.sqrt(other / Math.max(1, own)));
  const moved = new Set<number>();
  for (const { war, a, d, sa, sd, winner, loser, advance, front } of fights) {
    const lostA = bleed(w, a, d, loss(sa, sd));
    const lostD = bleed(w, d, a, loss(sd, sa));
    // A previous ally may already have taken this sector. Recheck before moving.
    const current = moved.has(a) || moved.has(d) ? approach(w, winner, loser) : front;
    const taken = current && advance >= rules.deadZone && advance > 0
      ? advanceWave(w, war, winner, loser, advance, current) : [];
    const { map, territory } = w.opts;
    const area = taken.reduce((sum, i) => sum + territory.areas[Math.floor(i / map.width)], 0);
    const at = taken.length ? middleOf(map, taken) : current?.crossing ? middleOf(map, current.line) : undefined;
    w.battles.push({ warId: war.id, area, at, a, d, winner: taken.length ? winner : 0, edge: advance, lostA, lostD });
    if (taken.length) {
      occupy(w, winner, loser, taken);
      moved.add(a);
      moved.add(d);
    }
  }
  // Peace: when one side is clearly winning, or the war drags on. When the player's nation is
  // the one winning, the player decides when to stop (Make peace) and keeps conquering till then.
  for (const war of [...w.wars]) {
    const winnerIsMine = (war.score >= 0 ? war.attackers[0] : war.defenders[0]) === w.mineId && w.mineId > 0;
    const decided = !winnerIsMine && Math.abs(war.score) >= peace.winAt && war.months >= peace.minMonths;
    const tired = war.months >= peace.maxMonths * (winnerIsMine ? 2 : 1);
    // A long war going nowhere may just stop, but not the player's own (they decide).
    const playerIn = [...war.attackers, ...war.defenders].includes(w.mineId);
    const shrug = !playerIn && war.months >= 12 && Math.abs(war.score) < 15 && w.rng.next() < 0.03;
    if (decided || tired || shrug) makePeace(w, war);
  }
}

/** A nation's defence as a bonus (0.5 = +50%). */
function defence(w: World, id: number): number {
  return (w.sheets[id - 1]?.stats.defence.value ?? 0) / 100;
}

/**
 * Losses hit the armies on this front. Home guards share their risk across all fronts.
 * Losing one percent of ready troops costs a point of morale, which recovers over time.
 */
function bleed(w: World, id: number, enemy: number, share: number): number {
  const l = w.live[id - 1];
  const stances = w.sim.army.stances;
  const rate = new Map<number, number>();
  const homeLoss = share / (3 * Math.max(1, enemiesOf(w, id).length));
  for (const a of l.armies ?? []) {
    if (a.front === enemy) rate.set(a.id, share * stances[a.stance].losses);
    else if (a.front === 0) rate.set(a.id, homeLoss);
  }
  let lost = 0;
  let ready = 0;
  for (const d of l.divisions) {
    if (d.training > 0) continue;
    ready += d.troops;
    const cut = d.troops * (rate.get(d.army ?? 0) ?? 0);
    d.troops -= cut;
    lost += cut;
  }
  if (lost > 0) l.fatigue = Math.min(40, (l.fatigue ?? 0) + 100 * lost / ready);
  return lost;
}

/** Resolve battles and surrender through the same transfer and repaint path. */
function occupy(w: World, winner: number, loser: number, taken: number[]): void {
  if (loser === w.mineId) w.landChanged();
  infamyForLand(w, winner, taken);
  w.transferLand(taken, winner);
  w.lastConqueror.set(loser, winner);
  // Paint on land that changed hands no longer applies.
  for (const i of taken) w.paint[i] = 0;
  w.markChanged(taken);
  w.touch(winner);
  w.touch(loser);
}

/** Taking land costs infamy: 'infamyPerLand' × the land taken ÷ the taker's own land. */
function infamyForLand(w: World, winner: number, pixels: readonly number[]): void {
  const { territory, map } = w.opts;
  let km = 0;
  for (const i of pixels) km += territory.areas[(i / map.width) | 0];
  const own = territory.holding(winner)?.area ?? 0;
  if (own > 0) w.addInfamy(winner, (w.sim.ai.infamyPerLand * km) / own);
}


/** Ends a war on its current score: everyone keeps what they hold, plus the terms (see peaceTerms). */
export function makePeace(w: World, war: War): PeaceTerms {
  const p = w.sim.peace;
  const terms = peaceTerms(w, war);
  const { winner, loser } = terms;
  let text = `Peace: the ${war.name} ends; everyone keeps what they hold.`;
  if (terms.kind === "annex") {
    occupy(w, winner, loser, terms.wave!);
    text = terms.partial
      ? `Peace in the ${war.name}. ${w.name(winner)} gains ${Math.round(terms.km).toLocaleString("en-US")} km². ${w.name(loser)} keeps its separate territories.`
      : `Peace in the ${war.name}. ${w.name(winner)} takes all of ${w.name(loser)}.`;
  } else if (terms.kind === "tribute") {
    const income = Math.max(0, w.sheets[loser - 1]?.stats.income.value ?? 0);
    w.live[loser - 1].tributes.push({ to: winner, amount: income * p.tributeShare, yearsLeft: p.tributeYears });
    text = `Peace: ${w.name(winner)} wins the ${war.name}, keeps what it took, and ${w.name(loser)} pays it ${Math.round(p.tributeShare * 100)}% of its income for ${p.tributeYears} years.`;
  }
  // The winner's allies get a smaller tribute from the loser.
  if (terms.kind === "tribute") {
    const allies = (winner === war.attackers[0] ? war.attackers : war.defenders).filter((id) => id !== winner && w.alive(id));
    if (allies.length && w.alive(loser)) {
      const income = Math.max(0, w.sheets[loser - 1]?.stats.income.value ?? 0);
      for (const a of allies) w.live[loser - 1].tributes.push({ to: a, amount: (income * p.tributeShare) / 2, yearsLeft: p.tributeYears });
      text += ` Its allies (${allies.map((a) => w.name(a)).join(", ")}) get ${Math.round((p.tributeShare / 2) * 100)}% of ${w.name(loser)}'s income for ${p.tributeYears} years.`;
    }
  }
  // Winning lifts stability, losing hurts it (more for a bigger win); allies feel half of it.
  if (Math.abs(war.score) >= p.tributeAt) {
    const big = w.sim.stability.events.war * (0.4 + 0.6 * Math.min(1, Math.abs(war.score) / 100));
    const winners = winner === war.attackers[0] ? war.attackers : war.defenders;
    const losers = winner === war.attackers[0] ? war.defenders : war.attackers;
    for (const id of winners) stabilityEvent(w, id, "wars", id === winner ? big : big / 2);
    for (const id of losers) stabilityEvent(w, id, "wars", id === loser ? -big : -big / 2);
  }
  for (const id of [...war.attackers, ...war.defenders]) w.touch(id);
  w.peaceSigned(war, { text });
  return { text };
}
