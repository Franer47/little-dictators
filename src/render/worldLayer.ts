// What the running world shows on the map besides land and flags: crossed swords at the middle
// of every war's front (bigger and red when your nation is in it), and buildings where they
// stand (when zoomed in; ones still being built are faded).

import type { MapOverlay, MapView } from "./mapRenderer.ts";
import { icon } from "../ui/icons.ts";
import { buildingArt } from "./buildingArt.ts";
import { mapDisplay } from "./mapDisplay.ts";

export interface WarMark {
  x: number;
  y: number;
  mine: boolean;
}

/** A war being planned: where the planner masses its troops, in its colour. */
export interface PlanMark {
  x: number;
  y: number;
  color: string;
  /** Aimed at you (or yours): drawn bigger. */
  mine: boolean;
}

export interface BuildingMark {
  x: number;
  y: number;
  /** Building spec and owning nation. */
  id: string;
  nation: number;
  monthsLeft?: number;
  /** Elapsed fraction, from 0 to 1. */
  progress?: number;
  /** Still being built. */
  building: boolean;
  mine: boolean;
}

interface Box { x: number; y: number; width: number; height: number; site?: boolean }
interface Group {
  x: number; y: number; anchorX: number; anchorY: number;
  radius: number;
  marks: BuildingMark[];
}

/** Screen coordinates are CSS pixels, including on high-DPI displays. */
export function layoutSites(sites: BuildingMark[], v: MapView, reserved: Box[]): Group[] {
  const zoom = v.scale / v.dpr;
  if (zoom < 2.5) return [];
  const width = v.screenWidth / v.dpr, height = v.screenHeight / v.dpr;
  const visible: { mark: BuildingMark; x: number; y: number }[] = [];
  for (const mark of sites) {
    if (!mark.mine && zoom < 6) continue;
    const y = v.offsetY / v.dpr + (mark.y + 0.5) * zoom;
    if (y < -20 || y > height + 20) continue;
    for (const k of v.copies) {
      const x = v.offsetX / v.dpr + (mark.x + 0.5 + k * v.mapWidth) * zoom;
      if (x >= -20 && x <= width + 20) visible.push({ mark, x, y });
    }
  }
  const rank = (b: BuildingMark) => Number(b.mine) * 2 + Number(b.building);
  visible.sort((a, b) => rank(b.mark) - rank(a.mark));
  const groups: Group[] = [];
  for (const { mark, x, y } of visible) {
    const r = Math.min(mark.mine ? 21 : 17, (mark.mine ? 10 : 6) + zoom * 0.9);
    // Never absorb a neighbour's project into a domestic tooltip.
    const group = groups.find(g => g.marks[0].nation === mark.nation &&
      (Math.hypot(g.anchorX - x, g.anchorY - y) < r + g.radius + 5 || Math.hypot(g.x - x, g.y - y) < r + g.radius + 5));
    if (group) { group.marks.push(mark); continue; }
    const gap = r + 5;
    const clear = (cx: number, cy: number) =>
      !reserved.some(p => Math.abs(p.x - cx) < p.width/2 + gap && Math.abs(p.y - cy) < p.height/2 + gap)
      && !groups.some(g => Math.hypot(g.x - cx, g.y - cy) < g.radius + gap + 2);
    let cx = x, cy = y;
    if (!clear(cx, cy)) {
      if (!mark.mine) continue;
      // Tiny capitals can sit entirely under their wonder or name. Use a short
      // leader to the nearest free side, prioritising projects under construction.
      let best = mark.building ? 128 : 84;
      const tryAt = (tx: number, ty: number) => {
        if (tx < gap || ty < gap || tx > width - gap || ty > height - gap) return;
        const d = Math.hypot(tx - x, ty - y);
        if (d < best && clear(tx, ty)) { cx = tx; cy = ty; best = d; }
      };
      for (const p of reserved) {
        tryAt(x, p.y + p.height/2 + gap + 1);
        tryAt(x, p.y - p.height/2 - gap - 1);
        tryAt(p.x + p.width/2 + gap + 1, y);
        tryAt(p.x - p.width/2 - gap - 1, y);
      }
      if (cx === x && cy === y) continue;
    }
    groups.push({ x: cx, y: cy, anchorX: x, anchorY: y, radius: r, marks: [mark] });
  }
  return groups;
}

export class WorldLayer implements MapOverlay {
  wars: WarMark[] = [];
  plans: PlanMark[] = [];
  buildings: BuildingMark[] = [];
  /** Shared with LabelLayer and SettlementLayer in that draw order. */
  obstacles: Box[] = [];
  private shown: Group[] = [];
  visible = true;
  /** Icons drawn once into images, by "name:colour". */
  private images = new Map<string, HTMLImageElement>();

  /** "buildings" draws under the army flags, "wars" (the swords) over them. */
  constructor(
    private requestRender: () => void,
    private what: "buildings" | "wars",
  ) {}

  private image(name: string, color: string): HTMLImageElement | null {
    const key = `${name}:${color}`;
    let img = this.images.get(key);
    if (!img) {
      const svg = color === "building" ? buildingArt(name)
        : icon(name).replace("<svg ", `<svg xmlns="http://www.w3.org/2000/svg" style="color:${color}" `).replace(/currentColor/g, color);
      img = new Image();
      img.onload = this.requestRender;
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
      this.images.set(key, img);
    }
    return img.complete && img.naturalWidth ? img : null;
  }

  /** The actual icons on the last rendered frame, including displaced clusters. */
  hitTest(x: number, y: number): BuildingMark[] | null {
    if (!this.visible || !mapDisplay.buildings) return null;
    return this.shown.find(g => {
      if (Math.hypot(g.x - x, g.y - y) <= g.radius + 3) return true;
      const offset = g.radius * 0.73;
      return g.marks.length > 1 && Math.hypot(g.x + offset - x, g.y + offset - y) <= (g.marks.length < 10 ? 7 : 9);
    })?.marks ?? null;
  }

  private drawSites(ctx: CanvasRenderingContext2D, v: MapView): void {
    const groups = layoutSites(this.buildings, v, this.obstacles);
    ctx.save();
    ctx.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "bold 11px Georgia, serif";
    for (const g of groups) {
      const { x, y, radius: r, marks } = g;
      const b = marks[0];
      const img = this.image(b.id, "building");
      if (!img) continue;
      this.shown.push(g);
      this.obstacles.push({ x, y, width: r*2 + 4, height: r*2 + 4, site: true });
      if (g.anchorX !== x || g.anchorY !== y) {
        ctx.beginPath();
        ctx.moveTo(g.anchorX, g.anchorY);
        ctx.lineTo(x, y);
        ctx.strokeStyle = "#271c2a";
        ctx.lineWidth = 3.2;
        ctx.stroke();
        ctx.strokeStyle = "#ffe7a6";
        ctx.lineWidth = 1.3;
        ctx.stroke();
      }
      ctx.fillStyle = "#261d2de0";
      ctx.strokeStyle = b.mine ? "#f6c56b" : "#e8dbbb";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 2*Math.PI);
      ctx.fill();
      ctx.stroke();
      ctx.globalAlpha = b.building ? 0.76 : 1;
      ctx.drawImage(img, x-r, y-r, r*2, r*2);
      ctx.globalAlpha = 1;
      if (b.building) {
        const progress = Math.min(1, Math.max(0, b.progress ?? 0));
        ctx.lineWidth = 3.8;
        ctx.strokeStyle = "#50312c";
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x, y, r, -Math.PI/2, -Math.PI/2 + 2*Math.PI*progress);
        ctx.lineWidth = 2.6;
        ctx.lineCap = "round";
        ctx.strokeStyle = "#ffdb63";
        ctx.stroke();
      }
      if (marks.length > 1) {
        const cx = x + r*0.73, cy = y + r*0.73;
        ctx.fillStyle = "#ffd976";
        ctx.strokeStyle = "#25192c";
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.arc(cx, cy, marks.length < 10 ? 7 : 9, 0, 2*Math.PI);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#25192c";
        ctx.fillText(String(marks.length), cx, cy, 15);
      }
    }
    ctx.restore();
  }

  draw(ctx: CanvasRenderingContext2D, v: MapView): void {
    if (this.what === "buildings") {
      this.shown = [];
      while (this.obstacles.at(-1)?.site) this.obstacles.pop();
      if (this.visible && mapDisplay.buildings) this.drawSites(ctx, v);
      return;
    }
    if (!this.visible) return;
    const u = v.dpr;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const onScreen = (x: number, y: number, k: number): [number, number] | null => {
      const sx = v.offsetX + (x + 0.5 + k * v.mapWidth) * v.scale;
      const sy = v.offsetY + (y + 0.5) * v.scale;
      return sx < -30 * u || sx > v.screenWidth + 30 * u || sy < -30 * u || sy > v.screenHeight + 30 * u ? null : [sx, sy];
    };
    // Planned wars: a dashed ring that turns slowly, with a flag in the planner's colour.
    if (this.what === "wars") {
      const spin = performance.now() / 900;
      for (const p of this.plans) {
        const img = this.image("flag", "#f1e8d4");
        const r = (p.mine ? 15 : 10) * u;
        for (const k of v.copies) {
          const s = onScreen(p.x, p.y, k);
          if (!s) continue;
          ctx.fillStyle = "rgba(20, 17, 13, 0.7)";
          ctx.beginPath();
          ctx.arc(s[0], s[1], r * 0.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.setLineDash([4 * u, 3 * u]);
          ctx.lineDashOffset = -spin * 10 * u;
          ctx.lineWidth = (p.mine ? 2.4 : 1.6) * u;
          ctx.strokeStyle = p.color;
          ctx.beginPath();
          ctx.arc(s[0], s[1], r, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
          if (img) ctx.drawImage(img, s[0] - r * 0.55, s[1] - r * 0.55, r * 1.1, r * 1.1);
        }
      }
    }
    // Swords on war fronts, at every zoom.
    const pulse = 0.85 + 0.15 * Math.sin(performance.now() / 300);
    for (const w of this.what === "wars" ? this.wars : []) {
      const img = this.image("swords", w.mine ? "#ffd2c6" : "#f1e8d4");
      if (!img) continue;
      const size = (w.mine ? 20 : 13) * u * (w.mine ? pulse : 1);
      for (const k of v.copies) {
        const p = onScreen(w.x, w.y, k);
        if (!p) continue;
        ctx.fillStyle = w.mine ? "rgba(190, 40, 30, 0.9)" : "rgba(120, 30, 24, 0.75)";
        ctx.beginPath();
        ctx.arc(p[0], p[1], size * 0.72, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 1.2 * u;
        ctx.strokeStyle = w.mine ? "#ffd84a" : "rgba(10, 8, 6, 0.8)";
        ctx.stroke();
        ctx.drawImage(img, p[0] - size / 2, p[1] - size / 2, size, size);
      }
    }
    ctx.restore();
    // Your own wars pulse: keep drawing while there are any.
    if (this.what === "wars" && (this.wars.some((w) => w.mine) || this.plans.length)) requestAnimationFrame(() => this.requestRender());
  }
}
