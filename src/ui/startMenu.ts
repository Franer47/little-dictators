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

/** A fixed celestial chart surrounds the globe. Draw once, even on high-refresh displays. */
function firmament(canvas: HTMLCanvasElement): void {
  const g = canvas.getContext("2d")!;
  let seed = 1444;
  const next = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < 2100; i++) {
    const x = next() * canvas.width, y = next() * canvas.height;
    g.fillStyle = `rgba(245,221,169,${next() * .7})`;
    g.fillRect(x, y, 2, 2);
    if (i % 50 === 0) {
      g.fillRect(x - 5, y, 12, 1);
      g.fillRect(x, y - 5, 1, 12);
    }
  }
  g.translate(1390, 600);
  g.strokeStyle = "#e4bd7520";
  for (let i = 0; i < 9; i++) {
    g.beginPath();
    g.arc(620, 0, 820, 0, 2 * Math.PI);
    g.stroke();
    g.rotate(2 * Math.PI / 9);
  }
}

/** Orthographic view centred on the Mediterranean and northeast Africa.
 * Project each visible point back into the playable altitude and terrain grids. */
function astrolabe(canvas: HTMLCanvasElement, map: GameMap): void {
  const g = canvas.getContext("2d")!;
  const r = 604, center = canvas.width / 2, rad = Math.PI / 180;
  const globe = g.createImageData(r * 2, r * 2);
  const cos = Math.cos(24 * rad), sin = Math.sin(24 * rad);
  const h = map.elevation;
  for (let y = -r; y < r; y++) {
    for (let x = -r; x < r; x++) {
      const u = x / r, v = -y / r;
      const z = Math.sqrt(1 - u*u - v*v);
      if (!Number.isFinite(z)) continue;
      const lat = Math.asin(v * cos + z * sin) / rad;
      const lon = 25 + Math.atan2(u, z * cos - v * sin) / rad;
      const [mx, my] = lonLatToPixel(map.meta, lon, Math.min(lat, map.meta.latTop));
      const i = Math.floor(my) * map.width + map.wrapX(Math.floor(mx));
      const land = map.terrain[i] >= Terrain.Plains && map.terrain[i] !== Terrain.River;
      const relief = Math.tanh(((h[i+1] - h[i-1]) + (h[i+map.width] - h[i-map.width]) || 0) / 940);
      const light = .57 + .46 * z - .46 * u + .29 * v;
      const hatch = (x + y) % 7 === 0 ? .07 : 0;
      const ink = Math.max(.14, light + relief * .35 - hatch - Math.min(.24, Math.abs(h[i]) / 16500));
      const grid = Math.abs(lon / 15 - Math.round(lon / 15)) < .004 || Math.abs(lat / 15 - Math.round(lat / 15)) < .004;
      const rim = Math.pow(1-z, 6);
      const shine = rim * 116 + (grid ? (land ? -36 : 45) : 0) + (map.terrain[i] === Terrain.ShallowWater ? 18 : 0);
      const p = 4 * ((y+r) * 2*r + x+r);
      globe.data[p] = (land ? 215 : 21) * ink + shine;
      globe.data[p+1] = (land ? 172 : 77) * ink + shine + 5;
      globe.data[p+2] = (land ? 104 : 89) * ink + shine * .8 + 11;
      globe.data[p+3] = 255;
    }
  }
  g.putImageData(globe, center-r, center-r);
  g.save();
  g.translate(center, center);
  const brass = g.createLinearGradient(-410, -480, 500, 530);
  ["#fff1bc","#ad743b","#f8dfa1","#805027","#f9d691"].forEach((c,i) => brass.addColorStop(i/4, c));
  g.strokeStyle = brass;
  for (const [offset, width] of [[1,4],[9,1],[19,5],[46,1],[91,4],[97,1],[108,2]]) {
    g.lineWidth = width;
    g.beginPath();
    g.arc(0,0,r+offset,0,2*Math.PI);
    g.stroke();
  }
  g.textAlign = "center";
  g.font = "24px Georgia, serif";
  g.fillStyle = "#ffdfa4";
  for (let i = 0; i < 360; i++) {
    g.lineWidth = i % 5 === 0 ? 3 : 1;
    g.beginPath();
    g.moveTo(0, -r-23);
    g.lineTo(0, -r-(i % 5 ? 32 : 44));
    g.stroke();
    if (i % 15 === 0) g.fillText(["N","E","S","W"][i / 90] ?? i + "°", 0, -r-60);
    if (i % 45 === 0) {
      g.beginPath();
      g.moveTo(0,-r-128);
      g.lineTo(10,-r-104);
      g.lineTo(0,-r-86);
      g.lineTo(-10,-r-104);
      g.closePath();
      g.fill();
    }
    g.rotate(rad);
  }
  g.restore();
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
  const menu = document.querySelector<HTMLElement>("#start-menu")!;
  const home = menu.querySelector<HTMLElement>(".frontispiece")!;
  const picker = menu.querySelector<HTMLElement>(".atlas-picker")!;
  const globe = menu.querySelector<HTMLCanvasElement>(".astrolabe")!;
  const figure = menu.querySelector<HTMLElement>(".map-preview")!;
  const campaign = menu.querySelector<HTMLButtonElement>(".new-campaign")!;
  const resume = menu.querySelector<HTMLButtonElement>(".continue")!;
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
  if (saved) {
    resume.hidden = false;
    resume.querySelector("small")!.textContent = saved.label;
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
  firmament(menu.querySelector<HTMLCanvasElement>(".star-chart")!);
  earth = loadMap("earth-1500");
  earth.then(map => {
    if (!menu.classList.contains("leaving")) astrolabe(globe, map);
  }).catch(() => {
    earth = undefined;
    globe.hidden = true;
  });
  const switchPage = (setup: boolean): void => {
    home.hidden = globe.hidden = setup;
    picker.hidden = figure.hidden = !setup;
    menu.scrollTop = 0;
    if (setup) {
      showMap();
      list.querySelector<HTMLInputElement>("input:checked")!.focus({ preventScroll: true });
    } else {
      clearTimeout(timer);
      revision++;
      campaign.focus({ preventScroll: true });
    }
  };
  campaign.addEventListener("click", () => switchPage(true));
  menu.querySelector(".back")!.addEventListener("click", () => switchPage(false));
  menu.addEventListener("keydown", e => {
    if (e.key === "Escape" && !picker.hidden) {
      e.stopPropagation();
      switchPage(false);
    }
  });
  (saved ? resume : campaign).focus({ preventScroll: true });

  return new Promise((resolve) => {
    const go = (name: string, cont: boolean): void => {
      if (!cont && selected() === "atlas" && !seed.reportValidity()) return;
      clearTimeout(timer);
      revision++;
      earth = undefined;
      start.disabled = true;
      resume.disabled = true;
      menu.inert = true;
      // The panel fades away; if the map takes a while, a quiet "Loading map…" shows.
      menu.classList.add("leaving");
      const done = (): void => {
        menu.classList.add("gone");
        window.setTimeout(() => {
          menu.hidden = true;
          // The title screen is recreated on return. Release its three large backing stores now.
          menu.querySelectorAll("canvas").forEach(c => c.width = c.height = 0);
        }, 700);
      };
      resolve({ name, continue: cont, done });
    };
    start.addEventListener("click", () => go(mapId(), false));
    if (saved) resume.addEventListener("click", () => go(saved.map, true), { once: true });
  });
}
