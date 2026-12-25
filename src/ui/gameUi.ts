// The screens of the running game (milestone 4): the clock (pause and speeds), the menu on
// the left (Build, Army, Wars & diplomacy, Brushes) and its panels, the right-click diplomacy
// menu, the feed of world events, answers to your pushes, and the dialog when your nation falls.
// The world itself (src/sim/world.ts) decides everything; this file only shows it and passes
// on your pushes. The placement screen (src/ui/placement.ts) is the host.

import "./gamePanels.css";
import "./activity.css";
import "./fieldNotes.css";
import { Activity } from "./activity.ts";
import { buildingArt } from "../render/buildingArt.ts";
import { ProvincePlan } from "../sim/provinces.ts";
import { ProvinceLayer } from "../render/provinceLayer.ts";
import { provincePanel } from "./provincePanel.ts";
import type { PlacementPreview } from "../render/mapRenderer.ts";
import type { BrushId, BuildingSpec } from "../sim/simData.ts";
import { money, siteBenefit, type Decision, type GameEvent, type TickResult, type War, type World } from "../sim/world.ts";
import { describeTerms, peaceTerms } from "../sim/war.ts";
import { badge, icon, scoreColor } from "./icons.ts";
import { escapeHtml } from "./uiBits.ts";
import { loadPref, savePref } from "./prefs.ts";
import { setMonthProgress } from "./nationBar.ts";
import { councilHtml } from "./council.ts";
import { reformIds, vote, type ReformId } from "../sim/reforms.ts";
import { discoveriesHtml } from "./discoveries.ts";
import { mineYield, setPolicy } from "../sim/markets.ts";
import { openSettings } from "./settings.ts";
import { heraldry } from "./heraldry.ts";

export interface GameHost {
  world(): World;
  /** Whether time may run (not while placing a nation or on the wheel). */
  canRun(): boolean;
  afterTick(r: TickResult): void;
  /** After a push changed the world: numbers, armies and panels again. */
  afterPush(): void;
  paintChanged(pixels: number[]): void;
  showNation(id: number): void;
  openArmy(id: number): void;
  focusNation(id: number): void;
  focusAt(at: number): void;
  pixelUnder(sx: number, sy: number): [number, number] | null;
  ownerAt(x: number, y: number): number;
  colorOf(id: number): string;
  setCursor(c: PlacementPreview | null): void;
  setPaintHandler(fn: ((sx: number, sy: number) => boolean) | null): void;
  /** Makes nation `id` the one you guide (after yours fell). */
  adopt(id: number): void;
  save(): void;
  requestRender(): void;
}

type Panel = "build" | "wars" | "brush" | "council" | null;
type Brush = BrushId | "erase";

const BRUSHES: { id: Brush; name: string; color: string; about: string }[] = [
  { id: "warGoal", name: "War goal", color: "#dc2828", about: "Mark enemy land to steer the next advance. A goal can also make war with its owner more likely." },
  { id: "defend", name: "Defend", color: "#3c82f0", about: "Paint your own land to guard. Your armies at home stand there and forts are built there first." },
  { id: "develop", name: "Develop", color: "#46be5a", about: "Paint your own land to grow. New buildings go there first, and your nation builds farms, markets, workshops and schools more." },
  { id: "erase", name: "Erase", color: "#9a8f78", about: "Removes paint and gives back half of what it cost." },
];

export class GameUi {
  /** 0 = paused, else an index into the speeds + 1. */
  speed = 0;
  private lastSpeed = 1;
  private acc = 0;
  private lastFrame = performance.now();
  private panel: Panel = null;
  private councilLaw: ReformId | null = null;
  private brush: Brush | null = null;
  private lastStroke?: { x: number; y: number; size: number; count: number; delta: number };
  private brushSize = 1;
  private province: ProvincePlan | null = null;
  private redrawing = false;
  private radius = 1;
  readonly provinceLayer = new ProvinceLayer(() => this.province);
  private discoveriesOpen = false;
  private eventFilter: "mine" | "near" | "all" = "near";
  private activity = new Activity(target => {
    if (this.province) return this.toast("Apply or cancel your province edits first.");
    if (typeof target === "object") return this.host.focusAt(target.at);
    if (target === "army") {
      this.setPanel(null);
      return this.host.openArmy(this.host.world().mineId);
    }
    this.setPanel(target === "council" ? "council" : "build");
    if (target === "discoveries") {
      this.discoveriesOpen = true;
      this.renderPanel();
    }
  });
  toolHint = "";
  private pickingNation = false;
  /** Big news about your nation waiting to be shown (one letter at a time; the game pauses). */
  private letters: GameEvent[] = [];
  /** The speed to go back to when the letters are read. */
  private resumeSpeed = 0;

  private menu = document.createElement("aside");
  private box = document.createElement("section");
  private feed = document.createElement("div");
  private ctxMenu = document.createElement("div");
  private toastEl = document.createElement("div");
  private dialog = document.createElement("div");
  private toastTimer = 0;

  constructor(private host: GameHost) {
    this.menu.id = "side-menu";
    this.box.id = "game-panel";
    this.box.hidden = true;
    this.feed.id = "event-feed";
    this.ctxMenu.id = "ctx-menu";
    this.ctxMenu.hidden = true;
    this.toastEl.id = "game-toast";
    this.toastEl.setAttribute("role", "status");
    this.toastEl.hidden = true;
    this.dialog.id = "game-dialog";
    this.dialog.hidden = true;
    document.body.append(this.menu, this.box, this.feed, this.ctxMenu, this.toastEl, this.dialog);
    for (const el of [this.menu, this.box, this.feed, this.ctxMenu, this.dialog]) {
      el.addEventListener("pointerdown", (e) => e.stopPropagation());
      el.addEventListener("wheel", (e) => e.stopPropagation());
    }
    this.menu.innerHTML = `
      <button type="button" data-open="council" title="Set taxes and work priorities, inspect trade">${badge("scales", "#83d3b2")}<span>Council</span></button>
      <button type="button" data-open="build" title="Buildings and discoveries">${badge("columns", "#e6c25a")}<span>Build</span></button>
      <button type="button" data-open="army" title="Your armies">${badge("swords", "#e0604f")}<span>Army</span></button>
      <button type="button" data-open="wars" title="Wars, allies and neighbours">${badge("flag", "#b494ec")}<span>Wars</span></button>
      <button type="button" data-open="brush" title="Paint the map with influence">${badge("trend", "#62b0e6")}<span>Brushes</span></button>
      <button type="button" data-open="help" title="How to play">${badge("book", "#d4b062")}<span>How to</span></button>`;
    this.menu.hidden = true;
    this.menu.addEventListener("click", (e) => {
      const which = (e.target as HTMLElement).closest<HTMLElement>("[data-open]")?.dataset.open;
      if (which === "help") return this.showHowTo();
      if (which === "army") {
        this.setPanel(null);
        this.host.openArmy(this.host.world().mineId);
      } else if (which) this.setPanel(this.panel === which ? null : (which as Panel));
    });
    this.box.addEventListener("click", (e) => this.onPanelClick(e));
    this.feed.addEventListener("click", (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>("[data-nation], [data-filter]");
      if (el?.dataset.filter) {
        this.eventFilter = el.dataset.filter as "mine" | "near" | "all";
        this.feed.scrollTop = 0;
        this.renderFeed();
      } else if (el?.dataset.at !== undefined) this.host.focusAt(Number(el.dataset.at));
      else if (el?.dataset.nation) this.host.focusNation(Number(el.dataset.nation));
    });
    this.ctxMenu.addEventListener("click", (e) => this.onMenuClick(e));
    this.dialog.addEventListener("click", (e) => this.onDialogClick(e));
    window.addEventListener("pointerdown", () => (this.ctxMenu.hidden = true));
    window.addEventListener("keydown", (e) => this.onKey(e));
    window.addEventListener("beforeunload", () => this.host.save());
    requestAnimationFrame(this.frame);
  }

  /** Shows or hides the game's screens (hidden while the wheel is up). */
  setVisible(on: boolean): void {
    if (on && this.menu.hidden && !loadPref<boolean>("howToSeen", false)) {
      savePref("howToSeen", true);
      window.setTimeout(() => this.showHowTo(), 400);
    }
    this.menu.hidden = !on;
    this.activity.setVisible(on && !this.province && !this.brush);
    if (on) this.activity.update(this.host.world());
    this.feed.hidden = !on;
    if (!on) {
      if (this.province) this.setPanel(null);
      this.box.hidden = true;
      this.ctxMenu.hidden = true;
    } else if (this.panel) this.box.hidden = false;
  }

  // ---------------------------------------------------------------- the clock

  get speeds(): number[] {
    return this.host.world().sim.clock.speeds;
  }

  setSpeed(i: number): void {
    if (this.province && i) return this.toast("Apply or cancel your province edits before starting the clock.");
    this.speed = Math.max(0, Math.min(this.speeds.length, i));
    if (this.speed) this.lastSpeed = this.speed;
    this.acc = 0;
    this.host.afterPush();
  }

  togglePause(): void {
    this.setSpeed(this.speed ? 0 : this.lastSpeed);
  }

  private frame = (now: number): void => {
    const dt = Math.min(250, now - this.lastFrame);
    this.lastFrame = now;
    if (this.speed && this.dialog.hidden && this.host.canRun() && !document.querySelector("dialog[open]")) {
      const w = this.host.world();
      this.acc += dt * this.speeds[this.speed - 1];
      // At most one month per frame, so even the fastest speed stays smooth.
      if (this.acc >= w.sim.clock.msPerMonth) {
        this.acc -= w.sim.clock.msPerMonth;
        if (this.acc > w.sim.clock.msPerMonth) this.acc = 0;
        const result = w.tick();
        this.host.afterTick(result);
        this.onTick(result);
      }
      setMonthProgress(this.acc / w.sim.clock.msPerMonth);
    }
    requestAnimationFrame(this.frame);
  };

  private onKey(e: KeyboardEvent): void {
    if (!this.dialog.hidden || document.querySelector("dialog[open]") || e.defaultPrevented) return;
    if (this.province && e.target instanceof HTMLInputElement && this.box.contains(e.target)) {
      if (e.isComposing) return;
      if (e.key === "Enter") this.editProvince("rename");
      else if (e.key === "Escape") this.editProvince("cancel");
      return;
    }
    if ((e.target as HTMLElement | null)?.closest?.("input, textarea, select") || this.menu.hidden) return;
    if (e.code === "Space") {
      e.preventDefault();
      this.togglePause();
    } else if (/^Digit[1-9]$/.test(e.code)) {
      const n = Number(e.code.slice(5));
      if (n <= this.speeds.length) this.setSpeed(n);
    } else if (e.code === "Escape") {
      if (this.province) return this.editProvince("cancel");
      if (this.brush) return this.pickBrush(null);
      if (!this.ctxMenu.hidden) { this.ctxMenu.hidden = true; return; }
      if (this.panel) return this.setPanel(null);
      if (document.querySelector("#army-panel:not([hidden])")) return this.host.openArmy(0);
      if (document.querySelector("#nation-panel.open")) return;
      if (document.querySelector("#nation-list.open")) {
        document.querySelector<HTMLButtonElement>(".nl-toggle")?.click();
        return;
      }
      e.preventDefault();
      openSettings();
    }
  }

  private onTick(r: TickResult): void {
    if (r.events.length) this.renderFeed();
    this.updateBadges();
    // Big news about your nation comes as a letter, and the game waits for you.
    const w = this.host.world();
    const mine = w.mineId;
    // Show this only when the calendar crosses the boundary. Loading January
    // of the end year or continuing in sandbox mode does not trigger it again.
    if (r.newYear && w.year === w.sim.clock.endYear) {
      this.setSpeed(0);
      this.host.save();
      this.showCampaignSummary(r.playerFell);
      return;
    }
    const big = r.events.filter(
      (e) => e.nations.includes(mine) && (e.kind === "war" || e.kind === "peace" || e.kind === "threat" || e.kind === "coalition" || e.kind === "revolt" || (e.kind === "diplomacy" && e.text.includes("no longer"))),
    );
    if (big.length && !r.playerFell) {
      if (!this.letters.length && this.dialog.hidden) this.resumeSpeed = this.speed;
      this.letters.push(...big);
      this.setSpeed(0);
      if (this.dialog.hidden) this.showLetter();
    }
    if (this.panel && r.newYear) this.renderPanel();
    else if (this.panel === "wars" || this.panel === "build" || this.panel === "council") this.renderPanel();
    if (r.newYear && (w.year - w.sim.clock.startYear) % w.sim.save.everyYears === 0) this.host.save();
    if (r.playerFell) {
      this.setSpeed(0);
      this.showFallen();
    }
  }

  // ---------------------------------------------------------------- panels

  setPanel(p: Panel): void {
    if (this.province && p !== "brush") this.endProvinceEdit();
    this.panel = p;
    this.box.scrollTop = 0;
    this.councilLaw = null;
    this.discoveriesOpen = false;
    if (p) this.host.openArmy(0);
    if (p !== "brush") this.pickBrush(null);
    for (const b of this.menu.querySelectorAll<HTMLElement>("[data-open]")) b.classList.toggle("on", b.dataset.open === p);
    this.renderPanel();
  }

  /** Redraws whatever panel is open (after the world changed), and the war count on the Wars button. */
  refresh(): void {
    if (this.panel) this.renderPanel();
    this.updateBadges();
  }

  /** A red count of your wars on the Wars button. */
  private updateBadges(): void {
    const w = this.host.world();
    const n = w.mineId ? w.warsOf(w.mineId).length : 0;
    const btn = this.menu.querySelector<HTMLElement>('[data-open="wars"]');
    if (!btn) return;
    let badgeEl = btn.querySelector<HTMLElement>(".gp-count");
    if (!n) {
      btn.title = "Wars, allies and neighbours";
      return badgeEl?.remove();
    }
    if (!badgeEl) {
      badgeEl = document.createElement("b");
      badgeEl.className = "gp-count";
      btn.append(badgeEl);
    }
    badgeEl.textContent = String(n);
    btn.title = `Wars, allies and neighbours: you're in ${n} ${n === 1 ? "war" : "wars"}`;
  }

  private renderPanel(): void {
    const w = this.host.world();
    if (!this.panel || !w.mineId || !w.alive(w.mineId)) {
      this.box.hidden = true;
      return;
    }
    this.box.hidden = false;
    const header = (title: string, kicker: string): string =>
      `<header><div><span class="gp-kicker">${escapeHtml(kicker)}</span><h2>${escapeHtml(title)}</h2></div><button type="button" class="gp-close" data-act="close" title="Close (Esc)">×</button></header>`;
    const influence = `<div class="gp-influence" title="Influence: what you spend to push your nation. You earn more each month when it's stable and likes its ruler.">${icon("star")} <b>${Math.floor(w.influence)}</b> influence</div>`;
    if (this.panel === "build") {
      this.box.innerHTML = header(this.discoveriesOpen ? "Discoveries" : "Construction", "National works") +
        discoveriesHtml(w, this.discoveriesOpen) + (this.discoveriesOpen ? "" : influence + this.buildHtml(w));
    } else if (this.panel === "council") this.box.innerHTML = header("Council & trade", "National policy") + councilHtml(w, this.councilLaw);
    else if (this.panel === "wars") this.box.innerHTML = header("Wars & diplomacy", "Your nation abroad") + influence + this.warsHtml(w);
    else if (this.province) this.box.innerHTML = header("Provinces", "Administration") + provincePanel(w, this.province, this.redrawing, this.radius);
    else this.box.innerHTML = header("Brushes", "Paint the map") + influence + this.brushHtml(w);
  }

  private buildHtml(w: World): string {
    const id = w.mineId;
    const l = w.live[id - 1];
    const s = w.sheets[id - 1];
    const cost = w.sim.influence.costs.build;
    const rows = w.sim.buildings
      .map((b: BuildingSpec) => {
        const count = l.buildings[b.id] ?? 0;
        const going = l.building.filter((x) => x.id === b.id);
        const queued = (l.buildQueue ?? []).filter((x) => x === b.id).length;
        const block = w.buildBlock(id, b, queued);
        const unavailable = block === "coast";
        const why = w.whyCantBuild(id, b, queued);
        const committed = count + going.length + queued;
        const gain = siteBenefit(committed + 1) - siteBenefit(committed);
        const signed = (amount: number): string => {
          const value = amount * gain;
          return (value < 0 ? "−" : "+") + Number(Math.abs(value).toPrecision(2));
        };
        const effects = Object.entries(b.effects).map(([f, mod]) => {
          const label = w.opts.stats.factors[f as keyof typeof w.opts.stats.factors].name.toLowerCase();
          const value = mod.kind === "mult" ? `×${Number((1 + (mod.amount - 1) * gain).toPrecision(3))}`
            : mod.kind === "pct" ? signed(mod.amount * 100) + "%" : signed(mod.amount);
          return `${value} ${label}`;
        });
        if (b.output) effects.unshift(`${signed(b.output * 100)}% base GDP`);
        if (b.id === "mine") {
          const extra = (mineYield(committed + 1) / mineYield(committed) - 1) * 100;
          effects.unshift(`+${Number(extra.toPrecision(2))}% iron per miner`);
        }
        const status = queued ? `${queued} queued` : "";
        const queue = block || l.buildQueue?.length;
        const hint = why || (queue ? "Earlier orders go first." : b.about);
        return `<div class="gp-building${unavailable ? " blocked" : ""}">
          <div class="site-art" aria-hidden="true">${buildingArt(b.id)}</div>
          <div class="gp-b-text"><div class="gp-b-name">${escapeHtml(b.name)} <span class="gp-site-count">×${count}</span></div>
            <div class="gp-b-eff">Next · ${escapeHtml(effects.join(", "))}</div>
            <div class="gp-b-cost">${money(w.buildCost(id, b, queued))} · ${w.buildMonths(id, b)} months</div>
            ${status ? `<div class="gp-going">${status}</div>` : ""}</div>
          <button type="button" class="gp-btn" data-build="${b.id}" title="${escapeHtml(hint)}" ${unavailable ? "disabled" : ""}>${unavailable ? "No coast" : `${queue ? "Queue" : "Build"} <small>✦${cost}</small>`}</button>
          ${going.map(project => {
            const pct = project.monthsTotal && Math.max(0, Math.round(100 * (1 - project.monthsLeft / project.monthsTotal)));
            const source = project.commissionedBy === undefined ? "In progress" : project.commissionedBy === id ? "Your order" : project.commissionedBy === 0 ? "Local project" : "Inherited project";
            return `<button type="button" class="site-project" data-site="${project.at}" title="Locate ${escapeHtml(b.name)} on the map">
              <span>${source} · ${project.monthsLeft} mo left</span><b>Locate ↗</b>
              ${pct === undefined ? "" : `<i><i style="width:${pct}%"></i></i>`}</button>`;
          }).join("")}
        </div>`;
      })
      .join("");
    const waiting = l.buildQueue ?? [];
    const queue = waiting.length
      ? `<div class="gp-queue"><span>Queue: ${waiting.map((x, i) => `${i + 1}. ${escapeHtml(w.buildingSpec(x)?.name ?? x)}`).join(", ")}. Projects start when funding and crews are available.</span><button type="button" class="gp-btn" data-clearbuild="1" title="Cancel the waiting buildings (the influence comes back)">Clear</button></div>`
      : "";
    return `<div class="gp-works">
      <span>Sites <b>${l.sites.length}</b></span><span>Crews busy <b>${l.building.length}/${w.buildSlots(id)}</b></span>
      <span>Treasury <b>${escapeHtml(s.stats.treasury.text)}</b></span>
    </div>
    <p class="gp-hint">Crews choose the site. Mark land with Develop to guide them, or Defend for forts. Each site after the fifth adds a smaller bonus.</p>${queue}${rows}`;
  }

  private warsHtml(w: World): string {
    const id = w.mineId;
    const costs = w.sim.influence.costs;
    const name = (n: number): string => `<button type="button" class="gp-link" data-nation="${n}"><svg class="realm-flag" viewBox="0 0 22 13" aria-hidden="true">${heraldry(w.nations[n - 1].nation, this.host.colorOf(n))}</svg>${escapeHtml(w.name(n))}</button>`;
    const wars = w.warsOf(id).map((war: War) => {
      const attacking = war.attackers.includes(id);
      const ours = attacking ? war.score : -war.score;
      const pct = (ours + 100) / 2;
      return `<div class="gp-war">
        <div class="gp-war-name">${escapeHtml(war.name)} <span class="gp-sub">· ${war.months} months</span></div>
        <div class="gp-sides"><div>${(attacking ? war.attackers : war.defenders).map(name).join("")}</div><span>vs</span><div>${(attacking ? war.defenders : war.attackers).map(name).join("")}</div></div>
        <div class="gp-score" title="War score: ${Math.round(ours)} for you (−100 lost … 100 won)"><span style="width:${pct}%;background:${scoreColor(pct)}"></span></div>
        <div class="gp-sub">War score ${ours > 0 ? "+" : ""}${Math.round(ours)}. Peace now: ${escapeHtml(describeTerms(w, peaceTerms(w, war)))}.${ours > 0 ? " Keep fighting to win more; it's up to you when to stop." : ""}</div>
        <button type="button" class="gp-btn" data-peace="${war.id}">Make peace <small>✦${costs.offerPeace}</small></button>
      </div>`;
    });
    const allies = w.allies(id);
    const neighbours = [...(w.neighbours[id - 1] ?? [])].filter((n) => w.alive(n)).sort((a, b) => w.relation(id, b) - w.relation(id, a));
    const rel = (n: number): string => {
      const r = Math.round(w.relation(id, n));
      return `<span class="gp-rel" style="color:${scoreColor((r + 100) / 2)}" title="Relations: −100 hate … 100 love">${r > 0 ? "+" : ""}${r}</span>`;
    };
    const rows = neighbours
      .map(
        (n) => `<div class="gp-nb">${name(n)}${rel(n)}${w.allied(id, n) ? '<span class="gp-tag">ally</span>' : ""}${w.atWar(id, n) ? '<span class="gp-tag war">war</span>' : ""}
        <span class="gp-acts">
          <button type="button" data-rel="${n}" data-dir="1" title="Improve relations (✦${costs.improveRelations})">＋</button>
          <button type="button" data-rel="${n}" data-dir="-1" title="Worsen relations (✦${costs.worsenRelations})">−</button>
          <button type="button" data-ally="${n}" title="Propose an alliance (✦${costs.alliance})">Ally</button>
          <button type="button" data-war="${n}" title="Push for war (✦${costs.declareWar})">War</button>
        </span></div>`,
      )
      .join("");
    const treaties = w.events
      .filter((e) => e.kind === "peace" && e.nations.includes(id))
      .slice(-4)
      .reverse()
      .map((e) => `<p class="gp-treaty"><small>${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][e.month]} ${e.year}</small> ${escapeHtml(e.text.replace(/^Peace: /, ""))}</p>`)
      .join("");
    // Threats: wars being planned against you, coalitions against you, and your infamy.
    const ai = w.sim.ai;
    const threats = w.live
      .map((l, i) => ({ l, by: i + 1 }))
      .filter(({ l }) => l.alive && l.plan?.target === id)
      .map(({ l, by }) => `<p class="gp-threat">${name(by)} is massing troops on your border: war in about ${Math.max(0, (l.plan!.ready - w.absMonth))} months, unless it thinks better of it.</p>`);
    for (const c of w.coalitions.filter((x) => x.target === id && x.members.length))
      threats.push(`<p class="gp-threat">A coalition against you: ${c.members.map(name).join(" ")}${c.members.length < 2 ? " (one more and it's a real threat)" : ""}.</p>`);
    const infamy = Math.round(w.live[id - 1]?.infamy ?? 0);
    const infamyText = `<p class="gp-hint" title="Starting wars and taking land make your neighbours fear you; it fades over the years.">Your infamy: <b style="color:${scoreColor(100 - (infamy / ai.coalitionAt) * 50)}">${infamy}</b> (neighbours who dislike you band together from ${ai.coalitionAt}).</p>`;
    return `
      <h3>Your wars</h3>${wars.join("") || '<p class="gp-hint">At peace.</p>'}
      <h3>Threats</h3>${threats.join("") || '<p class="gp-hint">Nobody is getting ready to attack you.</p>'}${infamyText}
      ${treaties ? `<h3>Recent treaties</h3>${treaties}` : ""}
      <h3>Allies</h3><p class="gp-hint">${allies.length ? allies.map(name).join(" ") : "None yet. Allies join each other's defensive wars."}</p>
      <h3>Neighbours</h3>${rows || '<p class="gp-hint">No neighbours.</p>'}
      <p class="gp-hint">Right-click any nation on the map for the same choices.</p>`;
  }

  private brushHtml(w: World): string {
    const costs = w.sim.brushes.cost;
    const costText = (id: Brush): string => (id === "erase" ? "refunds half" : `✦${costs[id as BrushId]} a pixel`);
    const buttons = BRUSHES.map(
      (b) => `<button type="button" class="gp-brush${this.brush === b.id ? " on" : ""}" data-brush="${b.id}" title="${escapeHtml(b.about)}">
        <i style="background:${b.color}"></i><span><b>${escapeHtml(b.name)}</b><small>${costText(b.id)}</small></span></button>`,
    ).join("");
    const sizes = w.sim.brushes.sizes
      .map((r, k) => `<button type="button" class="gp-size${k === this.brushSize ? " on" : ""}" data-size="${k}">${["S", "M", "L", "XL"][k] ?? r}</button>`)
      .join("");
    const active = BRUSHES.find((b) => b.id === this.brush);
    return `<button type="button" class="gp-btn primary" data-province="open">Edit provinces</button><div class="gp-brushes">${buttons}</div>
      <div class="gp-sizes"><span>Size</span>${sizes}</div>
      <p class="gp-hint">${active ? `${escapeHtml(active.about)} Drag on the map with the left mouse button; the right button still moves the map. Esc puts the brush down.` : "Pick a brush, then paint on the map."}</p>
      <p class="gp-hint">Painted: ${w.paintedOn(w.mineId, 2)} defend and ${w.paintedOn(w.mineId, 3)} develop pixels on your land.</p>`;
  }

  private onPanelClick(e: MouseEvent): void {
    const el = (e.target as HTMLElement).closest<HTMLElement>("button");
    if (!el) return;
    const w = this.host.world();
    const d = el.dataset;
    let decision: Decision | null = null;
    if (d.site !== undefined) return this.host.focusAt(Number(d.site));
    if (d.province) return this.editProvince(d.province);
    if (d.act === "close") return this.setPanel(null);
    if (d.works) {
      this.discoveriesOpen = d.works === "discoveries";
      this.box.scrollTop = 0;
      return this.renderPanel();
    }
    if (d.council || d.law) {
      this.councilLaw = d.council === "economy" ? null : reformIds.find((k) => k === d.law) ?? this.councilLaw ?? "schools";
      this.box.scrollTop = 0;
      return this.renderPanel();
    }
    if (d.vote && d.vote === this.councilLaw) decision = vote(w, this.councilLaw);
    if (d.policy && d.choice) {
      if (el.getAttribute("aria-pressed") === "true") return;
      setPolicy(w, d.policy, d.choice);
      this.toast(`${d.policy === "tax" ? "Taxes" : "Work priority"} · ${el.textContent?.trim()}. ${el.title}`, true);
      this.host.afterPush();
      return;
    }
    if (d.build) decision = w.pushBuild(d.build);
    else if (d.clearbuild) decision = w.clearBuildQueue();
    else if (d.peace) decision = w.pushPeace(Number(d.peace));
    else if (d.rel) decision = w.pushRelations(Number(d.rel), Number(d.dir) as 1 | -1);
    else if (d.ally) decision = w.pushAlliance(Number(d.ally));
    else if (d.war) decision = w.pushWar(Number(d.war));
    else if (d.nation) return this.host.focusNation(Number(d.nation));
    else if (d.brush) return this.pickBrush(this.brush === d.brush ? null : (d.brush as Brush));
    else if (d.size) {
      this.brushSize = Number(d.size);
      return this.renderPanel();
    }
    if (decision) {
      this.toast(decision.reason, decision.ok);
      this.host.afterPush();
      this.renderFeed();
      this.renderPanel();
    }
  }

  // ---------------------------------------------------------------- brushes

  private endProvinceEdit(): void {
    this.province = null;
    this.redrawing = false;
    this.host.setPaintHandler(null);
    this.host.setCursor(null);
    this.toolHint = "";
    this.activity.setVisible(!this.menu.hidden);
    this.host.requestRender();
  }

  private editProvince(action: string): void {
    const w = this.host.world();
    const live = w.live[w.mineId - 1];
    if (action === "open") {
      const holding = w.opts.territory.holding(w.mineId);
      if (!live?.alive || !holding?.pixels.length || !this.host.canRun()) return;
      this.pickBrush(null);
      this.setSpeed(0);
      this.host.focusNation(w.mineId);
      this.province = new ProvincePlan(w.opts.map, holding, live.provinces);
      this.activity.setVisible(false);
      this.host.setPaintHandler((sx, sy) => {
        const plan = this.province;
        const p = this.host.pixelUnder(sx, sy);
        if (!p || !plan) return true;
        const i = plan.membership.get(p[1] * plan.map.width + p[0]);
        if (i === undefined) return true;
        if (this.redrawing) {
          if (!plan.paint(...p, this.radius)) return true;
          this.provinceLayer.invalidate();
        } else {
          if (i === plan.selected) return true;
          plan.selected = i;
        }
        this.host.requestRender();
        this.renderPanel();
        return true;
      });
    } else if (this.province) {
      const plan = this.province;
      if (action === "apply" || action === "cancel") {
        if (action === "apply") {
          live.provinces = plan.parts;
          this.host.save();
          this.toast(`Boundaries applied · ${plan.parts.length} provinces`, true);
        }
        this.endProvinceEdit();
      } else if (action === "rename") {
        if (!plan.rename(this.box.querySelector("input")!.value)) return this.toast("Enter a unique name for this province.");
      } else if (action === "split") plan.split();
      else if (action === "merge") plan.merge(Number(this.box.querySelector("select")!.value));
      else if (action === "paint") this.redrawing = !this.redrawing;
      else if (action.startsWith("radius-")) this.radius = Number(action.slice(7));
      else if (action.startsWith("pick-")) plan.selected = Number(action.slice(5));
      if (plan.parts.length < 2) this.redrawing = false;
      this.host.setCursor(null);
    }
    this.provinceLayer.invalidate();
    this.host.requestRender();
    this.renderPanel();
  }

  private pickBrush(b: Brush | null): void {
    this.brush = b;
    this.lastStroke = undefined;
    this.toolHint = "";
    this.activity.setVisible(!this.menu.hidden && !b && !this.province);
    if (!b) {
      this.host.setPaintHandler(null);
      this.host.setCursor(null);
      this.host.requestRender();
    } else {
      this.host.setPaintHandler((sx, sy) => this.paintAt(sx, sy));
    }
    if (this.panel === "brush") this.renderPanel();
  }

  /** The brush outline follows the mouse while a brush is picked. */
  hover(p: [number, number] | null): void {
    this.toolHint = "";
    if (this.province && p) {
      const inside = this.host.ownerAt(...p) === this.host.world().mineId;
      this.toolHint = !inside ? "Outside your country" : this.redrawing ? "Redraw province · Drag to paint" : "Select province";
      this.host.setCursor(this.redrawing ? { radius: this.radius + 0.5, color: "#fff3ac", valid: inside } : null);
      return;
    }
    if (!this.brush || !p) return this.host.setCursor(null);
    const meta = BRUSHES.find((b) => b.id === this.brush)!;
    const r = this.host.world().sim.brushes.sizes[this.brushSize] ?? 1;
    const w = this.host.world();
    const last = this.lastStroke;
    if (last && p[0] === last.x && p[1] === last.y && r === last.size) {
      this.toolHint = `${meta.name} · ${last.count} ${this.brush === "erase" ? "cleared" : "marked"} · ${last.delta > 0 ? "+" : ""}${last.delta} ✦`;
      this.host.setCursor({ radius: r + 0.5, color: meta.color, valid: true });
      return;
    }
    this.lastStroke = undefined;
    const quote = w.planPaint(this.brush === "erase" ? null : this.brush, ...p, r);
    const cost = Number((quote.remaining - w.influence).toFixed(2));
    const valid = quote.changed.length > 0;
    const reason = this.brush === "erase" ? "Nothing to erase" :
      w.influence < w.sim.brushes.cost[this.brush] ? "Need more influence" :
      this.brush === "warGoal" ? "Choose unmarked foreign land" : "Choose unmarked home land";
    this.toolHint = `${meta.name} · ${valid ? (cost > 0 ? "+" : "") + cost + " ✦" : reason} · Esc to stop`;
    this.host.setCursor({ radius: r + 0.5, color: meta.color, valid });
  }

  private paintAt(sx: number, sy: number): boolean {
    const p = this.host.pixelUnder(sx, sy);
    if (!p || !this.brush) return true;
    const w = this.host.world();
    const size = w.sim.brushes.sizes[this.brushSize] ?? 1;
    const before = w.influence;
    const changed = w.paintAt(this.brush === "erase" ? null : this.brush, p[0], p[1], size);
    if (changed.length) {
      this.lastStroke = { x: p[0], y: p[1], size, count: changed.length, delta: Number((w.influence - before).toFixed(2)) };
      this.host.paintChanged(changed);
      if (this.panel === "brush") this.renderPanel();
    } else if (this.brush !== "erase" && w.influence < (w.sim.brushes.cost[this.brush as BrushId] ?? 0)) this.toast("Out of influence: wait for more, or erase some paint.");
    return true;
  }

  // ---------------------------------------------------------------- right-click diplomacy

  /** Right-click on the map: the diplomacy menu for the nation there. */
  rightClick(sx: number, sy: number): void {
    if (this.province) return;
    const w = this.host.world();
    const p = this.host.pixelUnder(sx, sy);
    const id = p ? this.host.ownerAt(...p) : 0;
    if (!id || !w.mineId || !w.alive(w.mineId)) return;
    if (this.brush) return this.pickBrush(null);
    const mine = id === w.mineId;
    const costs = w.sim.influence.costs;
    const war = w.atWar(w.mineId, id);
    const r = Math.round(w.relation(w.mineId, id));
    this.ctxMenu.innerHTML = mine
      ? `<div class="cm-title">${escapeHtml(w.name(id))}</div><button type="button" data-cm="open" data-id="${id}">Open your nation</button><button type="button" data-cm="army" data-id="${id}">Army</button><button type="button" data-cm="build" data-id="${id}">Build</button>`
      : `<div class="cm-title"><i style="background:${escapeHtml(this.host.colorOf(id))}"></i>${escapeHtml(w.name(id))}<span style="color:${scoreColor((r + 100) / 2)}">${r > 0 ? "+" : ""}${r}</span></div>
        <button type="button" data-cm="open" data-id="${id}">Open its stats</button>
        <button type="button" data-cm="rel" data-dir="1" data-id="${id}">Improve relations <small>✦${costs.improveRelations}</small></button>
        <button type="button" data-cm="rel" data-dir="-1" data-id="${id}">Worsen relations <small>✦${costs.worsenRelations}</small></button>
        ${w.allied(w.mineId, id) ? "" : `<button type="button" data-cm="ally" data-id="${id}">Propose alliance <small>✦${costs.alliance}</small></button>`}
        ${war ? `<button type="button" data-cm="peace" data-war="${war.id}">Offer peace <small>✦${costs.offerPeace}</small></button>` : `<button type="button" data-cm="war" data-id="${id}" class="danger">Declare war <small>✦${costs.declareWar}</small></button>`}`;
    this.ctxMenu.hidden = false;
    const x = Math.min(window.innerWidth - this.ctxMenu.offsetWidth - 8, sx + 4);
    const y = Math.min(window.innerHeight - this.ctxMenu.offsetHeight - 8, sy + 4);
    this.ctxMenu.style.left = `${x}px`;
    this.ctxMenu.style.top = `${y}px`;
  }

  private onMenuClick(e: MouseEvent): void {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-cm]");
    if (!el) return;
    const w = this.host.world();
    const id = Number(el.dataset.id);
    this.ctxMenu.hidden = true;
    let decision: Decision | null = null;
    switch (el.dataset.cm) {
      case "open":
        return this.host.showNation(id);
      case "army":
        return this.host.openArmy(id);
      case "build":
        return this.setPanel("build");
      case "rel":
        decision = w.pushRelations(id, Number(el.dataset.dir) as 1 | -1);
        break;
      case "ally":
        decision = w.pushAlliance(id);
        break;
      case "war":
        decision = w.pushWar(id);
        break;
      case "peace":
        decision = w.pushPeace(Number(el.dataset.war));
        break;
    }
    if (decision) {
      this.toast(decision.reason, decision.ok);
      this.host.afterPush();
      this.renderFeed();
      this.refresh();
    }
  }

  toast(text: string, ok = false): void {
    this.toastEl.textContent = text;
    this.toastEl.className = ok ? "ok" : "";
    this.toastEl.hidden = false;
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => (this.toastEl.hidden = true), 5000);
  }

  // ---------------------------------------------------------------- the feed of events

  renderFeed(): void {
    const w = this.host.world();
    const mine = w.mineId;
    const near = new Set<number>([mine, ...(w.neighbours[mine - 1] ?? [])]);
    const list = w.events
      .filter((e: GameEvent) => this.eventFilter === "all" || (this.eventFilter === "mine" ? e.nations.includes(mine) : e.nations.some((n) => near.has(n))))
      .slice(-18)
      .reverse();
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const kindIcon: Record<string, [string, string]> = {
      war: ["swords", "#e0604f"],
      peace: ["heart", "#93d17c"],
      build: ["columns", "#e6c25a"],
      army: ["swords", "#e8a25a"],
      diplomacy: ["link", "#6fd0a4"],
      fall: ["flame", "#f06a3c"],
      info: ["star", "#d4b062"],
      threat: ["flag", "#e8a25a"],
      coalition: ["link", "#e0604f"],
      revolt: ["flame", "#e8a25a"],
    };
    this.feed.innerHTML = `<div class="ef-head"><span>Chronicle</span>
        <button type="button" data-filter="mine" class="${this.eventFilter === "mine" ? "on" : ""}">Yours</button>
        <button type="button" data-filter="near" class="${this.eventFilter === "near" ? "on" : ""}">Nearby</button>
        <button type="button" data-filter="all" class="${this.eventFilter === "all" ? "on" : ""}">World</button></div>
      ${list.map((e) => `<button type="button" class="ef-row${e.nations.includes(mine) ? " mine" : ""}" data-nation="${e.nations[0] ?? 0}" ${e.at !== undefined ? `data-at="${e.at}" title="Show event location"` : 'title="Find country"'}>${badge(...(kindIcon[e.kind] ?? kindIcon.info))}<span><small>${months[e.month]} ${e.year}</small> ${escapeHtml(e.text)}${e.at !== undefined ? " ↗" : ""}</span></button>`).join("") || '<p class="ef-empty">No events here yet. Press Space to run the clock.</p>'}`;
  }

  // ---------------------------------------------------------------- when your nation falls

  private showCampaignSummary(fell: boolean): void {
    const w = this.host.world();
    const mine = w.mineId;
    const here = w.sheets[mine - 1]?.stats;
    const surviving = w.live.filter((l) => l.alive).length;
    const live = w.live[mine - 1];
    const learned = Object.values(live?.knowledge ?? {}).reduce((n, field) => n + field.years.length, 0);
    const report = here && w.alive(mine)
      ? `<p><b>${escapeHtml(w.name(mine))}</b> · ${escapeHtml(here.land.text)}</p>
         <p>${escapeHtml(here.population.text)} people · ${escapeHtml(here.gdp.text)} GDP</p>
         <p>${live.towns?.length ?? 0} towns · ${live.sites.length} buildings · ${learned} discoveries · ${live.politics?.laws.length ?? 0} reforms</p>`
      : "<p>Your nation has fallen.</p>";
    this.dialog.innerHTML = `<div class="gd-box">
      <span class="gd-date">${w.sim.clock.startYear} – ${w.sim.clock.endYear}</span>
      <h2>Campaign complete</h2>
      ${report}
      <p>${surviving} nations remain · ${w.wars.length} active wars</p>
      <p class="gd-small">You can keep playing beyond ${w.year}. Annual autosaves continue.</p>
      <div class="gd-actions">${fell ? '<button type="button" class="gp-btn primary" data-dlg="fallen">Next</button>' :
        '<button type="button" class="gp-btn" data-dlg="close">Stay paused</button><button type="button" class="gp-btn primary" data-dlg="continue">Keep playing</button>'}</div>
    </div>`;
    this.dialog.hidden = false;
  }

  private showFallen(): void {
    const w = this.host.world();
    this.dialog.innerHTML = `<div class="gd-box"><h2>Your nation has fallen</h2>
      <p>In ${w.dateText()} the last of your land was taken. The world goes on without you.</p>
      <div class="gd-actions"><button type="button" class="gp-btn primary" data-dlg="pick">Pick a new nation</button><button type="button" class="gp-btn" data-dlg="watch">Keep watching</button></div></div>`;
    this.dialog.hidden = false;
  }

  /** The next letter about your nation (war declared, peace signed…). */
  private showLetter(): void {
    const e = this.letters.shift();
    if (!e) return;
    const w = this.host.world();
    const mine = w.mineId;
    const titles: Record<string, string> = { war: "War!", peace: "Peace", diplomacy: "An alliance ends", threat: "Troops on the border", coalition: "A coalition", revolt: "Revolt!" };
    let title = titles[e.kind] ?? "News";
    if (e.kind === "war") title = e.text.startsWith(w.name(mine)) ? "We go to war" : "War is declared on us!";
    const more = this.letters.length ? `<p class="gd-more">${this.letters.length} more…</p>` : "";
    this.dialog.innerHTML = `<div class="gd-box letter ${e.kind}"><span class="gd-date">${escapeHtml(w.dateText())}</span><h2>${escapeHtml(title)}</h2>
      <p>${escapeHtml(e.text)}</p>${more}
      <div class="gd-actions"><button type="button" class="gp-btn primary" data-dlg="letter">${this.letters.length ? "Next" : "Carry on"}</button>${e.kind === "war" ? '<button type="button" class="gp-btn" data-dlg="wars">See your wars</button>' : ""}</div></div>`;
    this.dialog.hidden = false;
  }

  /** The short guide (first time, and from the How to button). */
  private showHowTo(): void {
    if (!this.dialog.hidden) return;
    const w = this.host.world();
    const c = w.sim.influence.costs;
    this.dialog.innerHTML = `<div class="gd-box howto"><h2>How to play</h2>
      <ol>
        <li><b>Fill the world</b> in the top right to add neighbours. Use <b>Next nation</b> first if you want to place a rival yourself.</li>
        <li><b>Space</b> starts or pauses the clock. Keys <b>1 2 3</b> set the speed. The campaign runs from ${w.sim.clock.startYear} to ${w.sim.clock.endYear}. You can keep playing after that.</li>
        <li><b>Council</b> shows how your wonder works. Set taxes and job priorities, or win three estate votes to pass a reform. Check grain before moving workers to forges.</li>
        <li><b>Build</b> spends ✦${c.build} to prioritise a project. People also build and settle near work on their own. Click the activity bar above the map controls for progress, then a project to find its site. Hover an icon to inspect it.</li>
        <li><b>Check your ability</b> on the bottom right. A workshop, a school or a war can awaken it. Hover over a stat to see what changed.</li>
        <li><b>Right-click</b> a neighbour for diplomacy. In <b>Army</b>, recruit divisions for ✦${c.recruit} each. Training, morale and terrain help smaller forces hold a border.</li>
        <li><b>Wars</b> lets you declare war for ✦${c.declareWar} or negotiate peace. Keep the towns and buildings on land you win. Rapid expansion can unite your neighbours against you.</li>
        <li>Click the enemy flag above the map to find the fighting. Use <b>›</b> to switch wars. Paint a <b>War goal</b> to steer your advance.</li>
        <li><b>Home</b> finds your country, <b>F</b> fits the world and <b>H</b> hides the panels. Choose map layers under <b>Settings</b>.</li>
      </ol>
      <p class="gd-small">Influence ✦ grows each month. The game saves yearly in this browser. Choose Continue on the start screen to return.</p>
      <div class="gd-actions"><button type="button" class="gp-btn primary" data-dlg="close">Got it</button></div></div>`;
    this.dialog.hidden = false;
  }

  private onDialogClick(e: MouseEvent): void {
    const act = (e.target as HTMLElement).closest<HTMLElement>("[data-dlg]")?.dataset.dlg;
    if (!act) return;
    this.dialog.hidden = true;
    if (act === "letter" || act === "wars") {
      if (act === "wars") {
        this.letters.length = 0;
        this.setPanel("wars");
        return;
      }
      if (this.letters.length) return this.showLetter();
      if (this.resumeSpeed) this.setSpeed(this.resumeSpeed);
      return;
    }
    if (act === "close") return;
    if (act === "fallen") return this.showFallen();
    if (act === "continue") return this.setSpeed(this.lastSpeed);
    if (act === "pick") {
      this.pickingNation = true;
      this.toast("Click any nation on the map to guide it.", true);
    } else this.setSpeed(this.lastSpeed);
  }

  /** A left-click on the map: used to pick a new nation after yours fell. Returns true if used. */
  click(id: number): boolean {
    if (!this.pickingNation || !id || !this.host.world().alive(id)) return false;
    this.pickingNation = false;
    this.host.adopt(id);
    this.toast(`You now guide ${this.host.world().name(id)}.`, true);
    return true;
  }
}
