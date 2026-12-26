import { AudioManager } from "../audio/AudioManager";
import { Music, type MusicMood } from "../audio/Music";
import { Game } from "../core/Game";
import { InputManager } from "../input/InputManager";
import { TouchControls } from "../input/TouchControls";
import { emptyFrame } from "../input/actions";
import { itemDef } from "../items/items";
import { LocalStorageStore, SaveSystem, type SaveData } from "../save/SaveSystem";
import { Hud } from "../ui/Hud";
import { Minimap } from "../ui/Minimap";
import { Menus, type Screen } from "../ui/Menus";
import { el } from "../ui/dom";
import { SceneView } from "../view/SceneView";
import { WORLD, ordinal, randomSeed } from "../world/layout";
import { GRAPHICS, LOOK, isTouchDevice, loadSettings, saveSettings, type Settings } from "./settings";

const STEP = 1 / 60;

/** The browser shell: owns the canvas, menus, audio and the main loop around the simulation. */
export class App {
  private container: HTMLElement;
  private canvas: HTMLCanvasElement;
  private hud: Hud;
  private minimap: Minimap;
  private menus: Menus;
  private input: InputManager;
  private touch: TouchControls;
  private audio = new AudioManager();
  private music: Music;
  private settings: Settings;
  private saves = new SaveSystem(new LocalStorageStore());
  private game: Game | null = null;
  private view: SceneView | null = null;
  private screen: Screen | null = "title";
  private screenStack: Screen[] = [];
  private accumulator = 0;
  private last = performance.now();
  private prevPlayerState = "";
  private victoryHold = 0;
  private unsub: (() => void)[] = [];
  private usingPad = false;
  private saveWarned = false;

  constructor(container: HTMLElement) {
    this.container = container;
    this.settings = loadSettings();
    this.canvas = el("canvas", { class: "game-canvas" });
    container.append(this.canvas);
    this.hud = new Hud(container);
    this.minimap = new Minimap(this.hud.root);
    this.hud.setVisible(false);
    this.input = new InputManager(this.canvas);
    this.touch = new TouchControls(container, this.input);
    this.music = new Music(this.audio);
    this.menus = new Menus(
      container,
      () => this.game,
      {
        newGame: () => this.newGame(),
        newGameConfirmed: () => this.newGameConfirmed(),
        continueGame: () => this.continueGame(),
        resume: () => this.resume(),
        saveGame: () => this.manualSave(),
        quitToTitle: () => this.quitToTitle(),
        open: (s) => this.open(s),
        back: () => this.back(),
        settingsChanged: (s) => this.applySettings(s),
        click: () => this.audio.ui(),
      },
      this.settings,
      () => this.saves.hasSave(),
    );
    this.applySettings(this.settings);

    // Any first tap or key unlocks audio (browsers block sound until then).
    const unlock = () => {
      this.audio.unlock();
      this.audio.setVolumes(this.settings.masterVolume, this.settings.musicVolume, this.settings.sfxVolume);
      if (this.screen === "title") this.music.setMood("title");
    };
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);

    this.canvas.addEventListener("click", () => {
      if (this.screen === null && !isTouchDevice()) this.input.requestPointerLock();
    });
    document.addEventListener("pointerlockchange", () => {
      // Leaving mouse capture with Esc pauses the game, like most PC games.
      if (!document.pointerLockElement && this.screen === null && this.game && !isTouchDevice()) this.open("pause");
    });
    window.addEventListener("resize", () => this.resize());
    window.addEventListener("gamepadconnected", () => (this.usingPad = true));

    this.menus.show("title");
    this.updateTouchVisibility();
    requestAnimationFrame((t) => this.frame(t));
  }

  // ------------------------------------------------------------ flow

  private newGame(): void {
    // Browsers in some frames block window.confirm, so ask with our own screen.
    if (this.saves.hasSave()) {
      this.open("confirmNew");
      return;
    }
    this.newGameConfirmed();
  }

  private newGameConfirmed(): void {
    this.startGame(null);
    this.screenStack = [];
    this.screen = "intro";
    this.menus.show("intro");
  }

  private continueGame(): void {
    const r = this.saves.load();
    if (!r.ok) {
      this.newGameConfirmed();
      this.hud.toast("The save couldn't be read, so a new journey has begun.");
      return;
    }
    this.startGame(r.data);
    if (r.fromBackup) this.hud.toast("The latest save was damaged, so the previous one was loaded.");
    this.resume();
  }

  private startGame(data: SaveData | null): void {
    for (const u of this.unsub) u();
    this.unsub = [];
    this.view?.dispose();
    // Every new journey gets its own randomly generated world.
    this.game = data ? Game.fromSave(data) : new Game({ seed: randomSeed() });
    this.game.onAutosave = (reason) => this.autosave(reason);
    this.view = new SceneView(this.canvas, this.game, GRAPHICS[this.settings.graphics]);
    this.applyCameraSettings();
    this.resize();
    this.wireEvents(this.game);
    this.prevPlayerState = "";
  }

  private resume(): void {
    this.screen = null;
    this.screenStack = [];
    this.menus.hide();
    this.hud.setVisible(true);
    this.updateTouchVisibility();
    if (!isTouchDevice()) this.input.requestPointerLock();
  }

  private open(s: Screen): void {
    if (this.screen) this.screenStack.push(this.screen);
    this.screen = s;
    this.menus.show(s);
    this.input.exitPointerLock();
    this.updateTouchVisibility();
    this.audio.ui();
  }

  private back(): void {
    this.audio.ui();
    const prev = this.screenStack.pop();
    if (prev) {
      this.screen = prev;
      this.menus.show(prev);
    } else if (this.game && this.screen !== "title") this.resume();
    else {
      this.screen = "title";
      this.menus.show("title");
    }
  }

  private quitToTitle(): void {
    if (this.game) this.autosave("quit");
    this.view?.dispose();
    this.view = null;
    this.game = null;
    this.hud.setVisible(false);
    this.screen = "title";
    this.screenStack = [];
    this.menus.show("title");
    this.updateTouchVisibility();
  }

  private manualSave(): void {
    if (!this.game) return;
    const ok = this.saves.save(this.game.toSaveData());
    this.hud.toast(ok ? "Game saved." : "Saving failed. Your browser may be blocking storage.");
    if (this.game.bossFightActive) this.hud.toast("You'll start at the sanctuary when you load, not mid-fight.");
  }

  private autosave(reason: string): void {
    if (!this.game) return;
    const ok = this.saves.save(this.game.toSaveData());
    if (!ok) {
      if (!this.saveWarned) this.hud.toast("Autosave failed. This browser is blocking storage, so progress won't be kept.");
      this.saveWarned = true;
    }
    else if (reason !== "quit") this.hud.toast("Saved.");
  }

  private applySettings(s: Settings): void {
    this.settings = s;
    saveSettings(s);
    this.audio.setVolumes(s.masterVolume, s.musicVolume, s.sfxVolume);
    document.documentElement.style.setProperty("--text-scale", String(s.textScale));
    this.applyCameraSettings();
    this.updateTouchVisibility();
  }

  private applyCameraSettings(): void {
    const s = this.settings;
    this.input.mouseScale = LOOK.mouse * s.mouseSensitivity;
    this.input.padLookSpeed = LOOK.gamepad * s.gamepadSensitivity;
    this.input.padCurve = LOOK.gamepadCurve;
    this.touch.sensitivity = LOOK.touch * s.touchSensitivity;
    if (this.view) {
      this.view.cam.verticalScale = s.verticalSensitivity;
      this.view.cam.invertY = s.invertY;
      this.view.cam.smoothing = s.lookSmoothing;
      this.view.cam.shakeScale = s.cameraShake ? 1 : 0;
    }
  }

  private updateTouchVisibility(): void {
    const mode = this.settings.showTouchControls;
    const want = mode === "on" || (mode === "auto" && isTouchDevice());
    this.touch.setVisible(want && this.screen === null && !!this.game);
  }

  private resize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.view?.resize(w, h);
  }

  // ------------------------------------------------------------ events → sound and HUD

  private wireEvents(game: Game): void {
    const a = this.audio;
    const ev = game.events;
    const on = this.unsub.push.bind(this.unsub);
    on(ev.on("swing", (e) => a.swing(e.actor.position, e.heavy)));
    on(ev.on("swing", (e) => {
      if (e.actor === game.boss && game.boss.attack.move?.shape === "circle") a.stomp(e.actor.position);
    }));
    on(ev.on("hit", (e) => a.hit(e.position, e.critical)));
    on(ev.on("hit", (e) => {
      if (e.target === game.player) a.playerHurt(e.target.position, e.damage > 60);
      else if (e.target.alive) a.enemyHurt(e.target.position, e.target === game.boss);
    }));
    on(ev.on("enemyKilled", (e) => (e.enemy === game.boss ? a.bossDeath(e.enemy.position) : a.enemyDeath(e.enemy.position))));
    on(ev.on("playerRespawned", () => {
      a.respawn();
      this.hud.showBanner("You Rise Again", "info", 2.5);
    }));
    on(ev.on("lifeMoteCollected", (e) => {
      a.lifeMote();
      if (e.amount > 1) this.hud.toast(`Life mote: +${Math.round(e.amount)} health`);
    }));
    on(ev.on("healed", (e) => {
      if (e.source === "rally" || e.source === "shard") a.healShimmer();
    }));
    on(ev.on("brazierLit", (e) => {
      const b = game.layout.braziers.find((x) => x.id === e.id);
      if (b) a.brazierLight({ x: b.x, y: game.terrain.heightAt(b.x, b.z), z: b.z });
      this.hud.toast("The brazier blazes. Wounds mended, one flask charge restored. Rest beside it to heal.");
    }));
    on(ev.on("streak", (e) => {
      a.streak();
      this.hud.toast(`Unbroken: ${e.count} foes without a scratch. Health restored.`);
    }));
    on(ev.on("hit", (e) => {
      if (e.critical) this.hud.toast("Critical!");
    }));
    on(ev.on("blocked", (e) => a.block(e.target.position, e.guardBroken)));
    on(ev.on("parried", (e) => a.parry(e.parrier.position)));
    on(ev.on("telegraph", (e) => {
      if (e.actor !== game.player) a.telegraph(e.actor.position, e.kind);
    }));
    on(ev.on("footstep", (e) => a.footstep(e.actor.position, e.running, this.surfaceAt(e.actor.position.x, e.actor.position.y, e.actor.position.z))));
    on(ev.on("enemyAlert", (e) => a.growl(e.enemy.position)));
    on(ev.on("flaskUsed", () => a.flask()));
    on(ev.on("itemGained", (e) => {
      a.pickup();
      this.hud.toast(`Gained: ${itemDef(e.itemId).name}${e.count > 1 ? ` ×${e.count}` : ""}`);
    }));
    on(ev.on("remnantRecovered", (e) => {
      a.pickup();
      this.hud.toast(`Recovered ${e.amount.toLocaleString()} Aether.`);
    }));
    on(ev.on("rested", (e) => {
      a.rest();
      if (e.firstTime) this.hud.showBanner("Sanctuary Kindled", "info", 3.5);
      this.open("sanctuary");
    }));
    on(ev.on("levelUp", () => a.levelUp()));
    on(ev.on("loreRead", () => a.pickup()));
    on(ev.on("toast", (e) => this.hud.toast(e.text)));
    on(ev.on("questUpdated", (e) => {
      const q = game.quests.def(e.questId);
      const o = q.objectives.find((x) => x.id === e.objectiveId);
      if (o && game.quests.isDone(e.questId, o.id)) this.hud.toast(`Objective complete: ${o.text}`);
    }));
    on(ev.on("questCompleted", (e) => this.hud.toast(`Quest complete: ${game.quests.def(e.questId).title}`)));
    on(ev.on("bossEncounterStarted", (e) => {
      a.roar(e.boss.position);
      this.hud.showBanner(e.boss.name, "info", 3);
    }));
    on(ev.on("bossPhaseChanged", (e) => {
      a.roar(e.boss.position);
      this.hud.toast(game.bossSpec.phase2Line);
    }));
    on(ev.on("bossDefeated", () => {
      a.victory();
      this.hud.showBanner("Great Foe Vanquished", "victory", 5);
      this.music.setMood("victory");
      this.victoryHold = 10;
      setTimeout(() => {
        if (this.game === game && this.screen === null) this.open("victory");
      }, 5500);
    }));
    on(ev.on("levelComplete", (e) => {
      a.levelTransition();
      this.hud.showBanner(`The ${ordinal(e.level + 1)} Depth`, "info", 3);
      // Give the sound and banner a moment, then build the new world.
      setTimeout(() => {
        if (this.game !== game) return;
        this.startGame(game.nextLevelSave(randomSeed()));
        this.autosave("level");
        this.hud.toast(`A new world: the ${ordinal(e.level + 1)} Depth. Enemies here are stronger.`);
      }, 1800);
    }));
    on(ev.on("playerDied", () => {
      a.death();
      this.hud.showBanner("You Have Fallen", "death", 3.4);
      this.music.setMood("silent");
    }));
  }

  private surfaceAt(x: number, y: number, z: number): "grass" | "stone" | "water" {
    const L = this.game?.layout;
    if (!L) return "grass";
    const { arena: ARENA, sanctuary: SANCTUARY, chapel: CHAPEL } = L;
    if (y < WORLD.waterLevel + 0.05) return "water";
    if (Math.hypot(x - L.wellspring.x, z - L.wellspring.z) < L.wellspring.radius) return "water";
    if (Math.hypot(x - ARENA.x, z - ARENA.z) < ARENA.radius + 0.5) return "stone";
    if (Math.hypot(x - SANCTUARY.x, z - SANCTUARY.z) < 4.5) return "stone";
    if (Math.hypot(x - CHAPEL.x, z - CHAPEL.z) < 9.5) return "stone";
    return "grass";
  }

  // ------------------------------------------------------------ loop

  private frame(now: number): void {
    requestAnimationFrame((t) => this.frame(t));
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;

    const input = this.input.poll(dt);
    if (Math.abs(input.lookX) + Math.abs(input.lookY) > 0 && navigator.getGamepads?.().some((p) => p?.connected)) this.usingPad = true;
    const game = this.game;

    if (game && this.screen === null) {
      if (input.pressed.has("pause")) {
        this.open("pause");
      } else if (input.pressed.has("inventory")) {
        this.open("inventory");
      } else if (input.pressed.has("map")) {
        this.minimap.toggle();
      } else if (input.pressed.has("journal")) {
        this.open("journal");
      } else {
        // Fixed-step simulation so gameplay is the same at any frame rate.
        this.accumulator += dt;
        let first = true;
        while (this.accumulator >= STEP) {
          game.update(STEP, first ? input : { ...emptyFrame(), moveX: input.moveX, moveY: input.moveY, held: input.held });
          first = false;
          this.accumulator -= STEP;
        }
        if (first) {
          // No step ran this frame; keep the presses for the next one.
          this.input.carry(input);
        }
      }
    } else if (this.screen && this.screen !== "title" && this.screen !== "intro" && input.pressed.has("pause")) {
      if (this.screen === "pause") this.resume();
      else this.back();
    }

    if (game && this.view) {
      // Dodge has no event of its own; catch the state change here for its sound.
      if (game.player.state === "dodge" && this.prevPlayerState !== "dodge") this.audio.dodge(game.player.position);
      this.prevPlayerState = game.player.state;
      if (this.screen === null) this.updateAmbience(game, dt);

      const look = this.screen === null ? input : { lookX: 0, lookY: 0 };
      this.view.render(dt, look.lookX, look.lookY);
      this.audio.setListener(game.player.position, game.cameraYaw);
      this.hud.update(game, dt, isTouchDevice() ? "[Use]" : this.usingPad ? "[A]" : "[E]");
      this.minimap.update(game);
    }
    this.updateMusic(dt);
  }

  private ambience = { heart: 0, crackle: 0, bubble: 0, bird: 6, heal: 0, locked: false, breathless: false };

  /** Small sounds that make the world feel alive and tell you how you're doing. */
  private updateAmbience(game: Game, dt: number): void {
    const a = this.audio;
    const amb = this.ambience;
    const p = game.player;
    const L = game.layout;

    // Heartbeat when close to death.
    amb.heart -= dt;
    if (p.alive && p.vitals.hp < p.vitals.maxHp * 0.25 && amb.heart <= 0) {
      a.heartbeat();
      amb.heart = 0.6 + (p.vitals.hp / p.vitals.maxHp) * 2;
    }
    // Out of breath when stamina runs dry.
    const breathless = p.vitals.stamina <= 0.5;
    if (breathless && !amb.breathless) a.outOfBreath();
    amb.breathless = breathless;
    // Lock-on click.
    const locked = !!p.lockTarget;
    if (locked && !amb.locked) a.lockOn();
    amb.locked = locked;

    // Fire crackles near lit flames.
    amb.crackle -= dt;
    if (amb.crackle <= 0) {
      amb.crackle = 0.08 + Math.random() * 0.25;
      const flames = L.braziers.filter((b) => game.braziersLit.has(b.id)).map((b) => ({ x: b.x, z: b.z }));
      if (game.kindled.has(L.sanctuary.id)) flames.push({ x: L.sanctuary.x, z: L.sanctuary.z });
      for (const f of flames) {
        if (Math.hypot(p.position.x - f.x, p.position.z - f.z) < 14) a.crackle({ x: f.x, y: game.terrain.heightAt(f.x, f.z) + 1, z: f.z });
      }
    }
    // Bubbles from the healing spring.
    amb.bubble -= dt;
    const w = L.wellspring;
    if (amb.bubble <= 0) {
      amb.bubble = 0.3 + Math.random() * 0.9;
      if (Math.hypot(p.position.x - w.x, p.position.z - w.z) < 12) a.bubble({ x: w.x, y: game.terrain.heightAt(w.x, w.z), z: w.z });
    }
    // A shimmer every so often while healing over time.
    amb.heal -= dt;
    if (game.healingSource && amb.heal <= 0) {
      a.healShimmer();
      amb.heal = 1.4;
    }
    // Birds and owls somewhere in the forest, away from the courtyard.
    amb.bird -= dt;
    if (amb.bird <= 0) {
      amb.bird = 7 + Math.random() * 14;
      if (!game.bossFightActive) {
        const ang = Math.random() * Math.PI * 2;
        const d = 15 + Math.random() * 25;
        a.birdCall({ x: p.position.x + Math.cos(ang) * d, y: p.position.y + 6, z: p.position.z + Math.sin(ang) * d });
      }
    }
  }

  private updateMusic(dt: number): void {
    if (this.victoryHold > 0) {
      this.victoryHold -= dt;
      return;
    }
    const g = this.game;
    let mood: MusicMood;
    if (!g) mood = "title";
    else if (!g.player.alive) mood = "silent";
    else if (g.bossFightActive) mood = g.boss.phase === 2 ? "boss2" : "boss";
    else if (g.kindled.has(g.layout.sanctuary.id) && Math.hypot(g.player.position.x - g.layout.sanctuary.x, g.player.position.z - g.layout.sanctuary.z) < 14) mood = "sanctuary";
    else mood = "explore";
    if (this.audio.ctx) this.music.setMood(mood);
    this.audio.setWind(g && g.player.position.y > 8 ? 1.8 : 1);
  }
}
