import { loadPref, savePref } from "./prefs.ts";
import "./settings.css";

const modes = ["banners", "political", "terrain"] as const;
type Mode = typeof modes[number];
const saved = loadPref<string>("mode", "banners");

export const settings = {
  mode: modes.find(m => m === saved) ?? "banners",
  names: loadPref<boolean>("names", true),
  towns: loadPref<boolean>("towns", true),
  buildings: loadPref<boolean>("buildings", true),
  wonders: loadPref<boolean>("wonders", true),
  armies: loadPref<boolean>("armies", true),
  borders: loadPref<boolean>("borders", true),
  reducedEffects: loadPref<boolean>("reducedEffects", globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false),
  news: loadPref<boolean>("news", true),
  compact: loadPref<boolean>("compact", false),
};

type Toggle = Exclude<keyof typeof settings, "mode">;
const layers: Record<Toggle, string> = {
  names: "Country names", towns: "Towns", wonders: "National wonders", armies: "Armies",
  buildings: "Buildings", borders: "Borders", news: "News feed", compact: "Compact interface", reducedEffects: "Reduced effects",
};

let dialog: HTMLDialogElement | undefined;

function sync(): void {
  document.body.classList.toggle("compact-ui", settings.compact);
  document.body.classList.toggle("hide-news", !settings.news);
  document.body.classList.toggle("ld-reduced", settings.reducedEffects);
  dialog?.querySelectorAll("input").forEach(input => {
    input.checked = input.name === "mode" ? input.value === settings.mode : settings[input.name as Toggle];
  });
}

function changed(key: keyof typeof settings): void {
  savePref(key, settings[key]);
  sync();
  window.dispatchEvent(new Event("ld-settings"));
}

export function setMapMode(mode: Mode): void {
  if (settings.mode === mode) return;
  settings.mode = mode;
  changed("mode");
}

export function initSettings(): void {
  if (dialog) return;
  const field = (key: Toggle) => `<label><span>${layers[key]}</span><input type="checkbox" name="${key}" role="switch"></label>`;
  const box = document.createElement("dialog");
  box.id = "settings-dialog";
  box.setAttribute("aria-labelledby", "ld-settings-heading");
  box.innerHTML = `
    <header><h2 id="ld-settings-heading">Settings</h2><button class="close-settings" aria-label="Close settings">×</button></header>
    <fieldset><legend>Map style</legend><div class="ld-modes">
      ${modes.map(m => `<label><input type="radio" name="mode" value="${m}">
        <span class="style-sample ${m}"></span>${m}</label>`).join("")}
    </div></fieldset>
    <div class="ld-columns">
      <fieldset><legend>Map layers</legend>
        ${field("names")}${field("towns")}${field("buildings")}${field("wonders")}${field("armies")}${field("borders")}
      </fieldset>
      <fieldset><legend>Interface</legend>
        ${field("news")}${field("compact")}${field("reducedEffects")}
        <p>Reduced effects simplify the map for smoother play.</p>
      </fieldset>
    </div>
    <footer><button class="to-menu">Main menu</button><button class="settings-done">Done</button></footer>`;
  box.addEventListener("change", e => {
    const input = e.target as HTMLInputElement;
    if (input.name === "mode") setMapMode(input.value as Mode);
    else {
      const key = input.name as Toggle;
      settings[key] = input.checked;
      changed(key);
    }
  });
  box.querySelector(".to-menu")!.addEventListener("click", () => {
    window.dispatchEvent(new Event("ld-menu"));
  });
  box.querySelectorAll(".close-settings, .settings-done").forEach(button => button.addEventListener("click", () => box.close()));
  document.body.append(box);
  dialog = box;
  document.querySelectorAll(".open-settings").forEach(button => button.addEventListener("click", openSettings));
  sync();
}

export function openSettings(): void {
  if (!dialog) initSettings();
  if (dialog!.open) return;
  dialog!.querySelector<HTMLButtonElement>(".to-menu")!.hidden = !!document.querySelector("#hud[hidden]");
  dialog!.showModal();
}
