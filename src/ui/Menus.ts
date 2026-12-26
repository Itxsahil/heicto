import type { Game } from "../core/Game";
import { ATTRIBUTES, damageScaleFor, levelUpCost, maxHpFor, maxStaminaFor, type Attribute } from "../entities/Progression";
import { RARITY_COLOR, itemDef, type ItemCategory } from "../items/items";
import { CAMERA_DEFAULTS, type GraphicsPreset, type Settings } from "../app/settings";
import { button, clear, el } from "./dom";

export interface MenuActions {
  newGame(): void;
  /** Start over even though a save exists (after the player confirmed). */
  newGameConfirmed(): void;
  continueGame(): void;
  resume(): void;
  saveGame(): void;
  quitToTitle(): void;
  open(screen: Screen): void;
  back(): void;
  settingsChanged(s: Settings): void;
  click(): void;
}

export type Screen =
  | "title"
  | "intro"
  | "pause"
  | "inventory"
  | "character"
  | "journal"
  | "sanctuary"
  | "levelup"
  | "settings"
  | "controls"
  | "victory"
  | "confirmNew";

const CATEGORY_TABS: { id: ItemCategory | "all"; label: string }[] = [
  { id: "all", label: "All" },
  { id: "weapon", label: "Weapons" },
  { id: "ring", label: "Rings" },
  { id: "consumable", label: "Consumables" },
  { id: "material", label: "Materials" },
  { id: "quest", label: "Key items" },
];

const INTRO_TEXT = [
  "Aethrion was a kingdom the gods kept. Then the sky broke.",
  "Fire fell for forty days. The gods went silent, the great houses fell, and the dead stopped staying dead.",
  "You wake on cold stone beside a sanctuary fire that has nearly gone out. You don't know your name.",
  "To the north, past a forest that whispers, something old still keeps a vow nobody remembers making.",
];

/** Full-screen menus, drawn as DOM panels over the game. */
export class Menus {
  readonly root: HTMLDivElement;
  private panel: HTMLDivElement;
  private invFilter: ItemCategory | "all" = "all";
  private invSelected: string | null = null;

  constructor(
    parent: HTMLElement,
    private game: () => Game | null,
    private actions: MenuActions,
    private settings: Settings,
    private hasSave: () => boolean,
  ) {
    this.panel = el("div", { class: "panel" });
    this.root = el("div", { class: "menu-layer" }, this.panel);
    parent.append(this.root);
  }

  hide(): void {
    this.root.classList.remove("show", "title-bg");
  }

  show(screen: Screen): void {
    clear(this.panel);
    this.root.classList.add("show");
    this.root.classList.toggle("title-bg", screen === "title" || screen === "intro");
    this.panel.className = `panel panel-${screen}`;
    switch (screen) {
      case "title":
        return this.title();
      case "intro":
        return this.intro();
      case "pause":
        return this.pause();
      case "inventory":
        return this.inventory();
      case "character":
        return this.character();
      case "journal":
        return this.journal();
      case "sanctuary":
        return this.sanctuary();
      case "levelup":
        return this.levelUp();
      case "settings":
        return this.settingsScreen();
      case "controls":
        return this.controls();
      case "victory":
        return this.victory();
      case "confirmNew":
        return this.confirmNew();
    }
  }

  private heading(text: string, sub?: string): HTMLElement {
    return el("div", { class: "heading" }, el("h2", { text }), sub ? el("div", { class: "sub", text: sub }) : null);
  }

  private backRow(label = "Back"): HTMLElement {
    return el("div", { class: "row end" }, button(label, () => this.actions.back(), "btn ghost"));
  }

  private title(): void {
    const a = this.actions;
    const list = el(
      "div",
      { class: "menu-list" },
      this.hasSave() ? button("Continue", () => a.continueGame(), "btn primary") : null,
      button("New Game", () => a.newGame(), this.hasSave() ? "btn" : "btn primary"),
      button("Settings", () => a.open("settings")),
      button("Controls", () => a.open("controls")),
    );
    this.panel.append(
      el("div", { class: "title-block" }, el("div", { class: "title-small", text: "MYTHOS" }), el("h1", { text: "The Fallen Kingdom" })),
      list,
      el("div", { class: "fineprint", text: "Phase 1 vertical slice. Single player. Online play comes in a later phase." }),
    );
  }

  private confirmNew(): void {
    this.panel.append(
      this.heading("Begin a new journey?", "Your saved journey will be replaced the next time the game saves."),
      el("div", { class: "row center" }, button("Begin anew", () => this.actions.newGameConfirmed(), "btn primary"), button("Cancel", () => this.actions.back(), "btn ghost")),
    );
  }

  private intro(): void {
    const box = el("div", { class: "intro" });
    for (const line of INTRO_TEXT) box.append(el("p", { text: line }));
    this.panel.append(box, el("div", { class: "row center" }, button("Rise", () => this.actions.resume(), "btn primary")));
  }

  private pause(): void {
    const a = this.actions;
    this.panel.append(
      this.heading("Paused"),
      el(
        "div",
        { class: "menu-list" },
        button("Resume", () => a.resume(), "btn primary"),
        button("Inventory", () => a.open("inventory")),
        button("Character", () => a.open("character")),
        button("Journal", () => a.open("journal")),
        button("Settings", () => a.open("settings")),
        button("Controls", () => a.open("controls")),
        button("Save Game", () => a.saveGame()),
        button("Quit to Title", () => a.quitToTitle(), "btn ghost"),
      ),
    );
  }

  private inventory(): void {
    const g = this.game();
    if (!g) return;
    const inv = g.player.inventory;
    const tabs = el("div", { class: "tabs" });
    for (const t of CATEGORY_TABS) {
      tabs.append(
        button(
          t.label,
          () => {
            this.invFilter = t.id;
            this.invSelected = null;
            this.actions.click();
            this.show("inventory");
          },
          `tab ${this.invFilter === t.id ? "active" : ""}`,
        ),
      );
    }
    const stacks = inv.sorted(this.invFilter === "all" ? undefined : this.invFilter);
    if (!this.invSelected || !inv.has(this.invSelected)) this.invSelected = stacks[0]?.id ?? null;

    const list = el("div", { class: "item-list" });
    for (const s of stacks) {
      const def = itemDef(s.id);
      const row = el(
        "button",
        { class: `item-row ${this.invSelected === s.id ? "selected" : ""}` },
        el("span", { class: "item-name", text: def.name }),
        inv.isEquipped(s.id) ? el("span", { class: "equipped-tag", text: "Equipped" }) : null,
        s.count > 1 ? el("span", { class: "item-count", text: `×${s.count}` }) : null,
      );
      (row.querySelector(".item-name") as HTMLElement).style.color = RARITY_COLOR[def.rarity];
      row.addEventListener("click", () => {
        this.invSelected = s.id;
        this.actions.click();
        this.show("inventory");
      });
      list.append(row);
    }
    if (!stacks.length) list.append(el("div", { class: "empty", text: "Nothing here." }));

    const detail = el("div", { class: "item-detail" });
    if (this.invSelected) {
      const def = itemDef(this.invSelected);
      const name = el("h3", { text: def.name });
      name.style.color = RARITY_COLOR[def.rarity];
      detail.append(name, el("div", { class: "rarity", text: `${def.rarity[0].toUpperCase()}${def.rarity.slice(1)} ${def.category}` }), el("p", { text: def.description }));
      const stats = el("div", { class: "stats" });
      if (def.stats?.attack) stats.append(el("div", { text: `Attack ${def.stats.attack} (×${damageScaleFor(g.player.attributes).toFixed(2)} from Strength)` }));
      if (def.stats?.staminaRegen) {
        const now = Math.round(g.player.staminaRegenRate);
        const equipped = inv.isEquipped(def.id);
        const other = Math.round(equipped ? now / (1 + def.stats.staminaRegen) : now * (1 + def.stats.staminaRegen));
        stats.append(el("div", { text: `Stamina recovery +${Math.round(def.stats.staminaRegen * 100)}%` }), el("div", { class: "compare", text: equipped ? `Recovery ${now}/s now, ${other}/s without it` : `Recovery ${now}/s now, ${other}/s with it` }));
      }
      if (def.id === "ember-flask") stats.append(el("div", { text: `Charges ${g.player.flasks}/${g.player.maxFlasks}. Heals half your health.` }));
      if (def.id === "ember-shard") stats.append(el("div", { text: `Heals 40% of your health. Health now ${Math.round(g.player.vitals.hp)}/${g.player.vitals.maxHp}.` }));
      detail.append(stats);

      const row = el("div", { class: "row" });
      const slot = inv.slotFor(def);
      if (slot === "ring") {
        if (inv.isEquipped(def.id)) row.append(button("Unequip", () => { g.unequip("ring"); this.actions.click(); this.show("inventory"); }));
        else row.append(button("Equip", () => { g.equip(def.id); this.actions.click(); this.show("inventory"); }, "btn primary"));
      }
      if (def.id === "ember-flask") row.append(el("div", { class: "hint", text: "Drink it during play with the Flask button." }));
      if (def.id === "ember-shard") {
        const full = g.player.vitals.hp >= g.player.vitals.maxHp;
        row.append(button(full ? "Health is full" : "Use", () => { g.useItem(def.id); this.actions.click(); this.show("inventory"); }, "btn primary", full));
      }
      detail.append(row);
    }

    this.panel.append(
      this.heading("Inventory", `${inv.usedSlots}/${inv.capacity} slots · ${g.player.aether.toLocaleString()} Aether`),
      tabs,
      el("div", { class: "inv-body" }, list, detail),
      this.backRow(),
    );
  }

  private character(): void {
    const g = this.game();
    if (!g) return;
    const p = g.player;
    const grid = el("div", { class: "stat-grid" });
    const row = (k: string, v: string) => grid.append(el("div", { class: "k", text: k }), el("div", { class: "v", text: v }));
    row("Level", String(p.level));
    for (const a of ATTRIBUTES) row(a.name, String(p.attributes[a.id]));
    row("Health", `${Math.round(p.vitals.hp)} / ${p.vitals.maxHp}`);
    row("Stamina", String(p.vitals.maxStamina));
    row("Weapon damage", String(Math.round(p.baseDamage)));
    row("Aether", p.aether.toLocaleString());
    row("Next level", `${levelUpCost(p.level).toLocaleString()} Aether`);
    row("Deaths", String(g.deaths));
    this.panel.append(this.heading("Character", p.name), grid, el("p", { class: "hint", text: "Level up by resting at a sanctuary." }), this.backRow());
  }

  private journal(): void {
    const g = this.game();
    if (!g) return;
    const body = el("div", { class: "journal" });
    for (const q of g.quests.defs) {
      const prog = g.quests.quests.get(q.id)!;
      const box = el("div", { class: "quest" }, el("h3", { text: `${q.title}${prog.completed ? " (completed)" : ""}` }), el("p", { class: "summary", text: q.summary }));
      const ul = el("ul", { class: "objectives" });
      for (const o of q.objectives) {
        const n = prog.progress[o.id] ?? 0;
        const done = n >= o.count;
        const li = el("li", { class: done ? "done" : "" }, `${done ? "✓" : "○"} ${o.text}${o.count > 1 ? ` (${Math.min(n, o.count)}/${o.count})` : ""}${o.optional ? " · optional" : ""}`);
        ul.append(li);
      }
      box.append(ul);
      body.append(box);
    }
    const lore = g.quests.journal.filter((j) => !j.id.startsWith("quest-"));
    if (lore.length) {
      body.append(el("h3", { class: "section", text: "Discoveries" }));
      for (const j of lore) body.append(el("div", { class: "lore-entry" }, el("div", { class: "lore-entry-title", text: j.title }), el("p", { text: j.text })));
    }
    this.panel.append(this.heading("Journal"), body, this.backRow());
  }

  private sanctuary(): void {
    const g = this.game();
    if (!g) return;
    const a = this.actions;
    this.panel.append(
      this.heading("Sanctuary of First Embers", "Rested. Health and flasks restored. The dead stir again."),
      el(
        "div",
        { class: "menu-list" },
        button("Level Up", () => a.open("levelup"), g.canLevelUp() ? "btn primary" : "btn"),
        button("Inventory", () => a.open("inventory")),
        button("Leave", () => a.resume(), "btn ghost"),
      ),
    );
  }

  private levelUp(): void {
    const g = this.game();
    if (!g) return;
    const p = g.player;
    const cost = levelUpCost(p.level);
    const list = el("div", { class: "levelup" });
    for (const attr of ATTRIBUTES) {
      const next = { ...p.attributes, [attr.id]: p.attributes[attr.id] + 1 };
      let preview = "";
      if (attr.id === "vitality") preview = `Health ${maxHpFor(p.attributes)} → ${maxHpFor(next)}`;
      if (attr.id === "endurance") preview = `Stamina ${maxStaminaFor(p.attributes)} → ${maxStaminaFor(next)}`;
      if (attr.id === "strength") preview = `Damage ×${damageScaleFor(p.attributes).toFixed(2)} → ×${damageScaleFor(next).toFixed(2)}`;
      list.append(
        el(
          "div",
          { class: "lv-row" },
          el("div", { class: "lv-name" }, el("strong", { text: `${attr.name} ${p.attributes[attr.id]}` }), el("div", { class: "hint", text: `${attr.effect} ${preview}` })),
          button(
            "+1",
            () => {
              if (g.levelUp(attr.id as Attribute)) this.show("levelup");
            },
            "btn small",
            p.aether < cost,
          ),
        ),
      );
    }
    this.panel.append(
      this.heading(`Level ${p.level}`, `Next level costs ${cost.toLocaleString()} Aether. You have ${p.aether.toLocaleString()}.`),
      list,
      this.backRow("Done"),
    );
  }

  private settingsScreen(): void {
    const s = this.settings;
    const changed = () => this.actions.settingsChanged(s);
    const slider = (label: string, value: number, min: number, max: number, step: number, set: (v: number) => void, format: (v: number) => string = (v) => `${Math.round(v * 100)}%`) => {
      const input = document.createElement("input");
      input.type = "range";
      input.min = String(min);
      input.max = String(max);
      input.step = String(step);
      input.value = String(value);
      const shown = el("span", { class: "setting-value", text: format(value) });
      input.addEventListener("input", () => {
        set(Number(input.value));
        shown.textContent = format(Number(input.value));
        changed();
      });
      return el("label", { class: "setting" }, el("span", { text: label }), el("span", { class: "setting-control" }, input, shown));
    };
    const times = (v: number) => `×${v.toFixed(2)}`;
    const toggle = (label: string, value: boolean, set: (v: boolean) => void) => {
      const input = document.createElement("input");
      input.type = "checkbox";
      input.checked = value;
      input.addEventListener("change", () => {
        set(input.checked);
        changed();
      });
      return el("label", { class: "setting" }, el("span", { text: label }), input);
    };
    const select = <T extends string>(label: string, value: T, options: [T, string][], set: (v: T) => void) => {
      const input = document.createElement("select");
      for (const [v, text] of options) {
        const o = document.createElement("option");
        o.value = v;
        o.textContent = text;
        input.append(o);
      }
      input.value = value;
      input.addEventListener("change", () => {
        set(input.value as T);
        changed();
      });
      return el("label", { class: "setting" }, el("span", { text: label }), input);
    };
    this.panel.append(
      this.heading("Settings"),
      el(
        "div",
        { class: "settings" },
        el("h3", { class: "section", text: "Audio" }),
        slider("Master volume", s.masterVolume, 0, 1, 0.05, (v) => (s.masterVolume = v)),
        slider("Music volume", s.musicVolume, 0, 1, 0.05, (v) => (s.musicVolume = v)),
        slider("Effects volume", s.sfxVolume, 0, 1, 0.05, (v) => (s.sfxVolume = v)),
        el("h3", { class: "section", text: "Camera and controls" }),
        slider("Mouse look speed", s.mouseSensitivity, 0.1, 3, 0.05, (v) => (s.mouseSensitivity = v), times),
        slider("Touch look speed", s.touchSensitivity, 0.1, 3, 0.05, (v) => (s.touchSensitivity = v), times),
        slider("Gamepad look speed", s.gamepadSensitivity, 0.1, 3, 0.05, (v) => (s.gamepadSensitivity = v), times),
        slider("Vertical look speed (compared to sideways)", s.verticalSensitivity, 0.3, 1.5, 0.05, (v) => (s.verticalSensitivity = v)),
        slider("Look smoothing", s.lookSmoothing, 0, 0.8, 0.05, (v) => (s.lookSmoothing = v), (v) => (v <= 0.01 ? "Off" : `${Math.round(v * 100)}%`)),
        toggle("Invert vertical look", s.invertY, (v) => (s.invertY = v)),
        el(
          "div",
          { class: "row end" },
          button(
            "Reset camera settings",
            () => {
              Object.assign(s, CAMERA_DEFAULTS);
              changed();
              this.show("settings");
            },
            "btn small ghost",
          ),
        ),
        toggle("Camera shake", s.cameraShake, (v) => (s.cameraShake = v)),
        select("Touch controls", s.showTouchControls, [["auto", "Automatic"], ["on", "Always on"], ["off", "Off"]], (v) => (s.showTouchControls = v)),
        el("h3", { class: "section", text: "Display" }),
        select<GraphicsPreset>("Graphics quality (applies after reload)", s.graphics, [["low", "Low (phones)"], ["medium", "Medium"], ["high", "High"], ["ultra", "Ultra (strong graphics card)"]], (v) => (s.graphics = v)),
        slider("Text size", s.textScale, 0.8, 1.5, 0.05, (v) => (s.textScale = v)),
        toggle("Story subtitles", s.subtitles, (v) => (s.subtitles = v)),
      ),
      this.backRow(),
    );
  }

  private controls(): void {
    const table = (rows: [string, string][]) => {
      const t = el("div", { class: "keys" });
      for (const [k, v] of rows) t.append(el("div", { class: "key", text: k }), el("div", { text: v }));
      return t;
    };
    this.panel.append(
      this.heading("Controls"),
      el(
        "div",
        { class: "controls-cols" },
        el(
          "div",
          {},
          el("h3", { class: "section", text: "Keyboard and mouse" }),
          table([
            ["W A S D", "Move"],
            ["Mouse", "Look (click the game to capture the mouse)"],
            ["Left click", "Light attack (press again for a combo)"],
            ["F", "Heavy attack"],
            ["Right click or C", "Block (hold)"],
            ["Q", "Parry (time it just before a hit)"],
            ["Space", "Roll (standing still: backstep)"],
            ["Shift", "Sprint (hold)"],
            ["Tab, T or middle click", "Lock on"],
            ["R", "Drink Ember Flask"],
            ["E", "Use, rest, read"],
            ["I / J", "Inventory / Journal"],
            ["M", "Full map"],
            ["Esc or P", "Pause"],
          ]),
        ),
        el(
          "div",
          {},
          el("h3", { class: "section", text: "Gamepad" }),
          table([
            ["Left stick", "Move (click to sprint)"],
            ["Right stick", "Look (click to lock on)"],
            ["RB / RT", "Light / heavy attack"],
            ["LB / LT", "Block / parry"],
            ["B", "Roll"],
            ["A", "Use"],
            ["X", "Flask"],
            ["Start / Back", "Pause / inventory"],
            ["D-pad up", "Full map"],
          ]),
          el("h3", { class: "section", text: "Touch" }),
          el("p", { class: "hint", text: "Left side of the screen moves, right side looks. Buttons on the right attack, roll, block, parry, lock on and drink. Tap the minimap for the full map." }),
        ),
      ),
      this.backRow(),
    );
  }

  private victory(): void {
    const g = this.game();
    this.panel.append(
      this.heading("Great Foe Vanquished", g?.boss.name ?? "The Forgotten King"),
      el(
        "div",
        { class: "intro" },
        el("p", { text: "The King kneels one last time. Whatever held his vow lets go, and the courtyard falls silent." }),
        el("p", { text: "Where he fell, the stone has split open. A rift leads down to another glade, older and darker, and an echo of the King is already waiting there." }),
        el("p", { class: "hint", text: `Step into the rift in the courtyard to descend to a new, randomly made world with stronger enemies. Depth ${g?.level ?? 1}. Time played: ${formatTime(g?.playTime ?? 0)}. Deaths: ${g?.deaths ?? 0}.` }),
      ),
      el("div", { class: "row center" }, button("Keep exploring", () => this.actions.resume(), "btn primary")),
    );
  }
}

function formatTime(s: number): string {
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  return h > 0 ? `${h}h ${m % 60}m` : `${m}m ${Math.floor(s % 60)}s`;
}
