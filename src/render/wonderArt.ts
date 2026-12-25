// Tiny atlas illustrations. All six share a 100-unit artboard and an engraved outline.
export const wonderNames = {
  factory: "Mega Factory", volcano: "Bread Volcano", library: "Infinite Library",
  wall: "Walking Wall", sky: "Sky Harbour", clock: "Clockwork Nation",
};
export type WonderId = keyof typeof wonderNames;

const ink = "#282131", gold = "#ffc658", light = "#fff1ba", brass = "#c17a38";
const red = "#bd4936", slate = "#536178", shadow = "#34394e", teal = "#47b6b0";
const paths = new Map<string, Path2D>();

export function wonderArt(c: CanvasRenderingContext2D, id: WonderId, time: number): void {
  c.lineJoin = "round";
  c.lineCap = "round";
  const shape = (d: string, fill: string, edge = ink, width = 2.2): void => {
    let p = paths.get(d);
    if (!p) paths.set(d, p = new Path2D(d));
    if (fill) { c.fillStyle = fill; c.fill(p); }
    if (edge) { c.strokeStyle = edge; c.lineWidth = width; c.stroke(p); }
  };
  const line = (d: string, color = ink, width = 2): void => shape(d, "", color, width);
  const oval = (x: number, y: number, rx: number, ry: number, fill: string, edge = ink): void => {
    c.beginPath();
    c.ellipse(x, y, rx, ry, 0, 0, 2 * Math.PI);
    c.fillStyle = fill;
    c.fill();
    if (edge) { c.strokeStyle = edge; c.lineWidth = 2; c.stroke(); }
  };
  const at = (x: number, y: number, rotation: number, paint: () => void): void => {
    c.save(); c.translate(x, y); c.rotate(rotation); paint(); c.restore();
  };
  const gear = (x: number, y: number, r: number, angle: number): void => at(x, y, angle, () => {
    c.scale(r / 18, r / 18);
    shape("M-4-19H4L5-14L9-12L14-14L19-7L14-3V3L19 7L14 14L9 12L5 14L4 19H-4L-5 14L-9 12L-14 14L-19 7L-14 3V-3L-19-7L-14-14L-9-12L-5-14Z", gold);
    oval(0, 0, 8, 8, brass);
    oval(0, 0, 3, 3, shadow, "");
  });
  oval(50, 84, 42, 9, "#20141e80", "");
  switch (id) {
    case "factory": {
      // Riveted chimneys rise above a row of north lights. The lit furnace drives the flywheel.
      for (const [x, y] of [[31, 30], [48, 21], [65, 27]]) {
        for (let i = 0; i < 3; i++) {
          const t = (time * 0.47 + i / 3 + x / 24) % 1;
          c.save();
          c.globalAlpha = 0.88 * (1 - t);
          oval(x + t * t * 19, y - 4 - t * 21, 4 + t * 9, 5 + t * 4, "#fff1d9", slate);
          c.restore();
        }
        at(x, y, 0, () => {
          shape("M-4 0H4L7 39H-7Z", red);
          line("M-3 7H3M-4 17H4", light, 4);
          shape("M-6 0H6V4H-6Z", slate);
        });
      }
      shape("M10 60L29 44V56L48 40V52L67 36L90 45V77L67 88L10 81Z", "#df7546");
      shape("M67 36L90 45V77L67 88Z", "#85433d");
      line("M10 60L29 44V56L48 40V52L67 36", light, 3);
      shape("M14 62L27 60V72L14 71ZM33 58L46 56V70L33 71ZM52 54L63 52V69L52 70Z", gold);
      line("M20 62V71M39 58V70M57 54V69M11 76H62");
      shape("M73 84V63Q79 53 85 59V79Z", ink);
      shape("M75 81Q73 75 78 68L79 74L83 66V78Z", gold, "");
      gear(47, 77, 13, time / 3);
      break;
    }
    case "volcano": {
      shape("M6 83L24 63L37 33L64 33L77 64L96 82Q57 96 6 83Z", "#925043");
      shape("M6 83L25 62L37 33L47 34L36 70L46 58L36 86Z", "#d38348", "");
      shape("M63 42L77 64L96 82L69 87L59 63L73 71Z", "#633c3b", "");
      shape("M22 63L37 33L64 33L78 64L64 53L58 59L51 45L41 68L39 49Z", "#f66524");
      oval(50, 34, 15, 5, gold);
      line("M48 35L39 14M53 33L68 9M54 28L79 22", gold, 3);
      for (const [x,y,a] of [[22,27,-0.6],[49,11,0.25],[74,18,-0.8],[64,75,-0.38]]) {
        at(x,y,a, () => {
          shape("M-13 1Q-11-10 2-8Q15-7 14 2Q13 8 0 7Q-14 7-13 1Z", "#ef9e32");
          line("M-6-6L-8-1M2-6L0 0M9-4L7 0", light, 3);
        });
      }
      break;
    }
    case "library": {
      // A spiral of books climbs out of a great open codex.
      for (let i = 0; i < 8; i++) at(49 + Math.sin(i*1.25)*10, 57-i*6, i%2 ? 0.07 : -0.08, () => {
        shape("M-20-4H20V4H-20Q-25 0-20-4Z", [red, teal, "#865da0"][i%3]);
        line("M-11 0H17", light, 4);
      });
      shape("M7 58Q31 50 50 64Q69 50 93 58V81L51 91L7 81Z", "#6c3261");
      shape("M12 53Q33 51 50 64Q68 51 88 53V76Q66 75 50 86Q34 75 12 76Z", light);
      line("M50 64V86M19 61L42 67M19 67L42 73M58 67L80 61M58 73L80 67", brass);
      line("M48 15C20-10 21 39 48 15S76 40 48 15", ink, 8);
      line("M48 15C20-10 21 39 48 15S76 40 48 15", gold, 4);
      break;
    }
    case "wall": {
      for (const x of [17,43,68]) at(x,57,0, () => {
        shape("M-4 0H8L17 13L10 25H21L24 31H0L6 15Z", slate);
        oval(11,14,5,5,gold);
      });
      shape("M9 62V26H19V34H28V26H38V34H47V26H57V34H66V26H76V34H84V26H93V62Z", "#c4a58b");
      line("M10 43H91M10 53H91M23 43V53M74 43V53M16 53V62M83 53V62", "#765964");
      shape("M34 65V23H30V12H40V18H48V12H56V18H64V12H72V23H68V65Z", "#edd0a2");
      shape("M41 65V48A10 10 0 0 1 61 48V65Z", shadow);
      line("M46 43V63M56 43V63M41 51H60", gold);
      line("M44 27L48 30M58 27L54 30", ink, 4);
      break;
    }
    case "sky": {
      for (const x of [24,54,73]) oval(x,72,22,9,"#fff5dd","");
      shape("M34 68L28 34H69L63 68L52 85Z", slate);
      shape("M12 61L48 51L90 60L54 76Z", "#b57948");
      line("M24 62L56 72M38 58L70 68M50 55L82 64", gold);
      shape("M23 13L9 6L12 23L6 37L26 31Z", red);
      oval(53,24,37,19,"#f2d499");
      shape("M17 24Q51 10 90 24Q51 37 17 24Z", teal);
      line("M33 9Q25 24 33 39M70 8Q79 24 70 39M36 41L41 49M68 41L61 49");
      shape("M35 47H66L61 55H42Z", brass);
      line("M21 51V67M81 49V66", ink, 4);
      break;
    }
    case "clock": {
      gear(25,59,22,-time/4);
      gear(74,60,19,-time/4);
      shape("M33 35H68L75 86H26Z", "#506478");
      shape("M40 48H60V82H40Z", shadow);
      at(50,48,Math.sin(time*1.9)*0.17, () => {
        line("M0 1V27",gold,3);
        oval(0,26,6,6,gold);
      });
      gear(50,34,29,time/5);
      oval(50,34,22,22,light);
      for (let i=0; i<12; i++) at(50,34,i*Math.PI/6, () => line("M0-17V-19"));
      line("M39 26L50 34L62 23",ink,3.5);
      oval(50,34,3,3,red);
    }
  }
}
