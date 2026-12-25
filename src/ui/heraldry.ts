import type { Nation } from "../game/nation.ts";

const divisions = [
  "M0 0h22v3H0zM0 10h22v3H0z",
  "M0 0h11v6.5H0zM11 6.5h11V13H11z",
  "M0 0h5v13H0zM17 0h5v13h-5z",
  "M0 0h5l17 10v3h-5L0 3z",
  "M0 0h3l8 5 8-5h3v2l-8 4.5 8 4.5v2h-3l-8-5-8 5H0v-2l8-4.5L0 2z",
  "M0 0l9 6.5L0 13zM22 0v13l-9-6.5z",
];
const charges = [
  "M0-3.3 1-1.1 3.3 0 1 1 0 3.3-1 1-3.3 0-1-1z",
  "M-3-2.2-1.3-.5 0-2.7 1.3-.5 3-2.2 2.3 1.3H-2.3zM-2.3 1.8H2.3V2.5H-2.3z",
  "M0-3.4 2.8-1.2V2.2H-2.8V-1.2zM-1 2.2V0H1V2.2z",
  "M0-3.5.9-1.2 3.3-1.1 1.4.6 2.1 2.9 0 1.5-2.1 2.9-1.4.6-3.3-1.1-.9-1.2z",
  "M0-3.4 1.4-.7 2.9-1.5 2.3.6.8 1.2 1.3 2.7H-1.3L-.8 1.2-2.3.6-2.9-1.5-1.4-.7z",
];

function variant(value: string, count: number): number {
  let index = 0;
  for (const ch of value) index = (index * 31 + ch.charCodeAt(0)) >>> 0;
  return index % count;
}

/** Identical in every panel, including older saves. Only vetted paths and colours become markup. */
export function flagDesign(nation: Nation, color: string) {
  const { government, culture, ideology, religion } = nation.results;
  const field = /^#[0-9a-f]{6}$/i.test(color) ? color : "#63666c";
  const layout = variant(`${culture?.sliceId}/${religion?.sliceId}`, divisions.length);
  const gov = government?.sliceId ?? "";
  const mark = gov.includes("monarchy") ? 1 : gov === "city-state" ? 2 : variant(gov, charges.length);
  const darks = ["#192f48", "#55182d", "#173632", "#2d203d"];
  const ink = darks[variant(ideology?.sliceId ?? "", darks.length)];
  const rgb = Number.parseInt(field.slice(1), 16);
  const light = 0.3 * (rgb >> 16) + 0.59 * ((rgb >> 8) & 255) + 0.11 * (rgb & 255);
  const metal = nation.results.golden?.golden ? "#ffd276" : "#fff0c8";
  return { field, ink, metal, division: divisions[layout], contrast: light > 142 ? ink : metal, charge: charges[mark] };
}

export function heraldry(nation: Nation, color: string): string {
  const { field, ink, metal, division, contrast, charge } = flagDesign(nation, color);
  return `<path d="M0 0h22v13H0z" fill="${field}"/>
    <path d="${division}" fill="${contrast}"/>
    <circle cx="11" cy="6.5" r="4.3" fill="${ink}" stroke="${metal}" stroke-width=".5"/>
    <path transform="translate(11 6.5)" d="${charge}" fill="${metal}" fill-rule="evenodd"/>`;
}
