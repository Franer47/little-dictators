import type { MapOverlay, MapView } from "./mapRenderer.ts";
import { provinceColors, type ProvincePlan } from "../sim/provinces.ts";

// Keep vector geometry local to the edited realm. Camera motion reuses these paths.
export class ProvinceLayer implements MapOverlay {
  private shapes: { fill: Path2D; edges: Path2D; at: number }[] = [];

  constructor(private draft: () => ProvincePlan | null) {}

  invalidate(): void { this.shapes.length = 0; }

  draw(ctx: CanvasRenderingContext2D, v: MapView): void {
    const plan = this.draft();
    if (!plan) return this.invalidate();
    const width = plan.map.width;
    if (!this.shapes.length) this.shapes = plan.parts.map((part, id) => {
      const fill = new Path2D();
      const edges = new Path2D();
      for (const i of part.pixels) {
        const x = i % width, y = Math.floor(i / width);
        // One fill per horizontal run keeps large states cheap to pan.
        if (x === 0 || plan.membership.get(i - 1) !== id) {
          let end = x + 1;
          while (end < width && plan.membership.get(i + end - x) === id) end++;
          fill.rect(x, y, end - x, 1);
        }
        if (plan.membership.get(i - width) !== id) { edges.moveTo(x, y); edges.lineTo(x + 1, y); }
        if (plan.membership.get(i + width) !== id) { edges.moveTo(x, y + 1); edges.lineTo(x + 1, y + 1); }
        if (x === 0 || plan.membership.get(i - 1) !== id) { edges.moveTo(x, y); edges.lineTo(x, y + 1); }
        if (x === width - 1 || plan.membership.get(i + 1) !== id) { edges.moveTo(x + 1, y); edges.lineTo(x + 1, y + 1); }
      }
      return { fill, edges, at: plan.centre(part) };
    });
    ctx.save();
    for (const copy of v.copies) {
      const left = v.offsetX + copy * width * v.scale;
      ctx.setTransform(v.scale, 0, 0, v.scale, left, v.offsetY);
      this.shapes.forEach((shape, i) => {
        ctx.fillStyle = provinceColors[i % provinceColors.length] + (i === plan.selected ? "ee" : "bc");
        ctx.fill(shape.fill);
      });
      ctx.lineWidth = 1.4 * v.dpr / v.scale;
      ctx.strokeStyle = "#392a20";
      for (const shape of this.shapes) ctx.stroke(shape.edges);
      ctx.lineWidth = 2.4 * v.dpr / v.scale;
      ctx.strokeStyle = "#fff3ac";
      ctx.stroke(this.shapes[plan.selected].edges);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `bold ${13 * v.dpr}px Georgia, serif`;
      ctx.strokeStyle = "#201910";
      ctx.lineWidth = 3 * v.dpr;
      ctx.lineJoin = "round";
      this.shapes.forEach(({ at }, i) => {
        const name = plan.parts[i].name;
        if (i !== plan.selected && Math.sqrt(plan.parts[i].pixels.length) * v.scale < ctx.measureText(name).width) return;
        const x = left + (at % width + 0.5) * v.scale;
        const y = v.offsetY + (Math.floor(at / width) + 0.5) * v.scale;
        ctx.fillStyle = i === plan.selected ? "#fff3ac" : "#fff";
        ctx.strokeText(name, x, y);
        ctx.fillText(name, x, y);
      });
    }
    ctx.restore();
  }
}
