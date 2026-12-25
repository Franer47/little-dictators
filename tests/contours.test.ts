// Run with node --import tsx --test tests/contours.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { buildContours } from "../src/render/contours.ts";
import { heraldry } from "../src/ui/heraldry.ts";
import type { Nation } from "../src/game/nation.ts";

/** Signed area by Green's theorem, approximating curves by short segments. */
class MeasurePath {
  area = 0;
  curves = 0;
  lines = 0;
  sx = 0;
  sy = 0;
  x = 0;
  y = 0;
  rect(_x: number, _y: number, w: number, h: number) { this.area += w * h; }
  moveTo(x: number, y: number) { this.sx = this.x = x; this.sy = this.y = y; }
  lineTo(x: number, y: number) {
    this.lines++;
    this.area += (this.x * y - this.y * x) / 2;
    this.x = x;
    this.y = y;
  }
  closePath() { this.lineTo(this.sx, this.sy); }
  quadraticCurveTo(cx: number, cy: number, x: number, y: number) {
    this.curves++;
    const a = this.x, b = this.y;
    for (let t = 0.125; t <= 1; t += 0.125) {
      const u = 1 - t;
      this.lineTo(u*u*a + 2*u*t*cx + t*t*x, u*u*b + 2*u*t*cy + t*t*y);
    }
  }
}
globalThis.Path2D = MeasurePath as unknown as typeof Path2D;
const measure = (path: Path2D) => path as unknown as MeasurePath;
const bounds = { left: 1, right: 2, top: 1, bottom: 2 };

test("every ownership arrangement fills one square, including ties and junctions", () => {
  for (let k = 0; k < 256; k++) {
    const owner = (x: number, y: number) => 1 + ((k >> (2 * x + 4 * y)) & 3);
    const { fills } = buildContours(bounds, owner, 0);
    const areas = [...fills.values()].map((p) => measure(p).area);
    assert.ok(areas.every((area) => area > 0));
    assert.ok(Math.abs(1 - areas.reduce((a, b) => a + b)) < 1e-6);
  }
});

test("an island has the same four rounded shores on either side of the wrapping seam", () => {
  for (const left of [-8, 0, 8]) {
    const viewport = { left, right: left + 8, top: 0, bottom: 2 };
    const owner = (x: number, y: number) => x % 8 === 0 && y === 0 ? 1 : 0;
    assert.equal(measure(buildContours(viewport, owner, 0).coast).curves, 4);
    assert.equal(measure(buildContours(viewport, owner, 1).highlight).curves, 4);
  }
});

test("flags are stable across name changes and ignore invalid colours", () => {
  const nation = { results: { government: { sliceId: "city-state" } } } as Nation;
  const flag = heraldry(nation, "#cc3333");
  assert.equal(heraldry({ ...nation, name: "Elsewhere" }, "#cc3333"), flag);
  assert.ok(!heraldry(nation, "<invalid>").includes("<invalid>"));
  assert.notEqual(flag, heraldry(nation, "#332211"));
});
