import "./council.css";
import { goods, levies, marketEffects, priorities, supplied } from "../sim/markets.ts";
import type { World } from "../sim/world.ts";
import { escapeHtml } from "./uiBits.ts";
import { compactNumber } from "../game/numbers.ts";

function chooser(key: string, heading: string, choices: Record<string, { label: string; hint: string }>, active: string): string {
  const buttons = Object.entries(choices).map(([id, c]) =>
    `<button type="button" class="gp-btn${id === active ? " primary" : ""}" data-policy="${key}" data-choice="${id}"
       title="${escapeHtml(c.hint)}" aria-pressed="${id === active}">${escapeHtml(c.label)}</button>`).join("");
  return `<h3>${heading}</h3><div class="council-options">${buttons}</div><div class="council-note">${escapeHtml(choices[active].hint)}</div>`;
}

export function councilHtml(w: World): string {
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
    : m.jobs.idle ? "A lack of iron leaves smiths idle. Seek friendly neighbours with surplus ore."
    : supplied(m.goods.tools) < 0.995 ? "Tools are scarce. Build workshops or prioritise forges."
    : "Local production and trade meet demand.";
  return `
    <div class="gp-works"><span>Net <b>${escapeHtml(s.net.text)}</b></span><span>Popularity <b>${escapeHtml(s.popularity.text)}</b></span></div>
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
    <div class="council-note">Smiths turn each batch of iron into one batch of tools. People trade spare goods across peaceful borders above −50 relations.</div>
    <div>${routes ? "Top partners · " + routes : "No active routes"}</div>`;
}
