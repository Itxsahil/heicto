import type { Game } from "../core/Game";
import { angleDiff } from "../core/math";
import { itemDef } from "../items/items";
import { el } from "./dom";

/** The in-game heads-up display. Reads the game state every frame; holds no state of its own. */
export class Hud {
  readonly root: HTMLDivElement;
  private hpFill: HTMLDivElement;
  private hpLag: HTMLDivElement;
  private hpRally: HTMLDivElement;
  private healing: HTMLDivElement;
  private stFill: HTMLDivElement;
  private hpBar: HTMLDivElement;
  private stBar: HTMLDivElement;
  private aether: HTMLDivElement;
  private flaskCount: HTMLDivElement;
  private weaponName: HTMLDivElement;
  private objective: HTMLDivElement;
  private compassStrip: HTMLDivElement;
  private compassMarker: HTMLDivElement;
  private bossWrap: HTMLDivElement;
  private bossName: HTMLDivElement;
  private bossFill: HTMLDivElement;
  private bossLag: HTMLDivElement;
  private prompt: HTMLDivElement;
  private toasts: HTMLDivElement;
  private banner: HTMLDivElement;
  private lore: HTMLDivElement;
  private loreTitle: HTMLDivElement;
  private loreText: HTMLDivElement;
  private lagHp = 1;
  private lagBoss = 1;
  private bannerTimer = 0;

  constructor(parent: HTMLElement) {
    this.root = el("div", { class: "hud" });

    this.hpFill = el("div", { class: "bar-fill hp" });
    this.hpLag = el("div", { class: "bar-lag" });
    this.hpRally = el("div", { class: "bar-rally" });
    this.hpBar = el("div", { class: "bar" }, this.hpLag, this.hpRally, this.hpFill);
    this.stFill = el("div", { class: "bar-fill st" });
    this.stBar = el("div", { class: "bar" }, this.stFill);
    this.healing = el("div", { class: "healing" });
    this.root.append(el("div", { class: "vitals" }, this.hpBar, this.stBar, this.healing));

    this.compassStrip = el("div", { class: "compass-strip" });
    for (const [label, yaw] of [["N", Math.PI], ["E", Math.PI / 2], ["S", 0], ["W", -Math.PI / 2]] as const) {
      const mark = el("span", { class: "compass-mark", text: label });
      mark.dataset.yaw = String(yaw);
      this.compassStrip.append(mark);
    }
    this.compassMarker = el("div", { class: "compass-obj" });
    this.compassStrip.append(this.compassMarker);
    this.root.append(el("div", { class: "compass" }, this.compassStrip));

    this.objective = el("div", { class: "objective" });
    this.root.append(this.objective);

    this.flaskCount = el("div", { class: "slot-count" });
    this.weaponName = el("div", { class: "slot-label" });
    this.root.append(
      el(
        "div",
        { class: "quick-slots" },
        el("div", { class: "slot flask" }, el("div", { class: "slot-icon flask-icon" }), this.flaskCount),
        el("div", { class: "slot weapon" }, el("div", { class: "slot-icon sword-icon" }), this.weaponName),
      ),
    );

    this.aether = el("div", { class: "aether" });
    this.root.append(this.aether);

    this.bossName = el("div", { class: "boss-name" });
    this.bossFill = el("div", { class: "bar-fill boss" });
    this.bossLag = el("div", { class: "bar-lag" });
    this.bossWrap = el("div", { class: "boss-wrap" }, this.bossName, el("div", { class: "bar boss-bar" }, this.bossLag, this.bossFill));
    this.root.append(this.bossWrap);

    this.prompt = el("div", { class: "prompt" });
    this.root.append(this.prompt);
    this.toasts = el("div", { class: "toasts" });
    this.root.append(this.toasts);
    this.banner = el("div", { class: "banner" });
    this.root.append(this.banner);

    this.loreTitle = el("div", { class: "lore-title" });
    this.loreText = el("div", { class: "lore-text" });
    this.lore = el("div", { class: "lore" }, this.loreTitle, this.loreText, el("div", { class: "lore-hint", text: "Press Use again or walk away to close" }));
    this.root.append(this.lore);

    parent.append(this.root);
  }

  setVisible(v: boolean): void {
    this.root.style.display = v ? "block" : "none";
  }

  toast(text: string): void {
    const t = el("div", { class: "toast", text });
    this.toasts.append(t);
    setTimeout(() => t.classList.add("fade"), 3200);
    setTimeout(() => t.remove(), 4200);
    while (this.toasts.children.length > 4) this.toasts.firstChild?.remove();
  }

  showBanner(text: string, kind: "death" | "victory" | "info", seconds = 4): void {
    this.banner.textContent = text;
    this.banner.className = `banner show ${kind}`;
    this.bannerTimer = seconds;
  }

  update(game: Game, dt: number, promptKey: string): void {
    const p = game.player;
    const v = p.vitals;
    // Bar widths grow with max values, so levelling up is visible on screen.
    this.hpBar.style.width = `${Math.min(46, 16 + v.maxHp / 20)}vw`;
    this.stBar.style.width = `${Math.min(40, 12 + v.maxStamina / 6)}vw`;
    const hp = v.hp / v.maxHp;
    this.lagHp = hp > this.lagHp ? hp : Math.max(hp, this.lagHp - dt * 0.35);
    this.hpFill.style.width = `${hp * 100}%`;
    this.hpLag.style.width = `${this.lagHp * 100}%`;
    // Health you can still win back by hitting an enemy.
    this.hpRally.style.left = `${hp * 100}%`;
    this.hpRally.style.width = `${(game.rallyPool / v.maxHp) * 100}%`;
    this.hpRally.style.opacity = game.rallyTimer > 0 ? "1" : "0";
    this.healing.textContent = game.healingSource === "spring" ? "The spring mends you" : game.healingSource === "brazier" ? "The brazier's warmth mends you" : "";
    this.stFill.style.width = `${(v.stamina / v.maxStamina) * 100}%`;
    this.stFill.classList.toggle("empty", v.stamina <= 0.5);

    this.aether.textContent = `${p.aether.toLocaleString()} Aether`;
    this.flaskCount.textContent = `${p.flasks}/${p.maxFlasks}`;
    const weapon = p.inventory.equipped.weapon;
    this.weaponName.textContent = weapon ? itemDef(weapon).name : "Unarmed";

    // Compass: marks slide horizontally by their angle from where the camera faces.
    const camYaw = game.cameraYaw;
    for (const child of Array.from(this.compassStrip.children) as HTMLElement[]) {
      if (!child.dataset.yaw) continue;
      const off = angleDiff(camYaw, Number(child.dataset.yaw));
      child.style.left = `${50 - (off / Math.PI) * 100}%`;
      child.style.opacity = Math.abs(off) > Math.PI * 0.55 ? "0" : "1";
    }
    const marker = game.objectiveMarker();
    if (marker) {
      const off = angleDiff(camYaw, marker.yaw);
      this.compassMarker.style.display = "block";
      this.compassMarker.style.left = `${Math.max(2, Math.min(98, 50 - (off / Math.PI) * 100))}%`;
      this.compassMarker.title = `${Math.round(marker.distance)} m`;
    } else this.compassMarker.style.display = "none";

    const cur = game.quests.currentObjective();
    if (cur) {
      const count = cur.objective.count > 1 ? ` (${cur.progress}/${cur.objective.count})` : "";
      this.objective.textContent = `${cur.objective.text}${count}`;
    } else this.objective.textContent = game.bossDefeated ? "The courtyard is quiet. More of Aethrion awaits in later chapters." : "";

    const boss = game.king;
    const showBoss = game.bossFightActive || (boss.active && !boss.alive && boss.deadTime < 3 && game.kingBrain.state !== "dormant");
    this.bossWrap.classList.toggle("show", showBoss);
    if (showBoss) {
      this.bossName.textContent = boss.name;
      const bh = boss.vitals.hp / boss.vitals.maxHp;
      this.lagBoss = bh > this.lagBoss ? bh : Math.max(bh, this.lagBoss - dt * 0.25);
      this.bossFill.style.width = `${bh * 100}%`;
      this.bossLag.style.width = `${this.lagBoss * 100}%`;
      this.bossFill.classList.toggle("enraged", boss.phase === 2);
    }

    const it = game.nearbyInteractable();
    if (game.readingLore) this.prompt.textContent = "";
    else this.prompt.textContent = it ? `${promptKey}  ${it.prompt}` : "";
    this.prompt.classList.toggle("show", !!it && !game.readingLore);

    this.lore.classList.toggle("show", !!game.readingLore);
    if (game.readingLore) {
      this.loreTitle.textContent = game.readingLore.title;
      this.loreText.textContent = game.readingLore.text;
    }

    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.banner.classList.remove("show");
    }
  }
}
