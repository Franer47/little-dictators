import type { LabelSpot } from "../game/labels.ts";
import type { Nation } from "../game/nation.ts";
import { flagDesign } from "../ui/heraldry.ts";
import { mapDisplay } from "./mapDisplay.ts";
import type { MapOverlay, MapView } from "./mapRenderer.ts";

interface Realm {
  nation: Nation;
  color: string;
  mine?: boolean;
}
interface Caption {
  text: string;
  spot: LabelSpot;
  country: Realm;
  design: ReturnType<typeof flagDesign>;
  area: number;
}
interface Box { x: number; y: number; width: number; height: number }

const paths = new Map<string, Path2D>();
function path(d: string): Path2D {
  let p = paths.get(d);
  if (!p) paths.set(d, p = new Path2D(d));
  return p;
}

// The same field, divisions and central charge as the SVG in the nation panel.
// A gilded crossbar, side finials and a folded hem frame the player's standard.
function standard(ctx: CanvasRenderingContext2D, flag: Caption["design"], width: number, mine: boolean): void {
  ctx.save();
  ctx.scale(width / 22, width / 22);
  ctx.translate(-11, -6.5);
  ctx.fillStyle = "#17202cc4";
  ctx.fillRect(-1.2, -1.2, 24.4, 16.3);
  ctx.fillStyle = mine ? "#ffda80" : "#f2e0bb";
  ctx.fillRect(-0.65, -0.65, 23.3, 14.3);
  ctx.fillStyle = flag.field;
  ctx.fillRect(0, 0, 22, 13);
  ctx.fillStyle = flag.contrast;
  ctx.fill(path(flag.division));
  ctx.translate(11, 6.5);
  ctx.fillStyle = flag.ink;
  ctx.strokeStyle = flag.metal;
  ctx.lineWidth = 0.5;
  ctx.beginPath();
  ctx.arc(0, 0, 4.3, 0, 2*Math.PI);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = flag.metal;
  ctx.fill(path(flag.charge), "evenodd");
  ctx.fillStyle = "#211a3540";
  ctx.fill(path("M-10-6.5L-7 6.5H-10ZM7-6.5H10L8 6.5Z"));
  ctx.fillStyle = "#ffffff32";
  ctx.fill(path("M-8-6.5H-5L-4 6.5H-6ZM5-6.5H7L5 6.5H4Z"));
  if (mine) {
    const bar = path("M-14-7L-12-8.5L-11-7.6H11L12-8.5L14-7L12-5.5L11-6.5H-11L-12-5.5ZM-3 7L0 10L3 7Z");
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = "#37232a";
    ctx.stroke(bar);
    ctx.fillStyle = "#ffda80";
    ctx.fill(bar);
  }
  ctx.restore();
}

export class LabelLayer implements MapOverlay {
  private labels: Caption[] = [];
  visible = true;
  obstacles: Box[] = [];
  armies: () => { x: number; y: number }[] = () => [];
  /** CSS-pixel extents shared with the settlement label pass. */
  readonly occupied: Box[] = [];

  set(entries: { text: string; spot: LabelSpot | null; country: Realm }[]): void {
    this.labels = [];
    for (const { text, spot, country } of entries) {
      if (!spot || !text) continue;
      const design = flagDesign(country.nation, country.color);
      this.labels.push({ text: text.toUpperCase(), spot, design, country, area: spot.length*spot.thickness });
    }
    this.labels.sort((a,b) => b.area - a.area);
  }

  draw(ctx: CanvasRenderingContext2D, v: MapView): void {
    const zoom = v.scale / v.dpr;
    const ox = v.offsetX / v.dpr, oy = v.offsetY / v.dpr;
    const screenW = v.screenWidth / v.dpr, screenH = v.screenHeight / v.dpr;
    const taken = this.occupied;
    taken.length = 0;
    taken.push(...this.obstacles);
    if (mapDisplay.armies) for (const t of this.armies()) for (const k of v.copies) {
      taken.push({ x: ox + (t.x + 0.5 + k*v.mapWidth)*zoom + 20, y: oy + (t.y + 0.5)*zoom - 12, width: 50, height: 32 });
    }
    const flags = mapDisplay.mode === "banners";
    const reserved = taken.length;
    // Leave breathing room between standards when viewing whole continents.
    const spacing = flags ? Math.max(6, 84 - 43 * zoom) : 6;
    if (!this.visible || (!flags && !mapDisplay.names)) return;
    ctx.save();
    ctx.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";

    const drawLabel = ({ text, spot, design, area, country }: Caption): void => {
      const mine = !!country.mine;
      const extent = Math.sqrt(area) * zoom;
      if (!mine && extent < (flags ? 38 : 29)) return;
      const y = oy + spot.y * zoom;
      if (y < -70 || y > screenH + 70) return;
      const size = Math.min(spot.thickness*zoom*0.46, spot.length*zoom / (text.length*0.99));
      const px = mine ? Math.max(13, Math.min(20, size)) : Math.min(flags ? 17 : 26, size);
      const flag = flags ? (mine ? Math.max(29, Math.min(44, 24 + zoom*4)) : Math.min(31, 16 + extent/17)) : 0;
      const showText = mapDisplay.names && (mine || (px >= 10 && (!flags || extent >= 74)));
      if (!flag && !showText) return;
      const angle = flags ? 0 : spot.angle * 0.8;
      const flagHeight = flag * (mine ? 0.96 : 0.78);
      // A landmass crossing the date line may have a centre outside the base copy.
      const mx = ((spot.x % v.mapWidth) + v.mapWidth) % v.mapWidth;
      for (const copy of v.copies) {
        const x = ox + (mx + copy * v.mapWidth) * zoom;
        if (x < -140 || x > screenW + 140) continue;
        if (showText) {
          ctx.font = `700 ${px}px Cinzel, Georgia, serif`;
          ctx.letterSpacing = `${px*0.085}px`;
        }
        const textWidth = showText ? Math.min(240, ctx.measureText(text).width + 5) : 0;
        // If the full title would hit an illustration, try the standard alone.
        for (const withName of showText && flag && !mine ? [true, false] : [showText]) {
          const w = Math.max(flag*1.3, withName ? textWidth : 0);
          const h = flagHeight + (withName ? px*1.45 : 0);
          const width = w*Math.cos(angle) + h*Math.abs(Math.sin(angle));
          const height = h*Math.cos(angle) + w*Math.abs(Math.sin(angle));
          const gap = height/2 + 9;
          const candidates = mine ? [0, gap, gap+24, -gap, -gap-24, gap+48] : [0, Math.min(gap, extent/4), -Math.min(gap, extent/4)];
          const shift = candidates.find(d => y + d >= height/2 && y + d <= screenH - height/2 && !taken.some((b, index) => {
            const pad = index < reserved ? 6 : spacing;
            return Math.abs(b.x - x) < (b.width + width)/2 + pad && Math.abs(b.y - y - d) < (b.height + height)/2 + pad;
          }));
          if (shift === undefined && !mine) continue;
          const cy = y + (shift ?? (y > screenH/2 ? -gap : gap));
          taken.push({ x, y: cy, width, height });
          ctx.save();
          // At atlas scale a banner may have to sit outside a small country.
          // Keep its geographical anchor visible beneath the landmark.
          if (mine && Math.abs(cy - y) > extent/2 && Math.abs(cy - y) > height/2 + 5) {
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x, cy - Math.sign(cy - y) * height/2);
            ctx.lineWidth = 3;
            ctx.strokeStyle = "#291e20";
            ctx.stroke();
            ctx.lineWidth = 1.3;
            ctx.strokeStyle = "#ffda80";
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(x, y, 3, 0, 2*Math.PI);
            ctx.fillStyle = "#ffda80";
            ctx.fill();
            ctx.strokeStyle = "#291e20";
            ctx.stroke();
          }
          ctx.translate(x, cy);
          ctx.rotate(angle);
          if (flag) {
            ctx.save();
            ctx.translate(0, (flagHeight-h)/2);
            standard(ctx, design, flag, mine);
            ctx.restore();
          }
          if (withName) {
            ctx.lineWidth = Math.max(2.5, px*0.22);
            ctx.strokeStyle = mine ? "#261c22" : "#fff2cfcc";
            ctx.fillStyle = mine ? "#ffe7a4" : "#242532";
            ctx.strokeText(text, 0, flagHeight/2, 235);
            ctx.fillText(text, 0, flagHeight/2, 235);
          }
          ctx.restore();
          break;
        }
      }
    };
    for (const label of this.labels) if (label.country.mine) drawLabel(label);
    for (const label of this.labels) if (!label.country.mine) drawLabel(label);
    ctx.restore();
  }
}
