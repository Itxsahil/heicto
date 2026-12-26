import { Vector3 } from "three";
import { BossBrain } from "../ai/BossBrain";
import { BOSS_ORDER, bossForLevel, type BossSpec } from "../ai/bosses";
import { ThrallBrain } from "../ai/ThrallBrain";
import { resolveActiveAttack } from "../combat/CombatSystem";
import type { Actor } from "../entities/Actor";
import { AttackTokens, ENEMY_DEFS, Enemy, type EnemyContext, type EnemyDef } from "../entities/Enemy";
import { Player } from "../entities/Player";
import { levelUpCost, type Attribute } from "../entities/Progression";
import type { InputFrame } from "../input/actions";
import { itemDef } from "../items/items";
import { QuestManager } from "../quests/QuestManager";
import { questsFor, type QuestDef } from "../quests/quests";
import { SAVE_VERSION, type SaveData } from "../save/SaveSystem";
import { WORLD, generateLayout, ordinal, type Layout } from "../world/layout";
import { buildColliders, buildProps, type Colliders, type Prop } from "../world/Props";
import { Terrain } from "../world/Terrain";
import { EventBus } from "./events";
import { clamp, makeRng, yawOf } from "./math";

export type InteractableKind = "sanctuary" | "loot" | "lore" | "brazier" | "rift";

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

export interface LifeMote {
  position: Vector3;
  amount: number;
  life: number;
}

export type HealingSource = "spring" | "brazier" | null;

export const RESPAWN_DELAY = 3.6;
export const DEFAULT_SEED = 20261226;

/** Healing in the world, beyond the Ember Flask. */
export const HEALING = {
  /** Chance a thrall drops a life mote (always on a critical kill). */
  moteChance: 0.6,
  /** Fraction of max health a life mote restores. */
  moteHeal: 0.2,
  moteLife: 45,
  /** Seconds after being hit during which hitting back wins some of that health back. */
  rallyWindow: 3,
  /** Fraction of the damage you deal that comes back as health, up to what you just lost. */
  rallyRate: 0.15,
  /** Fraction of max health per second standing in the healing spring. */
  springRate: 0.07,
  /** Fraction of max health per second beside a lit brazier, once out of the fight. */
  brazierRate: 0.04,
  brazierRadius: 4,
  /** Seconds without being hit before a brazier's warmth starts healing. */
  calmTime: 4,
  /** Kills in a row without being hit that earn a heal. */
  streakKills: 3,
  streakHeal: 0.3,
  shardHeal: 0.4,
};

/** Enemies get tougher, hit harder and pay more on deeper levels. */
export function scaledDef(def: EnemyDef, level: number): EnemyDef {
  if (level <= 1) return def;
  const k = level - 1;
  return {
    ...def,
    // Bosses cycle as you go deeper; on a repeat visit the boss is an echo of the first.
    name: def.boss && level > BOSS_ORDER.length ? `${def.name}, Echo of the ${ordinal(level)} Depth` : def.name,
    maxHp: Math.round(def.maxHp * (1 + 0.22 * k)),
    damage: Math.round(def.damage * (1 + 0.15 * k)),
    aether: Math.round(def.aether * (1 + 0.35 * k)),
    maxPoise: Math.round(def.maxPoise * (1 + 0.1 * k)),
  };
}

/**
 * The whole simulation for one level. It has no DOM, WebGL or audio in it,
 * so it runs the same in the browser and in headless tests.
 */
export class Game {
  readonly events = new EventBus();
  readonly layout: Layout;
  readonly terrain: Terrain;
  readonly props: Prop[];
  readonly colliders: Colliders;
  readonly player = new Player();
  readonly enemies: Enemy[] = [];
  readonly thralls: Enemy[] = [];
  readonly boss: Enemy;
  readonly bossBrain: BossBrain;
  readonly bossSpec: BossSpec;
  /** Minions a boss calls in its second phase. Gone again on reset. */
  summons: Enemy[] = [];
  readonly tokens = new AttackTokens(2);
  quests: QuestManager;
  rng: () => number;
  readonly start: { x: number; z: number; yaw: number };

  cameraYaw = Math.PI;
  playTime = 0;
  kindled = new Set<string>();
  lastSanctuary: string | null = null;
  bossDefeated = false;
  lootTaken = new Set<string>();
  loreRead = new Set<string>();
  braziersLit = new Set<string>();
  remnant: Remnant | null = null;
  lifeMotes: LifeMote[] = [];
  deaths = 0;
  deathTimer = 0;
  /** Health that can still be won back by hitting an enemy soon (the orange part of the bar). */
  rallyPool = 0;
  rallyTimer = 0;
  /** Seconds since the player last took damage. */
  calmTime = 99;
  killStreak = 0;
  healingSource: HealingSource = null;
  /** Set when the player steps into the rift after the boss: the shell then builds the next level. */
  advanceRequested = false;
  /** Set by the shell; called when the game reaches a natural save point. */
  onAutosave: ((reason: string) => void) | null = null;
  /** Lore text the player is reading, shown by the UI. */
  readingLore: { title: string; text: string } | null = null;

  private ctx: EnemyContext;
  private lastHitCritical = new WeakSet<Enemy>();

  constructor(opts: { seed?: number; level?: number; terrain?: Terrain } = {}) {
    const seed = opts.seed ?? DEFAULT_SEED;
    const level = opts.level ?? 1;
    this.layout = opts.terrain?.layout ?? generateLayout(seed, level);
    this.rng = makeRng((this.layout.seed * 7 + 99) >>> 0);
    this.terrain = opts.terrain ?? new Terrain(this.layout);
    this.props = buildProps(this.terrain);
    this.colliders = buildColliders(this.props);

    const L = this.layout;
    const thrallDef = scaledDef(ENEMY_DEFS["hollow-thrall"], L.level);
    for (const s of L.thrallSpawns) {
      const e = new Enemy(thrallDef, new ThrallBrain(), s.x, this.terrain.heightAt(s.x, s.z), s.z, this.rng() * Math.PI * 2);
      e.brain.reset(e);
      this.thralls.push(e);
      this.enemies.push(e);
    }
    // The King kneels on the far side of the courtyard, facing the gate.
    const a = L.arena;
    const gd = Math.hypot(a.gate.x - a.x, a.gate.z - a.z);
    const gx = (a.gate.x - a.x) / gd;
    const gz = (a.gate.z - a.z) / gd;
    const kx = a.x - gx * (a.radius - 6);
    const kz = a.z - gz * (a.radius - 6);
    this.bossSpec = bossForLevel(L.level);
    this.bossBrain = new BossBrain(this.bossSpec);
    this.boss = new Enemy(scaledDef(this.bossSpec.def, L.level), this.bossBrain, kx, this.terrain.heightAt(kx, kz), kz, yawOf(gx, gz));
    this.enemies.push(this.boss);

    // Start a few steps from the sanctuary, facing up the path.
    const toPath = L.path[1];
    const sx = L.sanctuary.x + (toPath.x - L.sanctuary.x) * 0.1;
    const sz = L.sanctuary.z + (toPath.z - L.sanctuary.z) * 0.1;
    this.start = { x: sx, z: sz, yaw: yawOf(toPath.x - sx, toPath.z - sz) };

    this.ctx = { player: this.player, events: this.events, tokens: this.tokens, rng: () => this.rng() };
    this.quests = new QuestManager(this.events, questsFor(L), (q) => this.grantQuestReward(q));
    this.events.on("questCompleted", () => this.autosave("quest"));
    this.events.on("bossSummon", (e) => this.spawnSummons(e.count));
    this.wireHealing();

    this.placePlayerAtStart();
  }

  get level(): number {
    return this.layout.level;
  }

  // ---------------------------------------------------------------- setup

  placePlayerAtStart(): void {
    this.player.respawnAt(this.start.x, this.terrain.heightAt(this.start.x, this.start.z), this.start.z, this.start.yaw);
    this.cameraYaw = this.start.yaw;
  }

  get interactables(): Interactable[] {
    const L = this.layout;
    const list: Interactable[] = [
      {
        id: L.sanctuary.id,
        kind: "sanctuary",
        x: L.sanctuary.x,
        z: L.sanctuary.z,
        radius: 3.2,
        prompt: this.kindled.has(L.sanctuary.id) ? "Rest at the sanctuary" : "Kindle the sanctuary flame",
      },
    ];
    if (!this.lootTaken.has(L.satchel.id)) list.push({ id: L.satchel.id, kind: "loot", x: L.satchel.x, z: L.satchel.z, radius: 1.8, prompt: "Search the satchel" });
    for (const s of L.loreStones) list.push({ id: s.id, kind: "lore", x: s.x, z: s.z, radius: 2.2, prompt: "Read the inscription" });
    for (const b of L.braziers) {
      if (!this.braziersLit.has(b.id)) list.push({ id: b.id, kind: "brazier", x: b.x, z: b.z, radius: 2.2, prompt: "Light the ember brazier" });
    }
    if (this.bossDefeated) list.push({ id: "rift", kind: "rift", x: L.arena.x, z: L.arena.z, radius: 3, prompt: `Descend to the ${ordinal(L.level + 1)} Depth` });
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
    return this.bossBrain.awake && this.boss.alive;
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
      if (e !== this.boss && e.distanceTo(p) > 80 && e.brain.state === "idle") {
        e.moveVelocity.set(0, 0, 0);
        continue;
      }
      e.update(dt, this.ctx);
    }

    this.integrate(dt);
    this.resolveCombat();
    this.handleDeaths(dt);
    this.checkRemnant();
    this.updateHealing(dt);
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
      if (a !== this.player) this.steerAroundObstacles(a, v);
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

    const A = this.layout.arena;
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
        const dx = x - A.x;
        const dz = z - A.z;
        const d = Math.hypot(dx, dz);
        const max = A.radius - 1.2;
        if (d > max) {
          x = A.x + (dx / d) * max;
          z = A.z + (dz / d) * max;
        }
      }
      a.position.x = x;
      a.position.z = z;
      a.position.y = this.terrain.heightAt(x, z);
    }

    // The lake's depths are walled off: wading too deep nudges you back toward the shore.
    const p = this.player;
    if (p.position.y < WORLD.waterLevel - 1.4) {
      const L = this.layout.lake;
      const dx = p.position.x - L.x;
      const dz = p.position.z - L.z;
      const d = Math.hypot(dx, dz) || 1;
      p.position.x += (dx / d) * 4 * dt;
      p.position.z += (dz / d) * 4 * dt;
      p.position.y = this.terrain.heightAt(p.position.x, p.position.z);
    }
  }

  /** Enemies look a little ahead and bend their path around trees and pillars instead of pushing into them. */
  private steerAroundObstacles(a: Actor, v: Vector3): void {
    const speed = Math.hypot(v.x, v.z);
    if (speed < 0.1) return;
    const look = 1.6;
    const px = a.position.x + (v.x / speed) * look;
    const pz = a.position.z + (v.z / speed) * look;
    const fixed = this.colliders.resolve(px, pz, a.radius + 0.2);
    const ox = fixed.x - px;
    const oz = fixed.z - pz;
    if (Math.abs(ox) + Math.abs(oz) < 0.01) return;
    const nx = v.x / speed + ox * 1.5;
    const nz = v.z / speed + oz * 1.5;
    const len = Math.hypot(nx, nz) || 1;
    v.x = (nx / len) * speed;
    v.z = (nz / len) * speed;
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
        this.maybeDropMote(e);
        if (e === this.boss) {
          this.bossBrain.markDead();
          this.bossDefeated = true;
          // Its shades fade with it.
          for (const s of this.summons) if (s.alive) s.vitals.hp = 0;
          this.events.emit("bossDefeated", { boss: e, kind: e.kind });
        }
        this.events.emit("enemyKilled", { enemy: e, kind: e.kind });
        if (e === this.boss) this.autosave("boss");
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
    this.rallyPool = 0;
    this.killStreak = 0;
    this.lifeMotes = [];
    this.events.emit("playerDied", { position: p.position.clone(), aetherLost: lost });
  }

  private respawn(): void {
    this.deathTimer = 0;
    this.resetEnemies();
    const S = this.layout.sanctuary;
    const at = this.lastSanctuary === S.id ? { x: S.x + (this.start.x - S.x) * 0.5, z: S.z + (this.start.z - S.z) * 0.5 } : this.start;
    this.player.respawnAt(at.x, this.terrain.heightAt(at.x, at.z), at.z, this.start.yaw);
    this.player.refillFlasks();
    this.cameraYaw = this.start.yaw;
    this.calmTime = 99;
    this.events.emit("playerRespawned", {});
  }

  /** A boss calls shades to its side, in a ring around it. */
  private spawnSummons(count: number): void {
    const b = this.boss;
    const def = scaledDef(ENEMY_DEFS["wraith-shade"], this.level);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + b.yaw;
      const x = b.position.x + Math.sin(a) * 3.5;
      const z = b.position.z + Math.cos(a) * 3.5;
      const e = new Enemy(def, new ThrallBrain(), x, this.terrain.heightAt(x, z), z, a);
      e.brain.reset(e);
      this.summons.push(e);
      this.enemies.push(e);
    }
  }

  private clearSummons(): void {
    for (const s of this.summons) {
      const i = this.enemies.indexOf(s);
      if (i >= 0) this.enemies.splice(i, 1);
    }
    this.summons = [];
  }

  /** Thralls come back; the boss returns to its place unless it's been beaten. */
  resetEnemies(): void {
    this.tokens.clear();
    this.clearSummons();
    for (const t of this.thralls) {
      t.position.y = this.terrain.heightAt(t.home.x, t.home.z);
      t.reset();
    }
    if (!this.bossDefeated) {
      const wasAwake = this.bossBrain.awake;
      this.boss.reset();
      if (wasAwake) this.events.emit("bossReset", { boss: this.boss });
    } else {
      this.boss.active = false;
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
    if (this.bossDefeated || this.bossBrain.awake || !this.player.alive) return;
    const p = this.player.position;
    const A = this.layout.arena;
    if (Math.hypot(p.x - A.x, p.z - A.z) < A.radius - 3) {
      this.player.lockTarget = null;
      this.bossBrain.wake(this.boss, this.ctx);
    }
  }

  // ---------------------------------------------------------------- healing in the world

  private wireHealing(): void {
    this.events.on("hit", (e) => {
      const p = this.player;
      if (e.target === p) {
        // Taking a hit opens a short window to win health back by striking.
        this.rallyPool = Math.min(p.vitals.maxHp, this.rallyPool + e.damage);
        this.rallyTimer = HEALING.rallyWindow;
        this.calmTime = 0;
        this.killStreak = 0;
        this.events.emit("playerHurt", { damage: e.damage });
      } else if (e.attacker === p) {
        if (e.critical) this.lastHitCritical.add(e.target as Enemy);
        if (this.rallyPool > 0 && this.rallyTimer > 0 && p.alive) {
          const amount = Math.min(this.rallyPool, e.damage * HEALING.rallyRate, p.vitals.maxHp - p.vitals.hp);
          if (amount > 0) {
            p.vitals.heal(amount);
            this.rallyPool -= amount;
            this.events.emit("healed", { amount, source: "rally" });
          }
        }
      }
    });
    this.events.on("blocked", (e) => {
      if (e.target === this.player) this.calmTime = 0;
    });
    this.events.on("enemyKilled", (e) => {
      if (e.enemy === this.boss) return;
      this.killStreak++;
      if (this.killStreak >= HEALING.streakKills) {
        this.killStreak = 0;
        const p = this.player;
        const amount = p.vitals.maxHp * HEALING.streakHeal;
        p.vitals.heal(amount);
        this.events.emit("streak", { count: HEALING.streakKills });
        this.events.emit("healed", { amount, source: "streak" });
      }
    });
  }

  private maybeDropMote(e: Enemy): void {
    const critical = this.lastHitCritical.has(e);
    const isKing = e === this.boss;
    if (!isKing && !critical && this.rng() > HEALING.moteChance) return;
    const amount = this.player.vitals.maxHp * HEALING.moteHeal * (isKing ? 2.5 : 1);
    const pos = e.position.clone();
    this.lifeMotes.push({ position: pos, amount, life: HEALING.moteLife });
    this.events.emit("lifeMoteDropped", { x: pos.x, y: pos.y, z: pos.z });
  }

  private updateHealing(dt: number): void {
    const p = this.player;
    this.calmTime += dt;
    if (this.rallyTimer > 0) {
      this.rallyTimer -= dt;
      if (this.rallyTimer <= 0) this.rallyPool = 0;
    }
    this.rallyPool = Math.min(this.rallyPool, p.vitals.maxHp - p.vitals.hp);

    for (let i = this.lifeMotes.length - 1; i >= 0; i--) {
      const m = this.lifeMotes[i];
      m.life -= dt;
      const near = p.alive && Math.hypot(p.position.x - m.position.x, p.position.z - m.position.z) < 1.5;
      if (near) {
        const amount = Math.min(m.amount, p.vitals.maxHp - p.vitals.hp);
        p.vitals.heal(m.amount);
        this.events.emit("lifeMoteCollected", { amount });
        this.events.emit("healed", { amount, source: "mote" });
        this.lifeMotes.splice(i, 1);
      } else if (m.life <= 0) this.lifeMotes.splice(i, 1);
    }

    // Standing in the spring, or resting by a lit brazier once the fight has calmed down.
    let source: HealingSource = null;
    if (p.alive) {
      const W = this.layout.wellspring;
      if (Math.hypot(p.position.x - W.x, p.position.z - W.z) < W.radius) source = "spring";
      else if (this.calmTime > HEALING.calmTime) {
        for (const b of this.layout.braziers) {
          if (this.braziersLit.has(b.id) && Math.hypot(p.position.x - b.x, p.position.z - b.z) < HEALING.brazierRadius) source = "brazier";
        }
      }
    }
    if (source && p.vitals.hp < p.vitals.maxHp) {
      p.vitals.heal(p.vitals.maxHp * (source === "spring" ? HEALING.springRate : HEALING.brazierRate) * dt);
    }
    this.healingSource = source && p.vitals.hp < p.vitals.maxHp ? source : null;
  }

  // ---------------------------------------------------------------- actions

  interact(it: Interactable): void {
    switch (it.kind) {
      case "sanctuary":
        this.rest(it.id);
        break;
      case "loot": {
        this.lootTaken.add(it.id);
        // The first satchel holds the Pilgrim's Ring; later ones hold Ember Shards.
        if (!this.player.inventory.has("pilgrims-ring")) {
          this.giveItem("pilgrims-ring", 1);
          this.events.emit("toast", { text: "Found: Pilgrim's Ring. Equip it from the inventory." });
        } else {
          this.giveItem("ember-shard", 2);
          this.events.emit("toast", { text: "Found 2 Ember Shards. Use them from the inventory to heal." });
        }
        this.events.emit("lootFound", { id: it.id });
        this.autosave("loot");
        break;
      }
      case "lore": {
        const stone = this.layout.loreStones.find((s) => s.id === it.id);
        if (!stone) return;
        this.readingLore = { title: stone.title, text: stone.text };
        if (!this.loreRead.has(stone.id)) {
          this.loreRead.add(stone.id);
          this.quests.addJournal({ id: stone.id, title: stone.title, text: stone.text });
          this.events.emit("loreRead", { id: stone.id });
        }
        break;
      }
      case "brazier":
        this.lightBrazier(it.id);
        break;
      case "rift":
        this.advanceRequested = true;
        this.events.emit("levelComplete", { level: this.level });
        break;
    }
  }

  /** Light an ember brazier: a full heal, one flask charge back, and a place to recover. */
  lightBrazier(id: string): void {
    if (this.braziersLit.has(id)) return;
    this.braziersLit.add(id);
    const p = this.player;
    const amount = p.vitals.maxHp - p.vitals.hp;
    p.vitals.hp = p.vitals.maxHp;
    p.flasks = Math.min(p.maxFlasks, p.flasks + 1);
    this.events.emit("brazierLit", { id });
    this.events.emit("healed", { amount, source: "brazier" });
    this.autosave("brazier");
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
    this.rallyPool = 0;
    this.lifeMotes = [];
    this.resetEnemies();
    this.events.emit("rested", { sanctuaryId, firstTime });
    this.autosave("rest");
  }

  /** Use a consumable from the inventory menu. */
  useItem(id: string): boolean {
    const p = this.player;
    if (id !== "ember-shard" || !p.alive || !p.inventory.has(id)) return false;
    p.inventory.remove(id, 1);
    const amount = p.vitals.maxHp * HEALING.shardHeal;
    p.vitals.heal(amount);
    this.events.emit("healed", { amount, source: "shard" });
    return true;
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
    if (q.rewards.maxFlasks) {
      this.player.maxFlasks += q.rewards.maxFlasks;
      this.player.flasks += q.rewards.maxFlasks;
      this.events.emit("toast", { text: `The Ember Flask can now hold ${this.player.maxFlasks} charges.` });
    }
  }

  private autosave(reason: string): void {
    this.onAutosave?.(reason);
  }

  // ---------------------------------------------------------------- saving

  toSaveData(): SaveData {
    const p = this.player;
    // Saving mid-fight or while dead puts you back at the start on load, souls-style.
    const safe = p.alive && !this.bossFightActive;
    const pos = safe ? p.position : new Vector3(this.start.x, this.terrain.heightAt(this.start.x, this.start.z), this.start.z);
    return {
      version: SAVE_VERSION,
      savedAt: Date.now(),
      playTime: this.playTime,
      player: {
        x: pos.x,
        y: pos.y,
        z: pos.z,
        yaw: safe ? p.yaw : this.start.yaw,
        hp: safe ? p.vitals.hp : p.vitals.maxHp,
        attributes: { ...p.attributes },
        aether: p.aether,
        flasks: p.flasks,
        maxFlasks: p.maxFlasks,
        inventory: p.inventory.toData(),
      },
      world: {
        seed: this.layout.seed,
        level: this.layout.level,
        braziersLit: [...this.braziersLit],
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

  /**
   * Save data for the next depth: same character, a new world. Health and flasks are full,
   * the level's progress is fresh, and the journal carries over.
   */
  nextLevelSave(newSeed: number): SaveData {
    const d = this.toSaveData();
    const journal = this.quests.journal.map((e) => ({ ...e }));
    return {
      ...d,
      // hp is clamped to the maximum on load, so this always means "full".
      player: { ...d.player, x: Number.NaN, z: Number.NaN, hp: 1e9, flasks: this.player.maxFlasks },
      world: {
        seed: newSeed,
        level: this.level + 1,
        braziersLit: [],
        lastSanctuary: null,
        kindled: [],
        bossDefeated: false,
        lootTaken: [],
        loreRead: [],
        remnant: null,
        deaths: this.deaths,
      },
      quests: { quests: [], journal },
    };
  }

  /** Build a game for a save: the level comes from the save's seed and depth. */
  static fromSave(d: SaveData, terrain?: Terrain): Game {
    const g = new Game({ seed: d.world.seed, level: d.world.level, terrain });
    g.loadSaveData(d);
    return g;
  }

  loadSaveData(d: SaveData): void {
    this.playTime = d.playTime;
    this.kindled = new Set(d.world.kindled);
    this.lastSanctuary = d.world.lastSanctuary;
    this.bossDefeated = d.world.bossDefeated;
    this.lootTaken = new Set(d.world.lootTaken);
    this.loreRead = new Set(d.world.loreRead);
    this.braziersLit = new Set(d.world.braziersLit ?? []);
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
    p.maxFlasks = Math.max(3, d.player.maxFlasks ?? 3);
    const placed = Number.isFinite(d.player.x) && Number.isFinite(d.player.z);
    if (placed) p.respawnAt(d.player.x, this.terrain.heightAt(d.player.x, d.player.z), d.player.z, d.player.yaw);
    else this.placePlayerAtStart();
    p.recalcStats(true);
    p.vitals.hp = clamp(d.player.hp, 1, p.vitals.maxHp);
    p.aether = d.player.aether;
    p.flasks = clamp(d.player.flasks, 0, p.maxFlasks);
    this.cameraYaw = placed ? d.player.yaw : this.start.yaw;
    this.deathTimer = 0;
    this.bossBrain.reset();
    this.resetEnemies();
    if (this.bossDefeated) {
      this.bossBrain.markDead();
      this.boss.vitals.hp = 0;
      this.boss.active = false;
    }
  }

  /** Compass heading to the current objective, or null. */
  objectiveMarker(): { yaw: number; distance: number } | null {
    const cur = this.quests.currentObjective();
    let m = cur?.objective.marker;
    if (this.bossDefeated) m = { x: this.layout.arena.x, z: this.layout.arena.z };
    if (!m) return null;
    const p = this.player.position;
    return { yaw: yawOf(m.x - p.x, m.z - p.z), distance: Math.hypot(m.x - p.x, m.z - p.z) };
  }
}
