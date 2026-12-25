import { branches, fields, learningRates } from "../sim/discoveries.ts";
import type { World } from "../sim/world.ts";

/** Build's discovery tab is a report. Looking at it never advances research. */
export function discoveriesHtml(w: World, open: boolean): string {
  const i = w.mineId - 1;
  const l = w.live[i];
  const total = fields.reduce((n, field) => n + branches[field].steps.length, 0);
  const known = fields.reduce((n, field) => n + (l.knowledge?.[field]?.years.length ?? 0), 0);
  const tabs = `<div class="gp-work-tabs">
    <button class="gp-btn${open ? "" : " primary"}" data-works="construction" aria-pressed="${!open}">Buildings</button>
    <button class="gp-btn${open ? " primary" : ""}" data-works="discoveries" aria-pressed="${open}">Discoveries <small>${known}/${total}</small></button>
  </div>`;
  if (!open) return tabs;
  const rates = learningRates(l, w.markets[i], w.warsOf(w.mineId).length > 0);
  const active: { name: string; benefit: string; year: number }[] = [];
  const upcoming = fields.map((field) => {
    const { title, hint, steps } = branches[field];
    const { years, progress } = l.knowledge?.[field] ?? { years: [], progress: 0 };
    years.forEach((year, index) => active.push({ ...steps[index], year }));
    const next = steps[years.length];
    if (!next) return "";
    const percent = Math.floor(100 * progress / next.cost);
    const months = Math.ceil(12 * (next.cost - progress) / rates[field]);
    const forecast = w.year + Math.floor((w.month + months) / 12);
    const timing = w.year < next.year ? `Opens in ${next.year}` : `${percent}% · circa ${forecast}`;
    return `<section class="gp-learning">
      <div><span class="gp-kicker">${title}</span><span>${timing}</span></div>
      <strong>${next.name}</strong> · <span class="gp-b-eff">${next.benefit}</span>
      <progress max="${next.cost}" value="${progress}" aria-label="${next.name}"></progress>
      <div class="gp-b-cost">${hint}</div>
    </section>`;
  }).join("");
  active.sort((a, b) => b.year - a.year);
  return tabs + (upcoming
    ? `<p class="gp-b-cost">Your people learn automatically. Schools and development help every field. Estimates follow current activity.</p>${upcoming}`
    : "<strong>All discoveries in use</strong>") +
    `<h3>In use · ${known}</h3>` + (active.map(({ name, benefit, year }) =>
      `<div class="gp-b-cost">${year} · <b>${name}</b> · <span class="gp-b-eff">${benefit}</span></div>`
    ).join("") || '<span class="gp-b-cost">Your first discovery will appear here and in World news.</span>');
}
