// The player's brush paint on the map: war goals (red stripes), land to defend (blue) and land
// to develop (green). One image the size of the map, repainted only where paint changed (and
// only that rectangle is copied to the image), drawn over the nations' colours.

import type { GameMap } from "../map/gameMap.ts";
import type { MapOverlay, MapView } from "./mapRenderer.ts";
import { buildContours } from "./contours.ts";

/** Colour per paint value (1 war goal, 2 defend, 3 develop): [r, g, b, alpha]. */
const COLORS: [number, number, number, number][] = [
  [0, 0, 0, 0],
  [220, 40, 40, 170],
  [60, 130, 240, 150],
  [70, 190, 90, 150],
];

export class PaintLayer implements MapOverlay {
  readonly image: OffscreenCanvas;
  private ctx: OffscreenCanvasRenderingContext2D;
  private pixels: ImageData;
  private marks = 0;
  private shapes?: ReturnType<typeof buildContours>;
  /** The rectangle of pixels changed since the image was last updated, or null. */
  private dirty: { x0: number; y0: number; x1: number; y1: number } | null = null;
  visible = true;

  constructor(
    private map: GameMap,
    private paint: Uint8Array,
  ) {
    this.image = new OffscreenCanvas(map.width, map.height);
    this.ctx = this.image.getContext("2d")!;
    this.pixels = this.ctx.createImageData(map.width, map.height);
  }

  /** Uses a different paint grid (e.g. after loading a save) and redraws all of it. */
  setPaint(paint: Uint8Array): void {
    this.paint = paint;
    this.redrawAll();
  }

  redrawAll(): void {
    this.marks = 0;
    this.shapes = undefined;
    this.pixels.data.fill(0);
    for (let i = 0; i < this.paint.length; i++) this.color(i);
    this.dirty = { x0: 0, y0: 0, x1: this.map.width - 1, y1: this.map.height - 1 };
  }

  /** Repaints these pixels from the paint grid. */
  update(indices: readonly number[]): void {
    const { width } = this.map;
    for (const i of indices) {
      if (!this.paint[i] && !this.pixels.data[i * 4]) continue;
      this.shapes = undefined;
      this.color(i);
      const x = i % width;
      const y = (i - x) / width;
      const d = (this.dirty ??= { x0: x, y0: y, x1: x, y1: y });
      if (x < d.x0) d.x0 = x;
      if (x > d.x1) d.x1 = x;
      if (y < d.y0) d.y0 = y;
      if (y > d.y1) d.y1 = y;
    }
  }

  private color(i: number): void {
    const v = this.paint[i];
    const x = i % this.map.width;
    const y = (i - x) / this.map.width;
    // War goals are striped, so the nation's own colour still shows through.
    const c = COLORS[v] ?? COLORS[0];
    const o = i * 4;
    // Retain the red byte on transparent stripes to track all marked cells.
    this.marks += Number(!!c[0]) - Number(!!this.pixels.data[o]);
    this.pixels.data[o] = c[0];
    this.pixels.data[o + 1] = c[1];
    this.pixels.data[o + 2] = c[2];
    this.pixels.data[o + 3] = v === 1 && (x + y) % 3 === 0 ? 0 : c[3];
  }

  draw(ctx: CanvasRenderingContext2D, v: MapView): void {
    if (!this.visible || !this.marks) return;
    if (v.scale / v.dpr >= 3 && v.screenHeight * v.screenWidth / (v.scale * v.scale) < 360000) {
      this.drawOrders(ctx, v);
      return;
    }
    const d = this.dirty;
    if (d) {
      this.ctx.putImageData(this.pixels, 0, 0, d.x0, d.y0, d.x1 - d.x0 + 1, d.y1 - d.y0 + 1);
      this.dirty = null;
    }
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    const top = Math.round(v.offsetY);
    const bottom = Math.round(v.offsetY + this.map.height * v.scale);
    for (const k of v.copies) {
      const left = Math.round(v.offsetX + k * v.mapWidth * v.scale);
      const right = Math.round(v.offsetX + (k + 1) * v.mapWidth * v.scale);
      ctx.drawImage(this.image, left, top, right - left, bottom - top);
    }
    ctx.restore();
  }

  /** Rounded outlines and screen-sized hatching distinguish orders from ownership. */
  private drawOrders(ctx: CanvasRenderingContext2D, v: MapView): void {
    const { scale, dpr, offsetX, offsetY } = v;
    const left = Math.floor(-offsetX/scale), top = Math.floor(-offsetY/scale);
    const right = Math.ceil((v.screenWidth-offsetX)/scale)+1, bottom = Math.ceil((v.screenHeight-offsetY)/scale)+1;
    const b = this.shapes?.bounds;
    if (!this.shapes || !b || b.left > left || b.top > top || b.right < right || b.bottom < bottom) {
      const { width, height, wraps } = this.map;
      this.shapes = buildContours({ left: left-12, top: top-12, right: right+12, bottom: bottom+12 }, (x,y) => {
        if (y < 0 || y >= height || (!wraps && (x < 0 || x >= width))) return 0;
        return this.paint[y*width + (wraps ? this.map.wrapX(x) : x)];
      }, 0);
    }
    ctx.save();
    ctx.setTransform(scale, 0, 0, scale, offsetX, offsetY);
    const u = dpr/scale;
    for (const [id, path] of this.shapes.fills) {
      const tint = ["", "#ff7360", "#71bcff", "#77eca0"][id];
      if (!tint) continue;
      ctx.fillStyle = tint + "42";
      ctx.fill(path);
      ctx.save();
      ctx.clip(path);
      ctx.beginPath();
      const step = 9*u;
      for (let x = Math.floor((left+top)/step)*step; x <= right+bottom; x += step) {
        ctx.moveTo(x-top, top);
        ctx.lineTo(x-bottom, bottom);
      }
      ctx.lineWidth = 2*u;
      ctx.strokeStyle = tint + "b3";
      ctx.stroke();
      // The fill consists of many strips. Only stroke their exterior edges.
      ctx.lineWidth = 4*u;
      ctx.strokeStyle = "#16252b99";
      ctx.stroke(this.shapes.coast);
      ctx.stroke(this.shapes.country);
      ctx.lineWidth = 2.6*u;
      ctx.strokeStyle = tint;
      ctx.stroke(this.shapes.coast);
      ctx.stroke(this.shapes.country);
      ctx.restore();
    }
    ctx.restore();
  }
}
