import { ArmyLayer } from "../render/armyLayer.ts";
import { buildingArt } from "../render/buildingArt.ts";
import type { WorldLayer } from "../render/worldLayer.ts";
import type { Camera } from "../render/camera.ts";
import type { World } from "../sim/world.ts";
import { escapeHtml } from "./uiBits.ts";
import { badge } from "./icons.ts";

/** Screen-space details follow moving tokens as well as the mouse. */
export class MapInspector {
  private hint = document.createElement("aside");
  private marker = document.createElement("div");
  private pin?: number;
  private timer = 0;
  private previous = "";

  constructor(private camera: Camera, private sites: WorldLayer, private armies: ArmyLayer) {
    this.hint.id = "map-hint";
    this.marker.id = "map-pin";
    this.hint.hidden = this.marker.hidden = true;
    this.hint.setAttribute("role", "tooltip");
    this.marker.setAttribute("aria-hidden", "true");
    document.body.append(this.hint, this.marker);
  }

  locate(at: number): void {
    this.pin = at;
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.pin = undefined;
      this.marker.hidden = true;
    }, 4200);
  }

  private describe(w: World, sx: number, sy: number): string {
    const flag = this.armies.hit(sx, sy);
    if (flag) {
      const unit = this.armies.tokens.find(t => t.nation === flag.nation && t.army === flag.army);
      if (!unit) return "";
      const where = unit.front ? w.name(unit.front) + " front" : unit.army ? "Home" : "Reserve";
      const stance = { attack: "Attacking", hold: "Holding", defend: "Defending", reserve: "Training" }[unit.stance];
      return `${badge("swords", "#efbc7d")}<div><b>${escapeHtml(w.name(unit.nation))} · ${escapeHtml(unit.name)}</b>
        <span>${ArmyLayer.troopsText(unit)} troops · ${unit.divisions} divisions</span>
        <small>${stance} · ${escapeHtml(where)}</small></div>`;
    }
    const group = this.sites.hitTest(sx, sy);
    if (!group?.length) return "";
    const main = group[0];
    const spec = w.buildingSpec(main.id);
    const status = main.building ? `Building · ${main.monthsLeft} mo left` : "In operation";
    const lines = group.slice(1, 5).map(s =>
      `<span>${escapeHtml(w.buildingSpec(s.id)?.name ?? s.id)} · ${s.building ? s.monthsLeft + " mo left" : "Built"}</span>`);
    if (group.length > 5) lines.push(`<span>+ ${group.length - 5} nearby</span>`);
    return `<div class="site-art">${buildingArt(main.id)}</div>
      <div><b>${escapeHtml(spec?.name ?? main.id)} · ${escapeHtml(w.name(main.nation))}</b>
      <small>${status}</small>${lines.join("") || `<span>${escapeHtml(spec?.about ?? "")}</span>`}
      <span>Click to inspect</span></div>`;
  }

  update(w: World, pointer: [number, number] | null, tool: string): void {
    const c = this.camera;
    if (this.pin !== undefined) {
      const { width, wraps } = w.opts.map;
      let dx = this.pin % width + 0.5 - c.x;
      if (wraps) dx -= Math.round(dx / width) * width;
      const x = c.viewWidth/2 + dx*c.zoom;
      const y = c.viewHeight/2 + (Math.floor(this.pin / width) + 0.5 - c.y)*c.zoom;
      this.marker.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
      this.marker.hidden = false;
    }
    const html = pointer ? (tool ? `<b>${escapeHtml(tool)}</b>` : this.describe(w, ...pointer)) : "";
    if (html !== this.previous) {
      this.hint.innerHTML = this.previous = html;
      this.hint.hidden = !html;
    }
    if (!pointer || !html) return;
    const [sx, sy] = pointer;
    const right = sx + 320 < c.viewWidth;
    const below = sy < c.viewHeight - 190;
    this.hint.style.transform = `translate(${Math.round(sx + (right ? 20 : -20))}px,${Math.round(sy + (below ? 24 : -24))}px) translate(${right ? "0" : "-100%"},${below ? "0" : "-100%"})`;
  }
}
