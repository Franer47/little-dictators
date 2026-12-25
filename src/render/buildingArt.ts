// Hand-drawn miniatures on a 64-unit plate. Broad silhouettes and dark outlines
// survive small map scales. The same self-contained SVG works in the ledger.
const ink = "#292033", cream = "#fff0bc", ochre = "#c27b42", gold = "#ffc74a";
const scarlet = "#e55436", wine = "#963552", blue = "#366696", stone = "#a7bec3";
const aqua = "#44d0bc", green = "#528758", timber = "#754035", light = "#fffce7";
const path = (fill: string, d: string, stroke = ink, width = 2.8) =>
  `<path fill="${fill}" d="${d}" stroke="${stroke}" stroke-width="${width}"/>`;
const face = (fill: string, d: string) => path(fill, d, "none");
const line = (d: string, stroke = ink, width = 2.8) => path("none", d, stroke, width);
const dot = (x: number, y: number, r: number, fill: string, width = 2) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="${ink}" stroke-width="${width}"/>`;
const banner = (x: number, y: number, color: string) =>
  `<g transform="translate(${x} ${y})">${line("M0 0V19")}${path(color, "M0 1Q8-1 16 5L12 8L16 12Q7 8 0 11Z", ink, 2)}</g>`;
const lawn = path(green, "M4 51Q28 39 60 51L54 57L25 60L9 57Z");
const footing = path(ochre, "M6 52H58L61 57H3Z");
const arch = path(ink, "M26 54V44A6 6 0 0 1 38 44V54Z");
const base = path(cream, "M9 30H55V53H9Z") + face(ochre, "M45 32H53V51H45Z");

const designs: Record<string, string> = {
  // A four-sail windmill over rows of grain.
  farm: lawn + path(gold, "M4 51Q12 39 29 42L54 56L24 59Z")
    + line("M10 52L20 44M18 56L28 46M28 57L36 51", ochre, 2.3)
    + path(cream, "M24 22H41L49 51H17Z") + face(ochre, "M34 23H40L47 50H35Z")
    + path(scarlet, "M19 24L32 9L46 24Z")
    + path(timber, "M27 52V44Q32 37 37 44V52Z", ink, 2)
    + [0, 90, 180, 270].map(a => `<g transform="rotate(${a} 32 26)">${path(light, "M32 26L11 15L17 6Z", ink, 2.6)}</g>`).join("")
    + dot(32, 26, 4, gold),

  // Rust-red outcrop, timbered adit and a laden ore wagon.
  mine: path("#b36141", "M3 50L10 27L18 24L26 7L39 12L47 24L54 26L61 50Z")
    + face("#e9a052", "M6 47L12 28L21 25L27 10L36 13L28 17L18 42Z")
    + face("#654051", "M36 14L44 26L52 28L58 48H44Z")
    + path(ink, "M14 50L18 26H45L49 50Z")
    + line("M15 49L18 27H44L48 49M14 27H48", ochre, 5)
    + line("M15 25H47M29 29V34", cream, 2)
    + dot(29, 36, 3, gold, 1)
    + path(stone, "M31 44L36 36L42 40L50 35L56 44Z")
    + path(blue, "M28 43H60L55 54H33Z") + dot(37, 56, 3, ochre) + dot(51, 56, 3, ochre)
    + line("M6 55L19 47M17 57L25 48", cream, 2.5),

  // Striped market awning above baskets of fruit.
  market: path(timber, "M10 22H54V53H10Z")
    + line("M14 25V48M50 25V48", gold, 3)
    + path(scarlet, "M4 27L13 10H51L60 27V30Q54 39 49 30Q43 39 38 30Q32 39 26 30Q21 39 15 30Q9 39 4 30Z")
    + face(cream, "M21 12H28L26 30Q21 37 15 30ZM36 12H43L49 30Q43 37 38 30Z")
    + line("M6 27H58", ink, 2)
    + dot(20, 41, 5, gold) + dot(29, 39, 5, scarlet) + dot(39, 41, 5, "#9cda68")
    + path(ochre, "M7 43H57V55H7Z") + line("M12 47H52", cream, 2.5)
    + line("M22 50V54M42 50V54", timber),

  // Iron chimney and glowing stone forge.
  workshop: path(timber, "M38 10H51L54 42H36Z")
    + path(stone, "M36 6H53V14H36Z") + line("M41 19H49", ochre, 3)
    + path(stone, "M9 29L26 17L55 30V53H9Z")
    + path(scarlet, "M4 30L24 12L36 13L60 30H43L25 20L10 33Z")
    + path(ink, "M15 51V39A11 11 0 0 1 37 39V51Z")
    + face(scarlet, "M16 50Q16 42 22 36L24 41L29 31Q39 44 34 50Z")
    + face(gold, "M20 50L22 43L25 45L29 39L32 50Z")
    + footing + path("#56607b", "M34 38H60L54 45H50L57 54H36L43 45H38Z")
    + line("M39 41H54", cream, 2.2),

  // Twin battlements with an iron portcullis.
  fort: banner(30, 4, scarlet) + path(ochre, "M12 22H52V54H12Z")
    + path(stone, "M15 28H49V51H15Z") + arch + line("M30 41V52M35 41V52M27 46H38", ochre, 2)
    + [4, 41].map(x => `<g transform="translate(${x} 0)">${path(cream, "M0 15H6V20H12V15H19V27L17 30L19 54H0L2 30L0 27Z")}${face(stone, "M11 24H17L15 31L17 52H11Z")}${line("M2 27H17M9 34V41")}</g>`).join("")
    + footing,

  // A scarlet campaign tent, pennant and a gilded shield.
  barracks: lawn + banner(29, 4, gold)
    + path(scarlet, "M4 41Q20 32 29 15Q44 31 59 40L56 54H7Z")
    + face(wine, "M31 21L52 39L55 51H39Z")
    + path(cream, "M9 40L29 16L45 40L45 53H9Z")
    + path(timber, "M17 53L28 31L36 53Z")
    + line("M9 40L5 54M54 38L60 52")
    + path(blue, "M36 34L47 31L58 34V45Q57 54 47 58Q37 54 36 45Z")
    + line("M47 36V51M41 42H53", gold, 3),

  // A lateen trader on a bright wake.
  port: banner(32, 4, scarlet) + line("M32 17V46", timber, 4)
    + path(cream, "M28 11L6 40L28 37Z")
    + path(light, "M35 16Q51 21 57 38L35 36Q41 26 35 16Z")
    + face("#d8a460", "M13 36L26 24V35Z")
    + path(timber, "M4 41Q30 46 60 40L49 54H15Z")
    + line("M13 46Q34 49 51 45", gold, 2.8)
    + path("#2687ae", "M3 52Q11 59 18 52Q25 59 32 52Q39 59 46 52Q53 59 61 52L57 59H8Z", ink, 2)
    + line("M11 57L18 54M25 57L32 54M39 57L46 54", aqua, 2),

  // Schoolhouse, bell tower and open primer.
  school: base + path(blue, "M3 30L14 16H50L61 30Z")
    + path(cream, "M25 13H39V29H25Z") + dot(32, 20, 3, gold, 1.7)
    + path(scarlet, "M21 14L32 4L43 14Z")
    + line("M14 35V44M50 35V44", blue, 4)
    + footing + path(wine, "M11 39H53V56H11Z")
    + path(light, "M15 35Q25 33 32 39Q39 33 49 35V52Q39 51 32 56Q25 51 15 52Z")
    + line("M32 40V54M20 41L27 43M37 43L44 41M20 46L27 48M37 48L44 46", timber, 2),

  // Patinated dome, gold finial and a marble colonnade.
  temple: line("M32 6V16", gold, 4) + dot(32, 6, 3, gold)
    + path(aqua, "M12 28Q13 17 26 13L32 9L38 13Q51 17 52 28Z")
    + face("#247876", "M34 13Q41 19 40 26H49Q47 18 34 13Z")
    + line("M21 24Q22 18 30 15", cream, 2.5)
    + path(blue, "M11 28H53V52H11Z")
    + [12, 23, 34, 45].map(x => path(cream, `M${x} 31h7v21h-7Z`, ink, 2)).join("")
    + path(gold, "M7 27H57L54 33H10Z") + footing + line("M9 55H55", cream, 2),
};

/** Unknown building types from custom eras get a neutral house. */
export function buildingArt(id: string): string {
  const art = Object.hasOwn(designs, id) ? designs[id] : base + arch + path(scarlet, "M5 31L32 9L59 31Z") + footing;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 64 64" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="32" cy="54" rx="30" ry="7" fill="#241628" opacity=".46"/>${art}</svg>`;
}
