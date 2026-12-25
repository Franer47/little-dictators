// A political wash over the relief with coastlines and shared borders.
//
// It keeps its own copy of the ownership grid ("shown"), so the growth animation can
// reveal a nation's pixels a few at a time while the game already knows the final result.
// Only the pixels that changed (and their neighbours) are repainted, then only that
// rectangle is copied to the image, so a new nation doesn't redraw the whole map.

import { mapDisplay } from "./mapDisplay.ts";
import type { GameMap } from "../map/gameMap.ts";
import type { Territory } from "../game/territory.ts";
import { buildContours } from "./contours.ts";
import type { MapView } from "./mapRenderer.ts";

const FILL_ALPHA = 191;
const FILL_ALPHA_SELECTED = 224;
const BORDER_ALPHA = 235;

export class TerritoryLayer {
  readonly image: OffscreenCanvas;
  private ctx: OffscreenCanvasRenderingContext2D;
  private pixels: ImageData;
  /** The owner drawn at each pixel. */
  private shown: Uint16Array;
  /** Colour per nation id: [r, g, b]. */
  private colors: [number, number, number][] = [];
  private selected = 0;
  private borders = mapDisplay.borders;
  private contours?: ReturnType<typeof buildContours>;
  private dirty: { x0: number; y0: number; x1: number; y1: number } | null = null;

  constructor(
    private map: GameMap,
    private territory: Territory,
  ) {
    this.image = new OffscreenCanvas(map.width, map.height);
    this.ctx = this.image.getContext("2d")!;
    this.pixels = this.ctx.createImageData(map.width, map.height);
    this.shown = new Uint16Array(map.width * map.height);
  }

  setColor(id: number, hex: string): void {
    this.colors[id] = hexToRgb(hex);
  }

  /** Visible ownership can lag simulation ownership while a front is moving. */
  shownOwner(i: number): number {
    return this.shown[i];
  }

  /** Shows these pixels with their owner from the ownership grid (the growth animation calls this in steps). */
  reveal(indices: ArrayLike<number>, from = 0, to = indices.length): void {
    const { width } = this.map;
    for (let k = from; k < to; k++) {
      const i = indices[k];
      this.shown[i] = this.territory.owner[i];
    }
    for (let k = from; k < to; k++) {
      const i = indices[k];
      const x = i % width;
      const y = (i - x) / width;
      this.repaintAround(x, y);
    }
  }

  /** Draws one nation brighter (the one open in the corner panel); 0 for none. */
  select(id: number): void {
    if (id === this.selected) return;
    const old = this.selected;
    this.selected = id;
    for (const which of [old, id]) {
      const h = which ? this.territory.holding(which) : undefined;
      if (h) for (const i of h.pixels) this.repaint(i % this.map.width, Math.floor(i / this.map.width));
    }
  }

  /** Empties the layer. */
  clear(): void {
    this.shown.fill(0);
    this.pixels.data.fill(0);
    this.selected = 0;
    this.dirty = { x0: 0, y0: 0, x1: this.map.width - 1, y1: this.map.height - 1 };
  }

  /** Copies the changed rectangle to the image. Returns true if anything changed. */
  flush(): boolean {
    if (this.borders !== mapDisplay.borders) {
      this.borders = mapDisplay.borders;
      const width = this.map.width;
      for (let i = 0; i < this.shown.length; i++)
        if (this.shown[i]) this.repaint(i % width, Math.floor(i / width));
    }
    const d = this.dirty;
    if (!d) return false;
    // Distant changes need not rebuild the visible curves. Keep a one-cell
    // margin and test translated intervals for countries crossing the seam.
    const b = this.contours?.bounds;
    if (b && d.y0 <= b.bottom && d.y1 >= b.top - 1) {
      const k = this.map.wraps ? Math.ceil((b.left - 1 - d.x1) / this.map.width) : 0;
      const dx = k * this.map.width;
      if (d.x0 + dx <= b.right && d.x1 + dx >= b.left - 1) this.contours = undefined;
    }
    this.ctx.putImageData(this.pixels, 0, 0, d.x0, d.y0, d.x1 - d.x0 + 1, d.y1 - d.y0 + 1);
    this.dirty = null;
    return true;
  }

  /** Cache only a padded viewport. Sampling unwrapped x positions avoids a seam
   * or duplicate border at the map join, even while the camera crosses it. */
  drawContours(ctx: CanvasRenderingContext2D, view: MapView): void {
    const { offsetX, offsetY, scale, dpr, screenHeight, screenWidth } = view;
    const left = Math.floor(-offsetX / scale);
    const top = Math.floor(-offsetY / scale);
    const right = Math.ceil((screenWidth - offsetX) / scale) + 1;
    const bottom = Math.ceil((screenHeight - offsetY) / scale) + 1;
    const b = this.contours?.bounds;
    if (!this.contours || !b || b.left > left || b.top > top || b.right < right || b.bottom < bottom ||
        b.right - b.left > 2 * (right - left) + 64) {
      this.contours = buildContours(
        { left: left - 20, top: top - 20, right: right + 20, bottom: bottom + 20 },
        (x, y) => this.shownAt(x, y), this.selected,
      );
    }
    const { fills, country, coast, highlight } = this.contours;
    ctx.save();
    ctx.setTransform(scale, 0, 0, scale, offsetX, offsetY);
    const fade = Math.max(0, Math.min(1, (scale / dpr - 3) / 10));
    for (const [id, path] of fills) {
      const rgb = this.colors[id] ?? [255, 255, 255];
      const alpha = mapDisplay.mode === "terrain" ? (this.selected === id ? 0.19 : 0.10) :
        (this.selected === id ? 0.88 : 0.75) - fade * 0.12;
      ctx.fillStyle = `rgba(${rgb.join(",")},${alpha})`;
      ctx.fill(path);
    }
    const stroke = (line: Path2D, color: string, width: number): void => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width * dpr / scale;
      ctx.stroke(line);
    };
    if (!mapDisplay.borders) { ctx.restore(); return; }
    ctx.lineCap = "round";
    stroke(coast, "rgba(27,44,49,.65)", 1.05);
    stroke(country, "rgba(255,245,216,.60)", 2.2);
    stroke(country, "rgba(39,29,37,.86)", 1.03);
    stroke(highlight, "#362b21", 3.7);
    stroke(highlight, "#ffe8a8", 2);
    ctx.restore();
  }

  private repaintAround(x: number, y: number): void {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const p = this.map.normalize(x + dx, y + dy);
        if (p) this.repaint(p[0], p[1]);
      }
    }
  }

  private repaint(x: number, y: number): void {
    const { width } = this.map;
    const i = y * width + x;
    const id = this.shown[i];
    const o = i * 4;
    const data = this.pixels.data;
    if (id === 0) {
      data[o + 3] = 0;
    } else {
      const [r, g, b] = this.colors[id] ?? [255, 255, 255];
      // A shared political border takes only one source pixel. The coast
      // includes all four sides, since water has no political colour.
      const selected = this.selected === id;
      const edge = this.borders && (
        this.shownAt(x - 1, y) !== id || this.shownAt(x, y - 1) !== id ||
        (selected ? this.shownAt(x + 1, y) !== id || this.shownAt(x, y + 1) !== id :
          !this.shownAt(x + 1, y) || !this.shownAt(x, y + 1)));
      if (edge) {
        data[o] = selected ? 255 : r * 0.28 + 18;
        data[o + 1] = selected ? 218 : g * 0.28 + 18;
        data[o + 2] = selected ? 136 : b * 0.28 + 25;
        data[o + 3] = BORDER_ALPHA;
      } else {
        data[o] = r;
        data[o + 1] = g;
        data[o + 2] = b;
        data[o + 3] = id === this.selected ? FILL_ALPHA_SELECTED : FILL_ALPHA;
      }
    }
    const d = (this.dirty ??= { x0: x, y0: y, x1: x, y1: y });
    if (x < d.x0) d.x0 = x;
    if (x > d.x1) d.x1 = x;
    if (y < d.y0) d.y0 = y;
    if (y > d.y1) d.y1 = y;
  }

  private shownAt(x: number, y: number): number {
    const { width, height } = this.map;
    if (y < 0 || y >= height) return 0;
    if (x < 0 || x >= width) {
      if (!this.map.wraps) return 0;
      x = this.map.wrapX(x);
    }
    return this.shown[y * width + x];
  }
}

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
