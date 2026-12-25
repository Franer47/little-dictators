import { mapDisplay } from "./mapDisplay.ts";
import type { MapOverlay, MapView } from "./mapRenderer.ts";
import type { World } from "../sim/world.ts";
import { wonderArt, wonderNames, type WonderId } from "./wonderArt.ts";

// Transfers replace the pixel array. This also invalidates the cached anchor.
const anchors = new WeakMap<Int32Array, number>();
export function wonderAnchor(pixels: Int32Array, width: number, wraps: boolean): number {
  const found = anchors.get(pixels);
  if (found !== undefined) return found;
  const origin = pixels[0] % width;
  const dx = (pixel: number): number => {
    const d = pixel % width - origin;
    return wraps && Math.abs(d) > width/2 ? d - Math.sign(d)*width : d;
  };
  let x = 0, y = 0;
  for (const p of pixels) { x += dx(p); y += Math.floor(p / width); }
  x /= pixels.length;
  y /= pixels.length;
  let best = Infinity, at = pixels[0];
  for (const p of pixels) {
    const score = (dx(p)-x)**2 + (Math.floor(p / width)-y)**2;
    if (score < best) { best = score; at = p; }
  }
  anchors.set(pixels, at);
  return at;
}

export class WonderLayer implements MapOverlay {
  readonly occupied: { x: number; y: number; width: number; height: number }[] = [];
  private timer?: number;

  constructor(private world: () => World, private animate: () => boolean, private render: () => void) {}

  draw(ctx: CanvasRenderingContext2D, v: MapView): void {
    this.occupied.length = 0;
    const zoom = v.scale / v.dpr;
    if (!mapDisplay.wonders || zoom < 0.6) return;
    const w = this.world();
    const mine = w.mineId;
    // Give the contested area to the front, especially when defending a small capital.
    const fighting = new Set<number>();
    for (const b of w.battles) if (b.a === mine || b.d === mine) {
      fighting.add(b.a);
      fighting.add(b.d);
    }
    const active = !v.reducedEffects && this.animate();
    const width = v.mapWidth;
    const wraps = w.opts.map.wraps;
    ctx.save();
    ctx.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "bold 12px Georgia, serif";
    const country = (id: number): void => {
      const live = w.live[id - 1];
      const roll = w.nations[id - 1]?.nation.results.wonder;
      if (!live?.alive || !roll || roll.none || !Object.hasOwn(wonderNames, roll.sliceId)) return;
      const pixels = w.opts.territory.holding(id)?.pixels;
      if (!pixels?.length) return;
      const key = roll.sliceId as WonderId;
      const own = id === mine;
      const small = fighting.has(id) && mapDisplay.armies;
      const size = small ? Math.min(32, zoom * 5) : own ? Math.min(114, 24 + zoom * 17) : Math.min(72, zoom * 6);
      const name = own && !small && zoom >= 2.5 ? wonderNames[key] : "";
      const box = name ? Math.max(size, ctx.measureText(name).width + 18) : size;
      const at = wonderAnchor(pixels, width, wraps);
      const x = at % width, y = Math.floor(at / width);
      const anchorY = v.offsetY/v.dpr + (y+0.5)*zoom;
      const cy = anchorY - size/2 - (name ? 29 : 12);
      if (cy < -size || cy > v.screenHeight/v.dpr + size) return;
      for (const copy of v.copies) {
        const cx = v.offsetX/v.dpr + (x+0.5+copy*width)*zoom;
        if (cx < -box || cx > v.screenWidth/v.dpr + box) continue;
        if (this.occupied.some(p => Math.abs(cx-p.x) < (p.width+box)/2+5 && Math.abs(cy-p.y) < (p.height+size)/2+10)) continue;
        this.occupied.push({ x:cx, y:cy, width:box, height:size+32 });
        if (own && !small && key === "factory" && zoom >= 2.5 && !v.reducedEffects) {
          ctx.save();
          ctx.strokeStyle = "#ffe5a5d4";
          ctx.lineWidth = 1.8;
          ctx.setLineDash([4,4]);
          ctx.beginPath();
          let count = 0;
          for (const site of live.sites) {
            if (site.id !== "workshop" && site.id !== "mine") continue;
            let dx = site.at % width - x;
            if (wraps && Math.abs(dx) > width/2) dx -= Math.sign(dx)*width;
            const dy = Math.floor(site.at / width) - y;
            ctx.moveTo(cx, anchorY);
            ctx.lineTo(cx+dx*zoom, anchorY+dy*zoom);
            if (++count === 10) break;
          }
          ctx.stroke();
          ctx.restore();
        }
        ctx.save();
        ctx.translate(cx,cy);
        ctx.strokeStyle = "#302231";
        ctx.fillStyle = "#ffdc80";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(0,size*0.3);
        ctx.lineTo(0,anchorY-cy);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0,anchorY-cy,3,0,Math.PI*2);
        ctx.fill();
        ctx.stroke();
        if (own) {
          const glow = ctx.createRadialGradient(0,0,0,0,0,size*0.64);
          glow.addColorStop(0,"#fff3ad");
          glow.addColorStop(1,"#ffdc8000");
          ctx.fillStyle = glow;
          ctx.fillRect(-size,-size,size*2,size*2);
        }
        if (name) {
          ctx.fillStyle = "#2e2130";
          ctx.strokeStyle = "#ffdc80";
          ctx.beginPath();
          ctx.roundRect(-box/2,size/2-6,box,19,5);
          ctx.fill(); ctx.stroke();
          ctx.fillStyle = "#ffedb6";
          ctx.fillText(name,0,size/2+4);
        }
        ctx.scale(size/100,size/100);
        ctx.translate(-50,-50);
        const moving = own && active && (key === "factory" || key === "clock");
        wonderArt(ctx,key,moving ? performance.now()/1000 : 0);
        ctx.restore();
        if (moving && this.timer === undefined) {
          this.timer = window.setTimeout(() => { this.timer = undefined; this.render(); }, 100);
        }
      }
    };
    if (mine) country(mine);
    if (zoom >= 6) for (let id = 1; id <= w.live.length; id++) if (id !== mine) country(id);
    ctx.restore();
  }
}
