/** A visible patch of the ownership grid, in unwrapped coordinates. */
export interface WindowBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Elevation isolines cross between height samples, not along cell edges.
 * Use the same diagonal for the two triangles in every square, so a saddle
 * never produces crossing strokes. No extra contours across sea cliffs.
 */
export function elevationLines(bounds: WindowBounds, heightAt: (x: number, y: number) => number, interval: number): Path2D {
  const path = new Path2D();
  const triangle = (x: number, y: number, dx: number, dy: number, a: number, b: number, c: number): void => {
    // Right angle at (x,y). Its two other vertices are (x+dx,y), (x,y+dy).
    const low = Math.min(a,b,c), high = Math.max(a,b,c);
    if (low < 0 || low === high) return;
    for (let h = Math.max(1, Math.floor(low / interval) + 1) * interval; h <= high; h += interval) {
      const across = (a < h) !== (b < h);
      const down = (a < h) !== (c < h);
      if (across) path.moveTo(x + dx * (h-a)/(b-a), y);
      else path.moveTo(x, y + dy * (h-a)/(c-a));
      if (across && down) path.lineTo(x, y + dy * (h-a)/(c-a));
      else {
        const t = (h-b)/(c-b);
        path.lineTo(x + dx*(1-t), y + dy*t);
      }
    }
  };
  for (let y = bounds.top; y < bounds.bottom; y++) {
    let a = heightAt(bounds.left-1, y-1), c = heightAt(bounds.left-1, y);
    for (let x = bounds.left; x < bounds.right; x++) {
      const b = heightAt(x, y-1), d = heightAt(x,y);
      if (Math.max(a,b,c,d) >= interval) {
        triangle(x-0.5, y-0.5, 1, 1, a,b,c);
        triangle(x+0.5, y+0.5, -1, -1, d,c,b);
      }
      a=b; c=d;
    }
  }
  return path;
}

/**
 * March over squares between four adjacent cell centres. At a corner the two
 * countries share one quadratic curve. Junctions meet at the centre, including
 * a four-way tie. The simulation still owns the exact input cells.
 */
export function buildContours(bounds: WindowBounds, owner: (x: number, y: number) => number, selected: number) {
  const fills = new Map<number, Path2D>();
  const country = new Path2D(), coast = new Path2D(), highlight = new Path2D();
  const fill = (id: number): Path2D => {
    let p = fills.get(id);
    if (!p) {
      p = new Path2D();
      fills.set(id, p);
    }
    return p;
  };
  const edge = (a: number, b: number): Path2D =>
    selected && (a === selected || b === selected) ? highlight : a && b ? country : coast;
  const xs = [-0.5, 0.5, 0.5, -0.5], ys = [-0.5, -0.5, 0.5, 0.5];
  const corners = [0, 0, 0, 0];
  const { left, top, right, bottom } = bounds;
  for (let y = top; y < bottom; y++) {
    let a = owner(left - 1, y - 1), d = owner(left - 1, y);
    let run = left;
    for (let x = left; x < right; x++) {
      const b = owner(x, y - 1), c = owner(x, y);
      if (a === b && b === c && c === d) {
        if (x + 1 === right && a) fill(a).rect(run - 0.5, y - 0.5, right - run, 1);
        continue;
      }
      // Treat a whole run of interior tiles as one rectangle.
      if (a && run < x) fill(a).rect(run - 0.5, y - 0.5, x - run, 1);
      run = x + 1;
      corners[0] = a;
      corners[1] = b;
      corners[2] = c;
      corners[3] = d;
      a = b;
      d = c;

      let lone = -1;
      for (let k = 0; k < 4; k++) {
        const other = corners[(k + 1) % 4];
        if (other === corners[(k + 2) % 4] && other === corners[(k + 3) % 4]) {
          lone = k;
          break;
        }
      }
      if (lone >= 0) {
        const k = lone, j = (k + 1) % 4, l = (k + 3) % 4;
        const px = x + xs[k], py = y + ys[k];
        const sx = (px + x + xs[j]) / 2, sy = (py + y + ys[j]) / 2;
        const ex = (px + x + xs[l]) / 2, ey = (py + y + ys[l]) / 2;
        const bendX = x + xs[k] * 0.15, bendY = y + ys[k] * 0.15;
        const line = edge(corners[k], corners[j]);
        line.moveTo(sx, sy);
        line.quadraticCurveTo(bendX, bendY, ex, ey);
        if (corners[k]) {
          const p = fill(corners[k]);
          p.moveTo(px, py);
          p.lineTo(sx, sy);
          p.quadraticCurveTo(bendX, bendY, ex, ey);
          p.closePath();
        }
        if (corners[j]) {
          const p = fill(corners[j]);
          p.moveTo(ex, ey);
          p.quadraticCurveTo(bendX, bendY, sx, sy);
          for (let m = 1; m <= 3; m++) p.lineTo(x + xs[(k + m) % 4], y + ys[(k + m) % 4]);
          p.closePath();
        }
      } else {
        for (let k = 0; k < 4; k++) {
          const id = corners[k], j = (k + 1) % 4;
          if (id) fill(id).rect(x + Math.min(0, xs[k]), y + Math.min(0, ys[k]), 0.5, 0.5);
          if (id === corners[j]) continue;
          const line = edge(id, corners[j]);
          line.moveTo(x + (xs[k] + xs[j]) / 2, y + (ys[k] + ys[j]) / 2);
          line.lineTo(x, y);
        }
      }
    }
  }
  return { bounds, fills, country, coast, highlight };
}
