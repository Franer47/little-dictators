import { mapDisplay } from "./mapDisplay.ts";
import { lonLatToPixel } from "../map/projection.ts";
import { paintTerrain, separateTerrain } from "./terrainColors.ts";
import { buildContours, elevationLines } from "./contours.ts";
import { Terrain } from "../map/terrain.ts";
import type { GameMap } from "../map/gameMap.ts";
import type { Camera } from "./camera.ts";
import type { TerritoryLayer } from "./territoryLayer.ts";

/** The "place your nation here" cursor: a circle about the size the nation will grow to. */
export interface PlacementPreview {
  /** Radius in map pixels. */
  radius: number;
  /** "#rrggbb". */
  color: string;
  /** False over water, ice, another nation or outside the region: drawn as a red cross. */
  valid: boolean;
}

/** Where the map is on screen, for layers drawn on top of it (names, army flags). */
export interface MapView {
  reducedEffects?: boolean;
  /** Device pixels per map pixel. */
  scale: number;
  /** Where map pixel (0, 0) of the real map is, in device pixels. */
  offsetX: number;
  offsetY: number;
  /** Device pixels per CSS pixel. */
  dpr: number;
  /** Which copies of the map are on screen (see visibleCopies). */
  copies: number[];
  mapWidth: number;
  /** Size of the screen in device pixels. */
  screenWidth: number;
  screenHeight: number;
}

/** Something drawn over the map in screen space (so text and flags stay sharp at any zoom). */
export interface MapOverlay {
  draw(ctx: CanvasRenderingContext2D, view: MapView): void;
}

/** Bound contour work in map cells, independent of device pixel ratio. */
export function useContours(width: number, height: number, zoom: number): boolean {
  return zoom >= 1.75 && width * height / (zoom * zoom) <= 800_000;
}

/** The overview has one texel per map cell. Larger scales use vector masks
 * for land, sea, rivers and political borders over independent colour plates. */
export class MapRenderer {
  reducedEffects = false;
  private ctx: CanvasRenderingContext2D;
  private mapImage: OffscreenCanvas;
  private plates?: { land: CanvasPattern; water: CanvasPattern };
  private physical?: ReturnType<typeof buildContours>;
  private relief?: { interval: number; path: Path2D };
  private backdrop?: OffscreenCanvas;
  private lastView = "";
  private cachedView = "";
  hovered: [number, number] | null = null;
  /** Nations' land, drawn over the terrain. */
  territory: TerritoryLayer | null = null;
  /** Shown at the hovered pixel while placing a nation. */
  preview: PlacementPreview | null = null;
  /** The brush outline at the hovered pixel while painting (same look as the placement preview). */
  cursor: PlacementPreview | null = null;
  /** Drawn over the land, in order (nation names, then army flags). */
  overlays: MapOverlay[] = [];

  constructor(
    private canvas: HTMLCanvasElement,
    private map: GameMap,
    private camera: Camera,
  ) {
    this.ctx = canvas.getContext("2d")!;
    this.mapImage = new OffscreenCanvas(map.width, map.height);
    this.paintMapImage();
  }

  private paintMapImage(): void {
    const ctx = this.mapImage.getContext("2d")!;
    const img = ctx.createImageData(this.map.width, this.map.height);
    paintTerrain(this.map, img.data);
    ctx.putImageData(img, 0, 0);
  }

  private makePlates(): { land: CanvasPattern; water: CanvasPattern } {
    const { width, height, wraps } = this.map;
    const source = this.mapImage.getContext("2d")!.getImageData(0, 0, width, height);
    const land = new ImageData(width, height);
    const water = new ImageData(width, height);
    separateTerrain(this.map, source.data, land.data, water.data);
    const pattern = (image: ImageData): CanvasPattern => {
      const sheet = new OffscreenCanvas(width, height);
      sheet.getContext("2d")!.putImageData(image, 0, 0);
      return this.ctx.createPattern(sheet, wraps ? "repeat-x" : "no-repeat")!;
    };
    return { land: pattern(land), water: pattern(water) };
  }

  /** Keep static shores and isolines out of army, combat and hover redraws.
   * Only snapshot a stationary camera. Large HiDPI views keep just their paths. */
  private drawBackdrop(view: MapView): void {
    const { screenWidth: width, screenHeight: height, offsetX, offsetY, scale, dpr } = view;
    const key = [width, height, offsetX, offsetY, scale, dpr, this.reducedEffects, mapDisplay.mode].join("/");
    if (this.backdrop && key === this.cachedView) {
      this.ctx.drawImage(this.backdrop, 0, 0);
    } else {
      this.drawPhysical(view);
      if (key === this.lastView && width * height <= 4_200_000 && width && height) {
        if (!this.backdrop || this.backdrop.width !== width || this.backdrop.height !== height) {
          this.backdrop = new OffscreenCanvas(width, height);
        }
        this.backdrop.getContext("2d")!.drawImage(this.canvas, 0, 0);
        this.cachedView = key;
      }
    }
    this.lastView = key;
  }

  private drawPhysical(view: MapView): void {
    const { ctx, map } = this;
    const { offsetX, offsetY, scale, dpr, screenWidth, screenHeight } = view;
    const plates = this.plates ??= this.makePlates();
    const left = Math.floor(-offsetX/scale);
    const top = Math.floor(-offsetY/scale);
    const right = Math.ceil((screenWidth-offsetX)/scale) + 1;
    const bottom = Math.ceil((screenHeight-offsetY)/scale) + 1;
    const { width, height, wraps, terrain, elevation } = map;
    const index = (x: number, y: number): number => {
      if (y < 0 || y >= height) return -1;
      if (x < 0 || x >= width) {
        if (!wraps) return -1;
        x = map.wrapX(x);
      }
      return x + y*width;
    };
    const b = this.physical?.bounds;
    if (!this.physical || !b || b.left > left || b.top > top || b.right < right || b.bottom < bottom ||
        b.right - b.left > 2 * (right - left) + 64) {
      const bounds = { left: left-24, top: top-24, right: right+24, bottom: bottom+24 };
      this.physical = buildContours(bounds, (x,y) => {
        const i = index(x,y);
        if (i < 0 || terrain[i] <= Terrain.ShallowWater) return 0;
        return terrain[i] === Terrain.River ? 2 : 1;
      }, 0);
      this.relief = undefined;
    }
    const { fills, coast, bounds } = this.physical;
    ctx.save();
    ctx.setTransform(scale, 0, 0, scale, offsetX, offsetY);
    ctx.imageSmoothingEnabled = true;
    ctx.fillStyle = plates.water;
    ctx.fillRect(left, 0, right-left, height);
    // Chart-style water bands follow the vector coast at a constant screen
    // width. Paint land over the inner halves to keep river mouths readable.
    if (!view.reducedEffects) {
      ctx.lineCap = "round";
      ctx.strokeStyle = "#8ad9da27";
      ctx.lineWidth = 10*dpr/scale;
      ctx.stroke(coast);
      ctx.lineWidth = 5*dpr/scale;
      ctx.strokeStyle = "#a9f4dc4d";
      ctx.stroke(coast);
    }
    const land = fills.get(1), river = fills.get(2);
    if (land) {
      ctx.fillStyle = plates.land;
      ctx.fill(land);
    }
    if (river) {
      ctx.fillStyle = "#41879e";
      ctx.fill(river);
    }
    ctx.lineCap = "round";
    ctx.lineWidth = 2.3*dpr/scale;
    ctx.strokeStyle = "#e8e8bdb3";
    ctx.stroke(coast);
    ctx.lineWidth = 0.95*dpr/scale;
    ctx.strokeStyle = "#1b4555";
    ctx.stroke(coast);
    const zoom = scale/dpr;
    if (land && zoom >= 3 && !this.reducedEffects) {
      const interval = zoom < 6 ? 800 : zoom < 13 ? 400 : zoom < 24 ? 200 : 100;
      if (this.relief?.interval !== interval) {
        const path = elevationLines(bounds, (x,y) => {
          const i = index(x,y);
          return i < 0 || terrain[i] <= Terrain.ShallowWater ? -1 : Math.max(0,elevation[i]);
        }, interval);
        this.relief = { interval, path };
      }
      ctx.lineWidth = 0.85*dpr/scale;
      ctx.strokeStyle = mapDisplay.mode === "terrain" ? "#2b363f58" : "#24303d7a";
      ctx.stroke(this.relief.path);
    }
    ctx.restore();
  }

  resize(): void {
    const dpr = window.devicePixelRatio || 1;
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.camera.setViewSize(w, h);
  }

  render(): void {
    const { ctx, camera } = this;
    const dpr = window.devicePixelRatio || 1;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#0e2c41";
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    // Map pixels -> device pixels.
    const scale = camera.zoom * dpr;
    const offsetX = (camera.viewWidth / 2 - camera.x * camera.zoom) * dpr;
    const offsetY = (camera.viewHeight / 2 - camera.y * camera.zoom) * dpr;
    const { width, height } = this.map;
    const copies = this.visibleCopies();

    // On a wrapping map, draw one copy of the map per visible "Earth" side by side.
    // Each copy's edges are rounded to whole device pixels so neighbouring copies
    // meet exactly, with no thin seam of background between them.
    // Bound the contour pass by its on-screen sample count, including on 4K monitors.
    const detail = useContours(camera.viewWidth, camera.viewHeight, camera.zoom);
    const view: MapView = { scale, offsetX, offsetY, dpr, copies, mapWidth: width, screenWidth: this.canvas.width,
      screenHeight: this.canvas.height, reducedEffects: this.reducedEffects };
    const top = Math.round(offsetY);
    const bottom = Math.round(offsetY + height * scale);
    const drawOverview = (image: OffscreenCanvas): void => {
      // Filter only when shrinking. At larger scales outlines are vectors.
      ctx.imageSmoothingEnabled = scale < 1;
      for (const k of copies) {
        const left = Math.round(offsetX + k * width * scale);
        const right = Math.round(offsetX + (k + 1) * width * scale);
        ctx.drawImage(image, left, top, right - left, bottom - top);
      }
    };
    if (detail) this.drawBackdrop(view);
    else drawOverview(this.mapImage);
    if (!this.reducedEffects) this.drawGraticule(view);
    if (this.territory) {
      this.territory.flush();
      if (detail) this.territory.drawContours(ctx, view);
      else {
        ctx.globalAlpha = mapDisplay.mode === "terrain" ? 0.21 : 1;
        drawOverview(this.territory.image);
        ctx.globalAlpha = 1;
      }
    }

    ctx.imageSmoothingEnabled = false;
    if (this.overlays.length) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      for (const overlay of this.overlays) overlay.draw(ctx, view);
    }

    if (this.hovered) {
      const [hx, hy] = this.hovered;
      ctx.setTransform(scale, 0, 0, scale, offsetX, offsetY);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.9)";
      ctx.lineWidth = Math.max(1.5 / scale, 0.08);
      if (!detail || this.preview || this.cursor) {
        for (const k of copies) ctx.strokeRect(hx + k * width, hy, 1, 1);
      }
      if (this.preview) this.drawPreview(this.preview, hx, hy, dpr / scale, copies);
      else if (this.cursor) this.drawPreview(this.cursor, hx, hy, dpr / scale, copies);
    }
  }

  private drawGraticule(v: MapView): void {
    const { ctx, map } = this;
    const { offsetX, offsetY, scale, dpr } = v;
    const zoom = scale / dpr;
    const step = zoom < 0.8 ? 30 : zoom < 3 ? 15 : zoom < 10 ? 5 : 1;
    ctx.save();
    ctx.beginPath();
    for (const k of v.copies) {
      const left = offsetX + k * map.width * scale;
      const right = left + map.width * scale;
      const bottom = offsetY + map.height * scale;
      for (let lon = -180; lon < 180; lon += step) {
        const x = left + (lon + 180) * map.width * scale / 360;
        if (x < 0 || x > v.screenWidth) continue;
        ctx.moveTo(x, offsetY);
        ctx.lineTo(x, bottom);
      }
      for (let lat = -90; lat <= 90; lat += step) {
        if (lat < map.meta.latBottom || lat > map.meta.latTop) continue;
        const y = offsetY + lonLatToPixel(map.meta, 0, lat)[1] * scale;
        if (y < 0 || y > v.screenHeight) continue;
        ctx.moveTo(left, y);
        ctx.lineTo(right, y);
      }
    }
    ctx.lineWidth = dpr * 0.8;
    ctx.strokeStyle = "rgba(212,236,220,.13)";
    ctx.stroke();
    ctx.restore();
  }

  private drawPreview(preview: PlacementPreview, hx: number, hy: number, px: number, copies: number[]): void {
    const { ctx } = this;
    for (const k of copies) {
      const cx = hx + 0.5 + k * this.map.width;
      const cy = hy + 0.5;
      ctx.beginPath();
      if (preview.valid) {
        ctx.arc(cx, cy, Math.max(preview.radius, 8 * px), 0, Math.PI * 2);
        ctx.fillStyle = preview.color + "40";
        ctx.fill();
        ctx.setLineDash([6 * px, 4 * px]);
        ctx.lineWidth = 2 * px;
        ctx.strokeStyle = preview.color;
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        const r = 8 * px;
        ctx.moveTo(cx - r, cy - r);
        ctx.lineTo(cx + r, cy + r);
        ctx.moveTo(cx + r, cy - r);
        ctx.lineTo(cx - r, cy + r);
        ctx.lineWidth = 3 * px;
        ctx.strokeStyle = "#ff4d4d";
        ctx.stroke();
      }
    }
  }

  /**
   * Which copies of the map are on screen: 0 is the real map, -1 the copy to its
   * left, 1 the copy to its right, and so on. A map that doesn't wrap only has copy 0.
   */
  private visibleCopies(): number[] {
    const { camera, map } = this;
    if (!map.wraps) return [0];
    const halfView = camera.viewWidth / 2 / camera.zoom;
    const first = Math.floor((camera.x - halfView) / map.width);
    const last = Math.floor((camera.x + halfView) / map.width);
    const copies: number[] = [];
    for (let k = first; k <= last; k++) copies.push(k);
    return copies;
  }
}
