import { mapDisplay } from "./mapDisplay.ts";
import type { MapOverlay, MapView } from "./mapRenderer.ts";
import type { World } from "../sim/world.ts";
import { compactNumber } from "../game/numbers.ts";

/** Detailed map labels. Cull before drawing, with priority for the player's towns. */
export class SettlementLayer implements MapOverlay {
  constructor(private world: () => World, private reserved: { x: number; y: number; width: number; height: number; site?: boolean }[] = []) {}

  draw(ctx: CanvasRenderingContext2D, view: MapView): void {
    const zoom = view.scale / view.dpr;
    if (!mapDisplay.towns || zoom < 3.5) return;
    const w = this.world();
    const mine = w.mineId;
    const used: { x: number; y: number; width: number }[] = [];
    ctx.save();
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    ctx.font = '600 12px Georgia, serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    const drawCountry = (id: number): void => {
      const nation = w.live[id - 1];
      if (!nation?.alive || !nation.towns) return;
      for (const town of nation.towns) {
        const x = town.at % view.mapWidth;
        const y = (town.at - x) / view.mapWidth;
        const sy = view.offsetY / view.dpr + (y + 0.5) * zoom;
        if (sy < -40 || sy > view.screenHeight / view.dpr + 12) continue;
        for (const copy of view.copies) {
          const sx = view.offsetX / view.dpr + (x + 0.5 + copy * view.mapWidth) * zoom;
          if (sx < -20 || sx > view.screenWidth / view.dpr + 20) continue;
          const big = town.residents >= 25000;
          const detail = zoom >= 6;
          const label = detail ? town.name + "  ·  " + compactNumber(Math.round(town.residents), w.opts.stats.numberSuffixes) : town.name;
          const width = ctx.measureText(label).width + 14;
          const site = this.reserved.find(p => p.site && Math.abs(p.x - sx) < p.width/2 && Math.abs(p.y - sy) < p.height/2);
          const top = site ? site.y + site.height/2 + 4 : sy + (detail ? 12 : 6);
          if (this.reserved.some(p => p !== site && Math.abs((site ? top + 9 : sy) - p.y) < p.height/2 + (site ? 11 : 30) && Math.abs(sx - p.x) < (width + p.width)/2)) continue;
          if (used.some((p) => Math.abs(top - p.y) < 36 && Math.abs(sx - p.x) < (width + p.width) / 2 + 3)) continue;
          used.push({ x: sx, y: top, width });
          const edge = id === mine ? "#ffdb88" : "#ede4ce";
          const dark = "#271e19";
          // The job icon remains centred on the site at high zoom.
          ctx.fillStyle = "rgba(32,24,18,0.92)";
          ctx.strokeStyle = edge;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(sx - width / 2, top, width, 18, 4);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = edge;
          ctx.fillText(label, sx, top + 9);
          if (detail || site) continue;
          const house = (cx: number, cy: number, height: number): void => {
            ctx.fillStyle = edge;
            ctx.strokeStyle = dark;
            ctx.lineWidth = 1.3;
            ctx.beginPath();
            ctx.moveTo(cx - 4, cy);
            ctx.lineTo(cx - 4, cy - height);
            ctx.lineTo(cx, cy - height - 4);
            ctx.lineTo(cx + 4, cy - height);
            ctx.lineTo(cx + 4, cy);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = dark;
            ctx.fillRect(cx - 1, cy - 3, 2, 3);
          };
          if (big) {
            house(sx + 6, sy + 3, 9);
            house(sx - 6, sy + 3, 5);
          }
          house(sx, sy + 4, 6);
        }
      }
    };
    if (mine) drawCountry(mine);
    for (let id = 1; id <= w.live.length; id++) if (id !== mine) drawCountry(id);
    ctx.restore();
  }
}
