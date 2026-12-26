import { Vector3 } from "three";
import { KingBrain } from "../ai/KingBrain";
import { ThrallBrain } from "../ai/ThrallBrain";
import { resolveActiveAttack } from "../combat/CombatSystem";
import type { Actor } from "../entities/Actor";
import { AttackTokens, ENEMY_DEFS, Enemy, type EnemyContext } from "../entities/Enemy";
import { Player } from "../entities/Player";
import { levelUpCost, type Attribute } from "../entities/Progression";
import type { InputFrame } from "../input/actions";
import { itemDef } from "../items/items";
import { QuestManager } from "../quests/QuestManager";
import type { QuestDef } from "../quests/quests";
import { SAVE_VERSION, type SaveData } from "../save/SaveSystem";
import { ARENA, LAKE, LORE_STONES, PILGRIM_SATCHEL, SANCTUARY, THRALL_SPAWNS, WORLD } from "../world/layout";
import { buildColliders, buildProps, type Colliders, type Prop } from "../world/Props";
import { Terrain } from "../world/Terrain";
import { EventBus } from "./events";
import { clamp, makeRng, yawOf } from "./math";

export type InteractableKind = "sanctuary" | "loot" | "lore";

export interface Interactable {
  id: string;
  kind: InteractableKind;
  x: number;
  z: number;
  radius: number;
  prompt: string;
}

export interface Remnant {
  position: Vector3;
  amount: number;
}

export const START = { x: SANCTUARY.x, z: SANCTUARY.z - 7, yaw: Math.PI };
export const RESPAWN_DELAY = 3.6;

/**
 * The whole simulation for the Phase 1 slice. It has no DOM, WebGL or audio in it,
 * so it runs the same in the browser and in headless tests.
 */
export class Game {
  readonly events = new EventBus();
  readonly terrain: Terrain;
  readonly props: Prop[];
  readonly colliders: Colliders;
  readonly player = new Player();
  readonly enemies: Enemy[] = [];
  readonly thralls: Enemy[] = [];
  readonly king: Enemy;
  readonly kingBrain = new KingBrain();
  readonly tokens = new AttackTokens(2);
  readonly quests: QuestManager;
  readonly rng: () => number;

  cameraYaw = Math.PI;
  playTime = 0;
  kindled = new Set<string>();
  lastSanctuary: string | null = null;
  bossDefeated = false;
  lootTaken = new Set<string>();
  loreRead = new Set<string>();
  remnant: Remnant | null = null;
  deaths = 0;
  deathTimer = 0;
  /** Set by the shell; called when the game reaches a natural save point. */
  onAutosave: ((reason: string) => void) | null = null;
  /** Lore text the player is reading, shown by the UI. */
  readingLore: { title: string; text: string } | null = null;

  private ctx: EnemyContext;

  constructor(seed = 20261226, terrain?: Terrain) {
    this.rng = makeRng(seed);
    this.terrain = terrain ?? new Terrain();
    this.props = buildProps(this.terrain);
    this.colliders = buildColliders(this.props);

    for (const s of THRALL_SPAWNS) {
      const e = new Enemy(ENEMY_DEFS["hollow-thrall"], new ThrallBrain(), s.x, this.terrain.heightAt(s.x, s.z), s.z, this.rng() * Math.PI * 2);
      e.brain.reset(e);
      this.thralls.push(e);
      this.enemies.push(e);
    }
    const throneZ = ARENA.z - ARENA.radius + 6;
    this.king = new Enemy(ENEMY_DEFS["forgotten-king"], this.kingBrain, ARENA.x, this.terrain.heightAt(ARENA.x, throneZ), throneZ, 0);
    this.enemies.push(this.king);

    this.ctx = { player: this.player, events: this.events, tokens: this.tokens, rng: this.rng };
    this.quests = new QuestManager(this.events, (q) => this.grantQuestReward(q));
    this.events.on("questCompleted", () => this.autosave("quest"));

    this.placePlayerAtStart();
  }

  // ---------------------------------------------------------------- setup

  placePlayerAtStart(): void {
    this.player.respawnAt(START.x, this.terrain.heightAt(START.x, START.z), START.z, START.yaw);
    this.cameraYaw = START.yaw;
  }

  get interactables(): Interactable[] {
    const list: Interactable[] = [
      {
        id: SANCTUARY.id,
        kind: "sanctuary",
        x: SANCTUARY.x,
        z: SANCTUARY.z,
        radius: 3.2,
        prompt: this.kindled.has(SANCTUARY.id) ? "Rest at the sanctuary" : "Kindle the sanctuary flame",
      },
    ];
    if (!this.lootTaken.has(PILGRIM_SATCHEL.id)) {
      list.push({ id: PILGRIM_SATCHEL.id, kind: "loot", x: PILGRIM_SATCHEL.x, z: PILGRIM_SATCHEL.z, radius: 1.8, prompt: "Search the satchel" });
    }
    for (const s of LORE_STONES) list.push({ id: s.id, kind: "lore", x: s.x, z: s.z, radius: 2.2, prompt: "Read the inscription" });
    return list;
  }

  /** The interactable the player could use right now, if any. */
  nearbyInteractable(): Interactable | null {
    const p = this.player;
    if (!p.alive || p.state !== "move" || this.bossFightActive) return null;
    let best: Interactable | null = null;
    let bestD = Infinity;
    for (const it of this.interactables) {
      const d = Math.hypot(p.position.x - it.x, p.position.z - it.z);
      if (d <= it.radius && d < bestD) {
        best = it;
        bestD = d;
      }
    }
    return best;
  }

  get bossFightActive(): boolean {
    return this.kingBrain.awake && this.king.alive;
  }

  // ---------------------------------------------------------------- tick

  update(dt: number, input: InputFrame): void {
    dt = Math.min(dt, 1 / 20);
    this.playTime += dt;
    const p = this.player;

    p.update(dt, input, { cameraYaw: this.cameraYaw, events: this.events, enemies: this.enemies });

    if (input.pressed.has("interact")) {
      if (this.readingLore) this.readingLore = null;
      else {
        const it = this.nearbyInteractable();
        if (it) this.interact(it);
      }
    }
    if (this.readingLore && (p.state !== "move" || p.gait > 0)) this.readingLore = null;

    for (const e of this.enemies) {
      if (!e.active) continue;
      // Far-off thralls that aren't fighting can sleep to save time on phones.
      if (e !== this.king && e.distanceTo(p) > 80 && e.brain.state === "idle") continue;
      e.update(dt, this.ctx);
    }

    this.integrate(dt);
    this.resolveCombat();
    this.handleDeaths(dt);
    this.checkRemnant();
    this.checkBossGate();
  }

  private integrate(dt: number): void {
    const actors: Actor[] = [this.player, ...this.enemies.filter((e) => e.active)];
    for (const a of actors) {
      const v = a === this.player ? this.player.moveVelocity : (a as Enemy).moveVelocity;
      if (!a.alive) {
        a.position.y = this.terrain.heightAt(a.position.x, a.position.z);
        continue;
      }
      a.position.x += (v.x + a.push.x) * dt;
      a.position.z += (v.z + a.push.z) * dt;
    }

    // Keep living actors from overlapping. The heavier one (more poise) moves less.
    const living = actors.filter((a) => a.alive);
    for (let i = 0; i < living.length; i++) {
      for (let j = i + 1; j < living.length; j++) {
        const a = living[i];
        const b = living[j];
        const dx = b.position.x - a.position.x;
        const dz = b.position.z - a.position.z;
        const min = a.radius + b.radius;
        const d2 = dx * dx + dz * dz;
        if (d2 >= min * min || d2 === 0) continue;
        const d = Math.sqrt(d2);
        const overlap = min - d;
        const wa = b.maxPoise / (a.maxPoise + b.maxPoise);
        a.position.x -= (dx / d) * overlap * wa;
        a.position.z -= (dz / d) * overlap * wa;
        b.position.x += (dx / d) * overlap * (1 - wa);
        b.position.z += (dz / d) * overlap * (1 - wa);
      }
    }

    for (const a of living) {
      const fixed = this.colliders.resolve(a.position.x, a.position.z, a.radius);
      let x = fixed.x;
      let z = fixed.z;
      // The edge of the world.
      const r = Math.hypot(x, z);
      if (r > WORLD.playRadius) {
        x *= WORLD.playRadius / r;
        z *= WORLD.playRadius / r;
      }
      // While the King fights, the fog gate holds the player in the courtyard.
      if (a === this.player && this.bossFightActive) {
        const dx = x - ARENA.x;
        const dz = z - ARENA.z;
        const d = Math.hypot(dx, dz);
        const max = ARENA.radius - 1.2;
        if (d > max) {
          x = ARENA.x + (dx / d) * max;
          z = ARENA.z + (dz / d) * max;
        }
      }
      a.position.x = x;
      a.position.z = z;
      a.position.y = this.terrain.heightAt(x, z);
    }

    // Shallow-water wading: the lake slows you, and its depths are walled off by the shore.
    const p = this.player;
    if (p.position.y < WORLD.waterLevel - 1.4) {
      // Too deep: nudge back toward the shore.
      const dx = p.position.x - LAKE.x;
      const dz = p.position.z - LAKE.z;
      const d = Math.hypot(dx, dz) || 1;
      p.position.x += (dx / d) * 4 * dt;
      p.position.z += (dz / d) * 4 * dt;
      p.position.y = this.terrain.heightAt(p.position.x, p.position.z);
    }
  }

  private resolveCombat(): void {
    const p = this.player;
    if (p.alive && p.attack.phase === "active") {
      resolveActiveAttack(p, this.enemies.filter((e) => e.active && e.alive), p.baseDamage, this.events);
    }
    for (const e of this.enemies) {
      if (!e.active || !e.alive || e.attack.phase !== "active") continue;
      resolveActiveAttack(e, [p], e.def.damage, this.events);
    }
  }

  private handleDeaths(dt: number): void {
    for (const e of this.enemies) {
      if (!e.active || e.alive) continue;
      if (!e.rewarded) {
        e.rewarded = true;
        this.tokens.release(e);
        if (this.player.lockTarget === e) this.player.lockTarget = null;
        this.gainAether(e.def.aether);
        for (const d of e.def.drops) if (this.rng() < d.chance) this.giveItem(d.id, d.count);
        if (e === this.king) {
          this.kingBrain.markDead();
          this.bossDefeated = true;
          this.events.emit("bossDefeated", { boss: e, kind: e.kind });
        }
        this.events.emit("enemyKilled", { enemy: e, kind: e.kind });
        if (e === this.king) this.autosave("boss");
      }
      // Bodies fade after a few seconds.
      if (e.deadTime > 4) e.active = false;
    }

    const p = this.player;
    if (!p.alive) {
      if (this.deathTimer === 0) this.onPlayerDeath();
      this.deathTimer += dt;
      if (this.deathTimer >= RESPAWN_DELAY) this.respawn();
    }
  }

  private onPlayerDeath(): void {
    const p = this.player;
    this.deathTimer = 1e-6;
    this.deaths++;
    const lost = p.aether;
    // Dying again before recovering the old remnant loses it for good.
    this.remnant = lost > 0 ? { position: p.position.clone(), amount: lost } : null;
    p.aether = 0;
    this.events.emit("playerDied", { position: p.position.clone(), aetherLost: lost });
  }

  private respawn(): void {
    this.deathTimer = 0;
    this.resetEnemies();
    const sanct = this.lastSanctuary === SANCTUARY.id ? { x: SANCTUARY.x, z: SANCTUARY.z - 3.5 } : START;
    this.player.respawnAt(sanct.x, this.terrain.heightAt(sanct.x, sanct.z), sanct.z, Math.PI);
    this.player.refillFlasks();
    this.cameraYaw = Math.PI;
    this.events.emit("playerRespawned", {});
  }

  /** Thralls come back; the King returns to his throne unless he's been beaten. */
  resetEnemies(): void {
    this.tokens.clear();
    for (const t of this.thralls) {
      t.position.y = this.terrain.heightAt(t.home.x, t.home.z);
      t.reset();
    }
    if (!this.bossDefeated) {
      const wasAwake = this.kingBrain.awake;
      this.king.reset();
      if (wasAwake) this.events.emit("bossReset", { boss: this.king });
    } else {
      this.king.active = false;
    }
  }

  private checkRemnant(): void {
    const r = this.remnant;
    const p = this.player;
    if (!r || !p.alive) return;
    if (Math.hypot(p.position.x - r.position.x, p.position.z - r.position.z) < 1.6) {
      p.aether += r.amount;
      this.events.emit("remnantRecovered", { amount: r.amount });
      this.remnant = null;
    }
  }

  private checkBossGate(): void {
    if (this.bossDefeated || this.kingBrain.awake || !this.player.alive) return;
    const p = this.player.position;
    if (Math.hypot(p.x - ARENA.x, p.z - ARENA.z) < ARENA.radius - 3) {
      this.player.lockTarget = null;
      this.kingBrain.wake(this.king, this.ctx);
    }
  }

  // ---------------------------------------------------------------- actions

  interact(it: Interactable): void {
    switch (it.kind) {
      case "sanctuary":
        this.rest(it.id);
        break;
      case "loot":
        this.lootTaken.add(it.id);
        this.giveItem("pilgrims-ring", 1);
        this.events.emit("toast", { text: "Found: Pilgrim's Ring. Equip it from the inventory." });
        this.autosave("loot");
        break;
      case "lore": {
        const stone = LORE_STONES.find((s) => s.id === it.id);
        if (!stone) return;
        this.readingLore = { title: stone.title, text: stone.text };
        if (!this.loreRead.has(stone.id)) {
          this.loreRead.add(stone.id);
          this.quests.addJournal({ id: stone.id, title: stone.title, text: stone.text });
          this.events.emit("loreRead", { id: stone.id });
        }
        break;
      }
    }
  }

  /** Rest at a sanctuary: heal, refill flasks, bring enemies back, save. */
  rest(sanctuaryId: string): void {
    const firstTime = !this.kindled.has(sanctuaryId);
    this.kindled.add(sanctuaryId);
    this.lastSanctuary = sanctuaryId;
    const p = this.player;
    p.vitals.restoreAll();
    p.refillFlasks();
    p.lockTarget = null;
    this.resetEnemies();
    this.events.emit("rested", { sanctuaryId, firstTime });
    this.autosave("rest");
  }

  canLevelUp(): boolean {
    return this.player.aether >= levelUpCost(this.player.level);
  }

  levelUp(attr: Attribute): boolean {
    const p = this.player;
    const cost = levelUpCost(p.level);
    if (p.aether < cost) return false;
    p.aether -= cost;
    p.attributes[attr] += 1;
    p.recalcStats(true);
    this.events.emit("levelUp", { level: p.level, attribute: attr });
    return true;
  }

  gainAether(amount: number): void {
    this.player.aether += amount;
    this.events.emit("aetherGained", { amount });
  }

  giveItem(id: string, count: number): void {
    const added = this.player.inventory.add(id, count);
    if (added > 0) this.events.emit("itemGained", { itemId: id, count: added });
    else this.events.emit("toast", { text: `No room for ${itemDef(id).name}.` });
  }

  equip(id: string): void {
    if (this.player.inventory.equip(id)) this.player.recalcStats();
  }

  unequip(slot: "weapon" | "ring"): void {
    this.player.inventory.unequip(slot);
    this.player.recalcStats();
  }

  private grantQuestReward(q: QuestDef): void {
    if (q.rewards.aether) this.gainAether(q.rewards.aether);
    for (const i of q.rewards.items) this.giveItem(i.id, i.count);
  }

  private autosave(reason: string): void {
    this.onAutosave?.(reason);
  }

  // ---------------------------------------------------------------- saving

  toSaveData(): SaveData {
    const p = this.player;
    // Saving mid-fight or while dead puts you back at the sanctuary on load, souls-style.
    const safe = p.alive && !this.bossFightActive;
    const pos = safe ? p.position : new Vector3(START.x, this.terrain.heightAt(START.x, START.z), START.z);
    return {
      version: SAVE_VERSION,
      savedAt: Date.now(),
      playTime: this.playTime,
      player: {
        x: pos.x,
        y: pos.y,
        z: pos.z,
        yaw: safe ? p.yaw : START.yaw,
        hp: safe ? p.vitals.hp : p.vitals.maxHp,
        attributes: { ...p.attributes },
        aether: p.aether,
        flasks: p.flasks,
        inventory: p.inventory.toData(),
      },
      world: {
        lastSanctuary: this.lastSanctuary,
        kindled: [...this.kindled],
        bossDefeated: this.bossDefeated,
        lootTaken: [...this.lootTaken],
        loreRead: [...this.loreRead],
        remnant: this.remnant ? { x: this.remnant.position.x, y: this.remnant.position.y, z: this.remnant.position.z, amount: this.remnant.amount } : null,
        deaths: this.deaths,
      },
      quests: this.quests.toData(),
    };
  }

  loadSaveData(d: SaveData): void {
    this.playTime = d.playTime;
    this.kindled = new Set(d.world.kindled);
    this.lastSanctuary = d.world.lastSanctuary;
    this.bossDefeated = d.world.bossDefeated;
    this.lootTaken = new Set(d.world.lootTaken);
    this.loreRead = new Set(d.world.loreRead);
    this.deaths = d.world.deaths;
    this.remnant = d.world.remnant
      ? { position: new Vector3(d.world.remnant.x, d.world.remnant.y, d.world.remnant.z), amount: d.world.remnant.amount }
      : null;
    this.quests.load(d.quests);

    const p = this.player;
    p.attributes = { ...d.player.attributes };
    p.inventory.load(d.player.inventory);
    if (!p.inventory.has("pilgrim-longsword")) p.inventory.add("pilgrim-longsword");
    if (!p.inventory.equipped.weapon) p.inventory.equip("pilgrim-longsword");
    if (!p.inventory.has("ember-flask")) p.inventory.add("ember-flask");
    p.respawnAt(d.player.x, this.terrain.heightAt(d.player.x, d.player.z), d.player.z, d.player.yaw);
    p.recalcStats(true);
    p.vitals.hp = clamp(d.player.hp, 1, p.vitals.maxHp);
    p.aether = d.player.aether;
    p.flasks = clamp(d.player.flasks, 0, p.maxFlasks);
    this.cameraYaw = d.player.yaw;
    this.deathTimer = 0;
    this.kingBrain.reset();
    this.resetEnemies();
    if (this.bossDefeated) {
      this.kingBrain.markDead();
      this.king.vitals.hp = 0;
      this.king.active = false;
    }
  }

  /** Compass heading to the current objective, or null. */
  objectiveMarker(): { yaw: number; distance: number } | null {
    const cur = this.quests.currentObjective();
    const m = cur?.objective.marker;
    if (!m) return null;
    const p = this.player.position;
    return { yaw: yawOf(m.x - p.x, m.z - p.z), distance: Math.hypot(m.x - p.x, m.z - p.z) };
  }
}
