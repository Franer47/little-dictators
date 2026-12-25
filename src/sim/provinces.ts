// Administrative geography only. A draft never mutates owners, sites or residents.
// Store just the country's pixels in its save. Unedited countries are generated on demand.
import type { GameMap } from "../map/gameMap.ts";
import type { Holding } from "../game/territory.ts";

export interface Province {
  name: string;
  pixels: Int32Array;
}

export const provinceColors = ["#4e94af", "#c3774f", "#80ad74", "#a889ba", "#d5af54", "#c16779", "#4aac99", "#657eb7"];

export class ProvincePlan {
  readonly parts: Province[] = [];
  readonly membership = new Map<number, number>();
  selected = 0;

  constructor(readonly map: GameMap, holding: Holding, saved?: Province[]) {
    const free = new Set(holding.pixels);
    for (const part of saved ?? []) {
      const pixels = part.pixels.filter((i) => free.delete(i));
      if (pixels.length) this.parts.push({ name: part.name, pixels });
    }
    if (!this.parts.length) {
      if (!free.size) return;
      this.parts.push({ name: "Province 1", pixels: Int32Array.from(free) });
      const count = Math.min(free.size, 10, Math.max(2, Math.ceil(holding.area / 90_000)));
      while (this.parts.length < count) {
        this.selected = this.parts.reduce((big, p, i) => p.pixels.length > this.parts[big].pixels.length ? i : big, 0);
        this.split();
      }
    } else if (free.size) {
      // The borders moved since the last save. Lost pixels are already filtered out.
      // Give new land to the nearest surviving district centre.
      const centres = this.parts.map((part) => this.centre(part));
      const extra = this.parts.map(() => [] as number[]);
      for (const pixel of free) {
        let best = Infinity;
        let index = 0;
        centres.forEach((c, i) => {
          const [dx, dy] = this.delta(c, pixel);
          const score = dx * dx + dy * dy;
          if (score < best) { best = score; index = i; }
        });
        extra[index].push(pixel);
      }
      extra.forEach((added, i) => this.append(i, added));
    }
    this.selected = 0;
    this.index();
  }

  private index(): void {
    this.membership.clear();
    this.parts.forEach((p, k) => { for (const i of p.pixels) this.membership.set(i, k); });
  }

  private append(index: number, added: number[]): void {
    if (!added.length) return;
    const part = this.parts[index];
    const pixels = new Int32Array(part.pixels.length + added.length);
    pixels.set(part.pixels);
    pixels.set(added, part.pixels.length);
    part.pixels = pixels;
  }

  private delta(origin: number, pixel: number): [number, number] {
    const w = this.map.width;
    let dx = pixel % w - origin % w;
    if (this.map.wraps && Math.abs(dx) > w / 2) dx -= Math.sign(dx) * w;
    return [dx, Math.floor(pixel / w) - Math.floor(origin / w)];
  }

  /** Find real land close to the centroid, even for islands or a wrapping seam. */
  centre(part: Province): number {
    const origin = part.pixels[0];
    let sx = 0, sy = 0;
    for (const pixel of part.pixels) {
      const [x, y] = this.delta(origin, pixel);
      sx += x; sy += y;
    }
    sx /= part.pixels.length;
    sy /= part.pixels.length;
    let best = Infinity;
    let at = origin;
    for (const pixel of part.pixels) {
      const [x, y] = this.delta(origin, pixel);
      const score = (x - sx) ** 2 + (y - sy) ** 2;
      if (score < best) { best = score; at = pixel; }
    }
    return at;
  }

  rename(value: string): boolean {
    const name = value.trim().slice(0, 32);
    if (!name || this.parts.some((part, i) => i !== this.selected && part.name.toLowerCase() === name.toLowerCase())) return false;
    this.parts[this.selected].name = name;
    return true;
  }

  /** Split along the longer axis. Use a median so both results have land. */
  split(): void {
    const part = this.parts[this.selected];
    if (part.pixels.length < 2) return;
    const origin = part.pixels[0];
    let left = 0, right = 0, top = 0, bottom = 0;
    for (const pixel of part.pixels) {
      const [x, y] = this.delta(origin, pixel);
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
    const axis = right - left > bottom - top ? 0 : 1;
    part.pixels.sort((a, b) => this.delta(origin, a)[axis] - this.delta(origin, b)[axis] || a - b);
    const mid = Math.floor(part.pixels.length / 2);
    const pixels = part.pixels.slice(mid);
    part.pixels = part.pixels.slice(0, mid);
    let n = this.parts.length + 1;
    while (this.parts.some((p) => p.name.toLowerCase() === "province " + n)) n++;
    this.selected = this.parts.length;
    this.parts.push({ name: "Province " + n, pixels });
    this.index();
  }

  merge(other: number): void {
    if (other === this.selected || !this.parts[other]) return;
    this.append(this.selected, Array.from(this.parts[other].pixels));
    this.parts.splice(other, 1);
    if (other < this.selected) this.selected--;
    this.index();
  }

  /** Transfer a small disk, keeping a last pixel until the user explicitly merges. */
  paint(x: number, y: number, radius: number): boolean {
    if (!this.membership.has(y * this.map.width + x)) return false;
    const moving = new Set<number>();
    const sources = new Map<number, number>();
    for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
      if (dx * dx + dy * dy > radius * radius) continue;
      const p = this.map.normalize(x + dx, y + dy);
      if (!p) continue;
      const pixel = p[1] * this.map.width + p[0];
      const source = this.membership.get(pixel);
      if (source === undefined || source === this.selected || moving.has(pixel)) continue;
      const count = sources.get(source) ?? 0;
      if (count + 1 >= this.parts[source].pixels.length) continue;
      sources.set(source, count + 1);
      moving.add(pixel);
    }
    if (!moving.size) return false;
    for (const source of sources.keys()) {
      const part = this.parts[source];
      part.pixels = part.pixels.filter(i => !moving.has(i));
    }
    this.append(this.selected, Array.from(moving));
    for (const pixel of moving) this.membership.set(pixel, this.selected);
    return true;
  }
}
