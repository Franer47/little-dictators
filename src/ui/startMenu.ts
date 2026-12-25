import { randomSeed } from "../game/random.ts";
import { loadMap, type GameMap } from "../map/gameMap.ts";
import { ATLAS_WIDTH, ATLAS_HEIGHT } from "../map/atlas.ts";
import { Terrain } from "../map/terrain.ts";
import { lonLatToPixel } from "../map/projection.ts";

export interface MapChoice {
  /** Map name in public/maps/ or the generated atlas option. */
  name: string;
  label: string;
  note: string;
}

/** Paired equal-area hemispheres on a brass graticule. The land is sampled from
 * the playable terrain so every procedural world gets its own atlas engraving. */
function drawHemispheres(canvas: HTMLCanvasElement, map: GameMap): void {
  const g = canvas.getContext("2d")!;
  const r = 382;
  const TAU = Math.PI * 2;
  g.clearRect(0, 0, canvas.width, canvas.height);
  const globe = g.createImageData(2 * r, 2 * r);
  const line = (x1: number, y1: number, x2: number, y2: number): void => {
    g.beginPath();
    g.moveTo(x1, y1);
    g.lineTo(x2, y2);
    g.stroke();
  };
  for (let side = 0; side < 2; side++) {
    const cx = 418 + side * 844;
    const cy = 440;
    for (let y = -r; y < r; y++) {
      for (let x = -r; x < r; x++) {
        const u = x / r, v = -y / r;
        const rho = u * u + v * v;
        if (rho > 1) continue;
        const scale = Math.sqrt(2 - rho);
        const lat = Math.asin(v * scale) * 360 / TAU;
        const lon = Math.atan2(u * scale, 1 - rho) * 360 / TAU;
        const [mx, my] = lonLatToPixel(map.meta, lon - 110 + side * 180, lat);
        const i = Math.floor(my) * map.width + map.wrapX(Math.floor(mx));
        const land = map.terrain[i] >= Terrain.Plains && map.terrain[i] !== Terrain.River;
        const hatch = (x + y) % 7 === 0;
        const grid = Math.abs(lon % 15) < 0.28 || Math.abs(lat % 15) < 0.28;
        const light = 1 - rho * 0.20 + (v - u) * 0.07;
        const ink = land ? light * (1 - Math.min(0.47, map.elevation[i] * 0.000105)) - (hatch ? 0.12 : 0) - (grid ? 0.11 : 0)
          : light + (grid ? 0.55 : 0) + (hatch ? 0.07 : 0);
        const p = 4 * ((y + r) * 2 * r + x + r);
        globe.data[p] = (land ? 237 : 32) * ink;
        globe.data[p + 1] = (land ? 201 : 76) * ink;
        globe.data[p + 2] = (land ? 137 : 80) * ink;
        globe.data[p + 3] = 255;
      }
    }
    g.putImageData(globe, cx - r, cy - r);
    g.save();
    g.translate(cx, cy);
    g.strokeStyle = "#d7bb7e";
    for (const offset of [2, 8, 25, 30]) {
      g.lineWidth = offset === 8 ? 4 : 1.5;
      g.beginPath();
      g.arc(0, 0, r + offset, 0, TAU);
      g.stroke();
    }
    for (let i = 0; i < 180; i++) {
      line(0, r + 10, 0, r + (i % 5 ? 15 : 24));
      g.rotate(TAU / 180);
    }
    g.restore();
  }
  g.save();
  g.translate(840, 440);
  g.strokeStyle = "#503c22";
  for (let i = 0; i < 8; i++) {
    for (const side of [-1, 1]) {
      g.fillStyle = side > 0 ? "#bc8647" : "#ffdfa2";
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(0, i % 2 ? 59 : 117);
      g.lineTo(20 * side, 26);
      g.closePath();
      g.fill();
      g.stroke();
    }
    g.rotate(TAU / 8);
  }
  g.restore();
}

/** The maps you can pick, first = selected by default. */
export const MAP_CHOICES: MapChoice[] = [
  { name: "earth", label: "Earth", note: "Standard campaign" },
  { name: "earth-1500", label: "Earth · Small", note: "Faster simulation" },
  { name: "earth-6000", label: "Earth · Detailed", note: "Experimental · slow on large worlds" },
  { name: "atlas", label: "New continents", note: "Generate a world from a seed" },
];

/**
 * Shows the start screen and waits until a map is picked (or Continue, when there's a saved
 * game). Returns the map's name, whether to continue the save, and a function to call once
 * that map is ready, which hides the screen.
 */
export function chooseMap(saved?: { map: string; label: string }): Promise<{ name: string; continue: boolean; done: () => void }> {
  const menu = document.querySelector<HTMLDivElement>("#start-menu")!;
  const list = menu.querySelector<HTMLDivElement>(".map-list")!;
  const start = menu.querySelector<HTMLButtonElement>(".start")!;
  const seedBox = menu.querySelector<HTMLElement>(".atlas-seed")!;
  const seed = menu.querySelector<HTMLInputElement>("#seed")!;
  const preview = menu.querySelector<HTMLCanvasElement>(".hemispheres")!;
  const caption = menu.querySelector<HTMLElement>(".caption")!;
  const selected = (): string => list.querySelector<HTMLInputElement>("input:checked")!.value;
  const mapId = (): string => selected() === "atlas" ? `atlas1-${seed.valueAsNumber}` : selected();
  let earth: Promise<GameMap> | undefined;
  let timer: number | undefined;
  let revision = 0;
  const showMap = (): void => {
    clearTimeout(timer);
    const request = ++revision;
    const generated = selected() === "atlas";
    seedBox.hidden = !generated;
    if (generated && !seed.validity.valid) {
      caption.textContent = "Enter a seed from 0 to 4294967295";
      return;
    }
    const id = mapId();
    const title = generated ? `Atlas № ${seed.valueAsNumber}` : MAP_CHOICES.find((m) => m.name === id)!.label;
    caption.textContent = "Charting the world…";
    timer = window.setTimeout(async () => {
      try {
        // The small Earth map represents the same coastlines at preview scale.
        const map = await (generated ? loadMap(id) : (earth ??= loadMap("earth-1500")));
        if (request !== revision) return;
        drawHemispheres(preview, map);
        caption.textContent = title;
      } catch {
        if (request === revision) caption.textContent = `${title} · preview unavailable`;
      }
    }, generated ? 200 : 0);
  };
  seed.value = String(randomSeed());
  seed.addEventListener("input", showMap);
  seed.addEventListener("keydown", (e) => {
    if (e.key === "Enter") start.click();
  });
  menu.querySelector(".shuffle")!.addEventListener("click", () => {
    seed.value = String(randomSeed());
    showMap();
  });
  list.addEventListener("change", showMap);
  let resume: HTMLButtonElement | null = null;
  if (saved) {
    resume = document.createElement("button");
    resume.className = "start continue";
    resume.innerHTML = `Continue<small></small>`;
    resume.querySelector("small")!.textContent = saved.label;
    start.before(resume);
    start.textContent = "New game";
  }

  list.replaceChildren(
    ...MAP_CHOICES.map((choice, k) => {
      const option = document.createElement("label");
      option.className = "map-option";
      option.innerHTML = `
        <input type="radio" name="map" value="${choice.name}" ${k === 0 ? "checked" : ""} />
        <span class="name">${choice.label}</span>
        <span class="size"></span>
        <span class="note">${choice.note}</span>`;
      // The size comes from the map's own file, so it's always right.
      if (choice.name === "atlas") {
        option.querySelector(".size")!.textContent = `${ATLAS_WIDTH} × ${ATLAS_HEIGHT}`;
      } else {
        fetch(`${import.meta.env.BASE_URL}maps/${choice.name}.json`)
          .then((res) => res.json())
          .then((meta: { width: number; height: number }) => {
            option.querySelector(".size")!.textContent = `${meta.width} × ${meta.height}`;
          })
          .catch(() => {});
      }
      // Double-click a map to start right away.
      option.addEventListener("dblclick", () => start.click());
      return option;
    }),
  );
  menu.hidden = false;
  showMap();
  (resume ?? start).focus();

  return new Promise((resolve) => {
    const go = (name: string, cont: boolean): void => {
      if (!cont && selected() === "atlas" && !seed.reportValidity()) return;
      clearTimeout(timer);
      revision++;
      earth = undefined;
      start.disabled = true;
      if (resume) resume.disabled = true;
      // The panel fades away; if the map takes a while, a quiet "Loading map…" shows.
      menu.classList.add("leaving");
      const done = (): void => {
        menu.classList.add("gone");
        window.setTimeout(() => (menu.hidden = true), 700);
      };
      resolve({ name, continue: cont, done });
    };
    start.addEventListener("click", () => go(mapId(), false));
    resume?.addEventListener("click", () => go(saved!.map, true), { once: true });
  });
}
