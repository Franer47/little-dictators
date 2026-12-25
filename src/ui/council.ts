import "./council.css";
import { goods, levies, marketEffects, priorities, supplied } from "../sim/markets.ts";
import { money, type World } from "../sim/world.ts";
import { ballot, loyaltyTarget, reformIds, reforms, type ReformId } from "../sim/reforms.ts";
import { escapeHtml } from "./uiBits.ts";
import { compactNumber } from "../game/numbers.ts";
import { wonderIncome } from "../sim/wonders.ts";
import { learningRates } from "../sim/discoveries.ts";

function chooser(key: string, heading: string, choices: Record<string, { label: string; hint: string }>, active: string): string {
  const buttons = Object.entries(choices).map(([id, c]) =>
    `<button type="button" class="gp-btn${id === active ? " primary" : ""}" data-policy="${key}" data-choice="${id}"
       title="${escapeHtml(c.hint)}" aria-pressed="${id === active}">${escapeHtml(c.label)}</button>`).join("");
  return `<h3>${heading}</h3><div class="council-options">${buttons}</div><div class="council-note">${escapeHtml(choices[active].hint)}</div>`;
}

export function councilHtml(w: World, law: ReformId | null): string {
  return `<div class="council-options council-tabs">
    <button type="button" data-council="economy" aria-pressed="${!law}">Economy</button>
    <button type="button" data-council="laws" aria-pressed="${!!law}">Reforms</button>
  </div>` + (law ? reformsHtml(w, law) : economyHtml(w));
}

function reformsHtml(w: World, key: ReformId): string {
  const id = w.mineId;
  const nation = w.live[id - 1];
  const law = reforms[key];
  const b = ballot(w, id, key);
  const buttons = reformIds.map((k) => `<button type="button" data-law="${k}" class="gp-btn${k === key ? " primary" : ""}"
    aria-pressed="${k === key}" title="${reforms[k].label}">${nation.politics?.laws.includes(k) ? "✓ " : ""}${reforms[k].short}</button>`).join("");
  const rows = b.votes.map(({ estate, loyalty, interest, yes }) => {
    const reasons: string[] = [];
    const target = loyaltyTarget(w, id, estate, reasons);
    return `<tr>
      <th scope="row">${estate}</th><td${loyalty < 35 ? ' class="opposed"' : ""}>${loyalty} → ${target}</td>
      <td>${interest > 0 ? "+" : ""}${interest}</td><td class="${yes ? "support" : "opposed"}">${yes ? "Yes" : "No"}</td>
    </tr><tr><td class="estate-reasons" colspan="4">${reasons.length ? escapeHtml(reasons.join(" · ")) : "Neutral"}${loyalty < 35 ? " · −4 stability target" : ""}</td></tr>`;
  }).join("");
  return `
    <div class="council-options">${buttons}</div>
    <h3>${law.label}${b.repeal ? " · in force" : ""}</h3>
    <div>${b.repeal ? "Repeal removes these effects. " : ""}${law.summary}</div>
    <div class="gp-works"><span>Treasury <b>${money(nation.treasury)}</b></span><span>Votes <b>${b.support}/5</b></span></div>
    <button type="button" class="gp-btn council-vote" data-vote="${key}" ${b.blocked ? "disabled" : ""}>${b.repeal ? "Repeal" : "Enact"} · ${money(b.cost)}</button>
    <div class="council-note">${b.blocked ? escapeHtml(b.blocked) + ". " : ""}Three votes pass a law. Votes are three years apart.</div>
    <table class="council-goods council-estates"><thead><tr><th>Estate</th><th>Loyalty → goal</th><th>Interest</th><th>Vote</th></tr></thead>
      <tbody>${rows}</tbody></table>
    <div class="council-note">Loyalty + interest of 50 wins a vote. Loyalty moves monthly from its current level toward 50 plus the changes below each estate. Below 35, resistance lowers stability.</div>`;
}

function wonderHtml(w: World, i: number): string {
  const m = w.markets[i];
  const a = m.wonder;
  if (!a) return "";
  const site = w.buildingSpec(a.site)?.name ?? a.site;
  const s = w.sheets[i].stats;
  const income = `+${wonderIncome(m)}% base GDP now`;
  const status = a.boosted ? `Boost active · ${site}` : `Build ${site} to boost`;
  let effect: string, detail: string;
  switch (a.id) {
    case "factory":
      effect = `${a.value} tools per iron · +50% iron capacity · +20% grain demand`;
      detail = `${income}. Iron supply earns up to +${a.boosted ? 20 : 12}%. Export a month's domestic tool demand for another +10%.`;
      if (!a.boosted) detail += " A mine unlocks 3 tools per iron and a 20% cap.";
      break;
    case "volcano":
      effect = `+${a.value}% grain · +${a.boosted ? 35 : 20}% food capacity · −10 stability target`;
      detail = `Stability ${s.stability.text}. ${a.boosted ? "Build temples to ease unrest." : "A farm unlocks +100% grain and +35% capacity."}`;
      break;
    case "library": {
      effect = `+${a.value}% learning in all fields · +25% administration costs`;
      const rates = learningRates(w.live[i], m, w.warsOf(i + 1).length > 0);
      detail = `Industry ${rates.industry.toFixed(2)} points/year. ${a.boosted ? "See Build → Discoveries for forecasts." : "A school doubles learning."}`;
      break;
    }
    case "wall":
      effect = `+${a.value} defence · +20% soldier costs`;
      detail = `Defence ${s.defence.text} · upkeep ${s.upkeep.text}. ${a.boosted ? "Hold the front to protect your forts." : "A fort raises the bonus to +40."}`;
      break;
    case "sky":
      effect = `+${a.value} trade · +${a.boosted ? 8 : 5}% base GDP per partner (max 2) · +20% administration costs`;
      detail = `${m.partners.size} active partners · ${income}. ${a.boosted ? "Trade surpluses with peaceful neighbours." : "A market unlocks +40 trade and +8% per partner."}`;
      break;
    case "clock": {
      effect = `New projects take ${a.boosted ? "half" : "two thirds"} the time (round up) · +50% tool demand`;
      const example = w.buildingSpec("workshop");
      const duration = example ? `Workshop ${w.buildMonths(i + 1, example)} months. ` : "";
      detail = duration + (a.boosted ? "Prioritise forges to keep up with demand." : "A workshop halves build times for later projects.");
      break;
    }
  }
  return `<section class="council-wonder"><strong>${a.name}</strong>
    <div>${escapeHtml(effect)}</div><div class="council-note">${escapeHtml(detail)}</div>
    <b class="${a.boosted ? "boosted" : "council-effect"}">${escapeHtml(status)}</b></section>`;
}

function economyHtml(w: World): string {
  const i = w.mineId - 1;
  const m = w.markets[i];
  const policy = w.live[i].policy;
  const s = w.sheets[i].stats;
  const fmt = (v: number) => compactNumber(v, w.opts.stats.numberSuffixes);
  const amount = (v: number) => v < 100 ? String(Number(v.toFixed(v < 1 ? 2 : 1))) : fmt(Math.round(v));
  const rows = goods.map((g) => {
    const b = m.goods[g];
    const net = b.inbound - b.outbound;
    return `<tr class="${supplied(b) < 0.995 ? "short" : ""}">
      <th scope="row">${g}</th><td>${amount(b.made)}</td><td>${amount(b.need)}</td>
      <td title="Imports (+) or exports (−)">${net ? (net > 0 ? "+" : "−") + amount(Math.abs(net)) : "–"}</td>
      <td>${b.price}</td></tr>`;
  }).join("");
  const f = marketEffects(m);
  const partners = [...m.partners].sort((a, b) => b[1] - a[1]);
  const routes = partners.slice(0, 3).map(([id]) => `<button type="button" class="gp-link" data-nation="${id}">${escapeHtml(w.name(id))}</button>`).join(" · ");
  const advice = f.food < 0 ? "Grain is scarce. Prioritise fields or build farms."
    : m.jobs.idle ? "A lack of iron leaves smiths idle. Build an iron mine or seek friendly neighbours with surplus ore."
    : supplied(m.goods.tools) < 0.995 ? "Tools are scarce. Build workshops or prioritise forges."
    : "Local production and trade meet demand.";
  return `
    <div class="gp-works"><span>Net <b>${escapeHtml(s.net.text)}</b></span><span>Popularity <b>${escapeHtml(s.popularity.text)}</b></span></div>
    ${wonderHtml(w, i)}
    ${chooser("tax", "Taxes", levies, policy?.tax ?? "standard")}
    ${chooser("priority", "Work priority", priorities, policy?.priority ?? "balanced")}
    <h3>Monthly market</h3>
    <table class="council-goods"><thead><tr><th>Goods</th><th>Made</th><th>Need</th><th>Trade</th><th>Price</th></tr></thead>
      <tbody>${rows}</tbody></table>
    <div class="council-note">Batches · + imports, − exports · 100 is a normal price.</div>
    <div class="council-effect">${f.food < 0 ? `−${-f.food}% food · ` : ""}+${f.productivity}% base GDP from tools · +${f.exports}% from exports</div>
    <div>${advice}</div>
    <h3>Work & trade</h3>
    <div>${fmt(m.jobs.farmers)} farmers · ${fmt(m.jobs.miners)} miners · ${fmt(m.jobs.smiths)} smiths${m.jobs.idle ? ` · ${fmt(m.jobs.idle)} idle smiths` : ""}</div>
    <div class="council-note">Each iron batch yields ${m.wonder?.id === "factory" ? m.wonder.value + " tool batches" : "one tool batch"}. People trade spare goods across peaceful borders above −50 relations.</div>
    <div>${routes ? "Top partners · " + routes : "No active routes"}</div>`;
}
