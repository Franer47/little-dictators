import "./provincePanel.css";
import { type ProvincePlan, provinceColors } from "../sim/provinces.ts";
import type { World } from "../sim/world.ts";
import { escapeHtml } from "./uiBits.ts";

export function provincePanel(w: World, plan: ProvincePlan, painting: boolean, radius: number): string {
  const selected = plan.parts[plan.selected];
  const live = w.live[w.mineId - 1];
  const inPart = ({ at }: {at: number}): boolean => plan.membership.get(at) === plan.selected;
  const area = selected.pixels.reduce((km, i) => km + w.opts.territory.areas[Math.floor(i / plan.map.width)], 0);
  const button = (id: string, text: string, disabled = false, primary = false): string =>
    `<button type="button" class="gp-btn${primary ? " primary" : ""}" data-province="${id}" ${disabled ? "disabled" : ""}>${text}</button>`;
  const options = plan.parts.map((part, i) => i === plan.selected ? "" : `<option value="${i}">${escapeHtml(part.name)}</option>`).join("");
  return `<div class="pr-edit">
    <p class="gp-hint">Paused · Select a province on the map or below. Drag with the right button to pan.</p>
    <div class="pr-list">${plan.parts.map((part, i) => `<button type="button" data-province="pick-${i}" aria-pressed="${i === plan.selected}"><i style="background:${provinceColors[i % provinceColors.length]}"></i>${escapeHtml(part.name)}</button>`).join("")}</div>
    <div class="pr-line"><input aria-label="Province name" maxlength="32" value="${escapeHtml(selected.name)}">${button("rename", "Rename")}</div>
    <small>${Math.round(area).toLocaleString("en-US")} km² · ${live.towns?.filter(inPart).length ?? 0} towns · ${live.sites.filter(inPart).length} buildings</small>
    <div class="pr-line">${button("split", "Split in two", selected.pixels.length < 2)}${button("paint", painting ? "Stop painting" : "Paint borders", plan.parts.length < 2, painting)}</div>
    ${painting ? `<div class="pr-line">Brush ${[0, 1, 3, 6].map(r => button("radius-" + r, String(2*r+1), false, r === radius)).join("")}</div>
      <p class="gp-hint">Drag over your land to add it to the highlighted province. To remove the final pixel, merge the province.</p>` : ""}
    ${options ? `<div class="pr-line"><select aria-label="Province to absorb">${options}</select>${button("merge", "Absorb")}</div>` : ""}
    <p class="gp-hint">Borders change administration only. People, buildings and national borders stay in place.</p>
    <div class="pr-line">${button("apply", "Apply changes", false, true)}${button("cancel", "Cancel")}</div>
  </div>`;
}
