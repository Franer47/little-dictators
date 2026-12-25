import { branches, fields, learningRates } from "../sim/discoveries.ts";
import type { NationLive, World } from "../sim/world.ts";
import { badge } from "./icons.ts";

export type ActivityTarget = "build" | "army" | "council" | "discoveries" | { at: number };

interface Item {
  target: ActivityTarget;
  title: string;
  detail: string;
  time: string;
  icon: string;
  building?: string;
  progress?: number;
  blocked?: boolean;
}

type Project = NationLive["building"][number] & { monthsTotal?: number; commissionedBy?: number };
const months = (n: number) => `${n} mo`;

/** Snapshot of the country's work. The first item is also the one-line summary.
 * Keep exact countdowns separate from estimates for variable research rates. */
export function activityRows(w: World): Item[] {
  const id = w.mineId;
  const l = w.live[id - 1];
  if (!l?.alive) return [];
  const items: Item[] = [];
  const sites: Project[] = l.building.slice().sort((a, b) => a.monthsLeft - b.monthsLeft);
  for (const site of sites) {
    const spec = w.buildingSpec(site.id);
    const source = site.commissionedBy ? (site.commissionedBy === id ? "Your order" : "Inherited order")
      : site.monthsTotal ? "Local project" : "Under construction";
    items.push({
      target: { at: site.at }, building: site.id, icon: spec?.icon ?? "columns",
      title: `Building ${spec?.name ?? site.id}`, time: months(site.monthsLeft),
      detail: source + " · Locate worksite",
      // Legacy saves only retain the countdown. Current bonuses can differ from
      // those at the start of a project, especially after a conquest.
      progress: site.monthsTotal ? Math.max(0, 1 - site.monthsLeft / site.monthsTotal) : undefined,
    });
  }
  const queued = l.buildQueue ?? [];
  for (let i = 0; i < queued.length;) {
    const key = queued[i];
    const spec = w.buildingSpec(key);
    const reason = i ? "" : !spec ? "Project unavailable." : w.whyCantBuild(id, spec);
    let end = i + 1;
    while (queued[end] === key) end++;
    const count = end - i;
    const detail = i ? `Behind ${i} earlier order${i === 1 ? "" : "s"}.` : reason || "Ready for the next monthly check.";
    items.push({
      target: "build", icon: spec?.icon ?? "columns", building: key,
      title: `${spec?.name ?? key}${count > 1 ? " ×" + count : ""}`, time: `Queue #${i+1}`,
      detail, blocked: i === 0 && !!reason,
    });
    i = end;
  }

  // A single order can recruit hundreds of divisions. Group by readiness date.
  const cohorts = new Map<number, number>();
  for (const d of l.divisions) if (d.training > 0) cohorts.set(d.training, (cohorts.get(d.training) ?? 0) + 1);
  for (const [left, count] of [...cohorts].sort(([a], [b]) => a-b)) {
    items.push({
      target: "army", icon: "swords", title: `Training ${count} division${count === 1 ? "" : "s"}`,
      time: months(left), detail: "Time until ready for combat",
      progress: Math.max(0, 1 - left / Math.max(1, w.sim.army.trainingMonths)),
    });
  }
  if (l.recruitQueue) {
    const blocked = !!w.recruitBlock(id);
    items.push({
      target: "army", icon: "people", title: "Recruitment", detail: w.queueText(id),
      time: blocked ? "Waiting" : `${l.recruitQueue} queued`, blocked,
    });
  }

  const wait = (l.politics?.nextVote ?? 0) - w.absMonth;
  if (wait > 0) items.push({
    target: "council", icon: "scales", title: "Next council vote", time: months(wait),
    detail: "Time until you can propose another law",
  });

  const market = w.markets[id - 1];
  if (market) {
    const rates = learningRates(l, market, w.warsOf(id).length > 0);
    let soonest = Infinity;
    let discovery: Item | undefined;
    for (const field of fields) {
      const track = l.knowledge?.[field];
      const next = branches[field].steps[track?.years.length ?? 0];
      if (!next || next.year > w.year) continue;
      const progress = track?.progress ?? 0;
      const eta = Math.ceil(12 * (next.cost - progress) / rates[field]);
      if (eta >= soonest) continue;
      soonest = eta;
      discovery = {
        target: "discoveries", icon: "book", title: next.name,
        time: "≈ " + (eta < 24 ? months(eta) : Math.round(eta / 12) + " yr"),
        detail: `Next discovery · ${next.benefit}`, progress: progress / next.cost,
      };
    }
    if (discovery) items.push(discovery);
  }
  if (!items.length) items.push({
    target: "build", icon: "columns", title: "Crews available", time: "Idle", detail: "Choose a building to start work.",
  });
  return items;
}

const symbol = (item: Item) => badge(item.icon, item.blocked ? "#ffac88" : item.building ? "#ebc176" : "#8bd8c8");

/** Fixed buttons keep keyboard focus and scrolling stable during monthly refreshes. */
export class Activity {
  private readonly root = document.createElement("aside");
  private readonly toggle = document.createElement("button");
  private readonly drawer = document.createElement("section");
  private readonly list = document.createElement("div");
  private readonly crews = document.createElement("button");
  private items: Item[] = [];
  private visible = false;
  private nation = 0;

  constructor(private readonly open: (target: ActivityTarget) => void) {
    this.root.id = "activity";
    this.root.hidden = true;
    this.root.setAttribute("aria-label", "National activity");
    this.toggle.className = "act-summary";
    this.toggle.setAttribute("aria-controls", "activity-detail");
    this.drawer.id = "activity-detail";
    this.drawer.innerHTML = '<header><h2>In progress</h2></header>';
    this.drawer.querySelector("header")!.append(this.crews);
    this.crews.title = "Open construction";
    this.crews.onclick = () => this.visit("build");
    this.list.className = "act-list";
    this.drawer.append(this.list);
    this.root.append(this.toggle, this.drawer);
    this.expand(false);
    this.toggle.onclick = () => this.expand(!!this.drawer.hidden);
    this.root.addEventListener("wheel", e => e.stopPropagation());
    this.root.addEventListener("pointerdown", e => e.stopPropagation());
    this.root.addEventListener("keydown", e => {
      if (e.code === "Space") e.stopPropagation();
    });
    window.addEventListener("pointerdown", e => {
      if (!this.drawer.hidden && !this.root.contains(e.target as Node)) this.expand(false);
    }, true);
    window.addEventListener("keydown", e => {
      if (e.key !== "Escape" || this.drawer.hidden || !this.root.getClientRects().length) return;
      e.preventDefault();
      this.expand(false);
      this.toggle.focus();
    }, true);
    document.body.append(this.root);
  }

  setVisible(on: boolean): void {
    this.visible = on;
    this.root.hidden = !on || !this.items.length;
    if (this.root.hidden) this.expand(false);
  }

  update(w: World): void {
    const id = w.mineId;
    if (id !== this.nation) this.expand(false);
    this.nation = id;
    this.items = activityRows(w);
    this.setVisible(this.visible);
    if (!this.items.length) return;
    const available = Math.max(0, w.buildSlots(id) - w.live[id - 1].building.length);
    this.crews.textContent = `${available} free crew${available === 1 ? "" : "s"} ›`;
    this.renderButton(this.toggle, this.items[0], true);
    if (!this.drawer.hidden) this.renderList();
  }

  private expand(on: boolean): void {
    this.drawer.hidden = !on;
    this.toggle.setAttribute("aria-expanded", String(on));
    if (on) {
      this.renderList();
      this.list.scrollTop = 0;
    }
  }

  private visit(target: ActivityTarget): void {
    this.expand(false);
    this.open(target);
  }

  private renderList(): void {
    while (this.list.childElementCount > this.items.length) this.list.lastElementChild!.remove();
    this.items.forEach((item, i) => {
      let row = this.list.children[i] as HTMLButtonElement | undefined;
      if (!row) {
        row = document.createElement("button");
        row.onclick = () => this.visit(this.items[i].target);
        this.list.append(row);
      }
      this.renderButton(row, item, false);
    });
  }

  private renderButton(button: HTMLButtonElement, item: Item, summary: boolean): void {
    const label = [item.title, item.time, item.detail].join(" · ");
    const extra = this.items.length - 1;
    button.title = summary ? "National activity · " + label : label;
    button.setAttribute("aria-label", button.title);
    button.classList.toggle("blocked", !!item.blocked);
    if (!button.children.length) {
      button.innerHTML = '<span class="act-icon"></span><b></b><time></time><span class="act-extra"></span><small></small><i></i>';
    }
    const [art, title, time, more, detail, bar] = button.children;
    const key = [item.building, item.icon, item.blocked].join("/");
    if (art.getAttribute("data-symbol") !== key) {
      art.setAttribute("data-symbol", key);
      art.innerHTML = symbol(item);
    }
    title.textContent = summary && item.target === "discoveries" ? "Studying " + item.title : item.title;
    time.textContent = item.time;
    more.textContent = summary ? (extra ? "+" + extra : "") : "›";
    detail.textContent = item.detail;
    (bar as HTMLElement).style.width = (item.progress ?? 0) * 100 + "%";
  }
}
