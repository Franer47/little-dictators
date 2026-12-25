import type { Camera } from "../render/camera.ts";
import { mapDisplay } from "../render/mapDisplay.ts";
import type { MapRenderer } from "../render/mapRenderer.ts";
import type { Placement } from "./placement.ts";
import { settings, setMapMode } from "./settings.ts";

export function applyMapSettings(renderer: MapRenderer): void {
  renderer.reducedEffects = settings.reducedEffects;
  for (const key of ["armies", "names", "borders", "wonders", "towns", "buildings"] as const) mapDisplay[key] = settings[key];
  mapDisplay.mode = settings.mode;
  document.body.classList.toggle("low-motion", settings.reducedEffects);
}

const paths = {
  home: "M3 6l5 4 4-7 4 7 5-4-2 11H5L3 6ZM6 21h12",
  banners: "M5 21V4m0 1q4-3 8-1t7 0v10q-3 2-7 0t-8 1",
  political: "M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2ZM9 3v16M15 5v16",
  terrain: "M1 19l8-14 5 8 3-5 6 11ZM6 11l3 1 2-2m3 3 2 4",
  minus: "M5 12h14",
  plus: "M5 12h14M12 5v14",
  fit: "M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5M9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0",
  hide: "M2 12Q12-3 22 12 12 27 2 12ZM9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0",
};
const tool = (key: keyof typeof paths, text: string, label = "") =>
  `<button type="button" data-tool="${key}" aria-label="${text}" title="${text}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[key]}"/></svg>${label ? `<span>${label}</span>` : ""}</button>`;

export function attachMapTools(p: Placement, camera: Camera, refresh: () => void): void {
  const dock = document.createElement("nav");
  dock.id = "map-tools";
  dock.setAttribute("aria-label", "Map controls");
  dock.innerHTML = tool("home", "Find your country (Home)") + "<i></i>" +
    tool("banners", "Banners map", "Banners") + tool("political", "Political map", "Political") +
    tool("terrain", "Terrain map", "Terrain") + "<i></i>" +
    tool("minus", "Zoom out (Q)") + tool("plus", "Zoom in (E)") +
    tool("fit", "Fit world (F)") + tool("hide", "Hide interface (H)");
  document.body.append(dock);
  const sync = (): void => {
    for (const button of dock.querySelectorAll<HTMLButtonElement>("button[data-tool]")) {
      const key = button.dataset.tool;
      if (key === "hide") {
        const hidden = document.body.classList.contains("map-only");
        button.title = hidden ? "Show interface (H)" : "Hide interface (H)";
        button.setAttribute("aria-label", button.title);
      } else if (key === "banners" || key === "political" || key === "terrain") {
        button.setAttribute("aria-pressed", String(key === settings.mode));
      }
    }
  };
  const toggle = (): void => {
    document.body.classList.toggle("map-only");
    sync();
  };
  sync();
  window.addEventListener("ld-settings", sync);
  dock.addEventListener("click", e => {
    const key = (e.target as Element).closest<HTMLButtonElement>("button")?.dataset.tool;
    if (key === "banners" || key === "political" || key === "terrain") return setMapMode(key);
    if (key === "home") return p.focusNation(p.world.mineId);
    if (key === "hide") return toggle();
    if (key === "fit") camera.fitToMap();
    if (key === "plus" || key === "minus") camera.zoomAt(key === "plus" ? 1.5 : 1/1.5, camera.viewWidth/2, camera.viewHeight/2);
    refresh();
  });
  window.addEventListener("keydown", e => {
    if (e.repeat || e.ctrlKey || e.altKey || e.metaKey || document.querySelector("dialog[open], #game-dialog:not([hidden]), #wheel-screen") ||
        (e.target as HTMLElement)?.closest("input, textarea, select, [contenteditable]")) return;
    if (e.code === "KeyH" || (e.code === "Escape" && document.body.classList.contains("map-only"))) {
      e.preventDefault();
      toggle();
    } else if (e.code === "Home" && p.world.mineId) {
      e.preventDefault();
      p.focusNation(p.world.mineId);
    }
  }, true);
  window.addEventListener("ld-menu", async () => {
    document.querySelector<HTMLDialogElement>("#settings-dialog")?.close();
    if (p.busy) {
      p.ui.toast("Finish placing your country or wait for the map to fill.");
      return;
    }
    p.ui.setSpeed(0);
    if (p.world.mineId && !await p.save()) {
      p.ui.toast("Could not save this campaign. Check browser storage.");
      return;
    }
    location.assign(location.pathname);
  });
}
