import { isRequested } from "../../game/reroll.ts";
import type { WheelOutcome } from "../../game/nation.ts";
import type { WheelData } from "../../game/wheels.ts";
import { escapeHtml } from "../uiBits.ts";

const ideas: Record<string, [string, string]> = {
  factory: ["What if the whole country was one factory?",
    "M7 39V23l10-7v7l10-7v7l6-4 1-10h5l2 30ZM13 31h3m5 0h3m5 0h4M32 5q-4-4-9 0"],
  volcano: ["Make it rain bread instead of lava!",
    "M4 39q8-7 13-21h14q3 12 13 21ZM12 30l6-4 3 4 4-7 4 6 6-1M23 12l3-7m-9 8-5-5m20 6 6-4"],
  library: ["A library so big the librarians need horses.",
    "M24 15Q16 9 7 11v24q10-2 17 4 7-6 17-4V11q-9-2-17 4v24M12 18l7 2m-7 5 7 2m10-7 7-2m-7 9 7-2"],
  wall: ["If the border moves, can the wall follow it?",
    "M6 9h6v6h8V9h8v6h8V9h6v19H6ZM17 28l-5 11H6m22-11 3 11h7M7 21h34m-17 0v7"],
  sky: ["Give our sailors somewhere to dock in the clouds.",
    "M7 26q5 12 18 11t16-11ZM23 25V6L10 21h13m5-11 9 11h-9ZM6 42q2-5 8-2m19 1q6-5 10 0"],
  clock: ["Can we wind up the country before breakfast?",
    "M24 6a18 18 0 1 0 .01 0M24 14v10l8 5M24 6v4m0 28v4M6 24h4m28 0h4"],
};

function seal(id: string): string {
  return `<svg aria-hidden="true" viewBox="0 0 52 52" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round">
    <circle cx="26" cy="26" r="25" stroke-width="1" opacity=".5"/>
    <path transform="translate(2 2)" d="${ideas[id]?.[1] ?? "M24 5 42 24 24 43 6 24Z"}"/>
  </svg>`;
}

export function wonderBadge(wonder?: WheelOutcome): string {
  if (!wonder) return "";
  return `${seal(wonder.sliceId)}
    <div><small>National wonder · ${isRequested(wonder) ? "Requested" : "Rolled"}</small>
      <strong>${escapeHtml(wonder.label)}</strong></div>
    <span>${escapeHtml(wonder.blurb ?? "")}</span>
    <button type="button" aria-haspopup="dialog">Take a request</button>`;
}

export function wonderPicker(data: WheelData, current: WheelOutcome, choose: (id: string) => void): HTMLDialogElement {
  const dialog = document.createElement("dialog");
  dialog.className = "ws-requests";
  dialog.setAttribute("aria-labelledby", "ws-request-title");
  const slices = data.wheels.find(w => w.id === "wonder")!.slices;
  dialog.innerHTML = `<form method="dialog">
    <button class="ws-close" type="submit" autofocus>Cancel</button>
    <h2 id="ws-request-title">Take a request</h2>
    <p>Choose a preset idea to replace ${escapeHtml(current.label)} for free. Your choice will be marked as requested.</p>
    <div>${slices.map(s => `<button type="submit" value="${escapeHtml(s.id)}" aria-pressed="${s.id === current.sliceId}">
      ${seal(s.id)}<strong>${escapeHtml(s.label)}</strong>
      <em>“${escapeHtml(ideas[s.id]?.[0] ?? s.label)}”</em>
      <span>${escapeHtml(s.blurb ?? "")}</span>
    </button>`).join("")}</div>
  </form>`;
  dialog.addEventListener("close", () => {
    dialog.remove();
    if (dialog.returnValue) choose(dialog.returnValue);
  });
  return dialog;
}
