// @vitest-environment happy-dom
import { Box3, Scene, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { defaultSettings, GRAPHICS } from "../src/app/settings";
import { Hud } from "../src/ui/Hud";
import { Menus, type Screen } from "../src/ui/Menus";
import { ActorView } from "../src/view/ActorView";
import { Effects } from "../src/view/Effects";
import { WorldView } from "../src/view/WorldView";
import { DT, enterArena, frame, makeGame, removeEnemies, run } from "./helpers";

// These tests can't look at pixels (there's no GPU here). They build the real scene graph,
// HUD and menus and drive them through gameplay, which catches crashes and broken wiring.

describe("3D scene", () => {
  it("builds the world and every character, and updates them through a fight", () => {
    const game = makeGame();
    const scene = new Scene();
    const world = new WorldView(scene, game, GRAPHICS.high);
    const views = [new ActorView(game.player, "player"), ...game.enemies.map((e) => new ActorView(e, e.kind))];
    for (const v of views) scene.add(v.rig.root);
    const effects = new Effects(scene);
    game.events.on("hit", (e) => effects.burst(e.position, 0xff0000));

    const cam = new Vector3(0, 5, 80);
    const t = game.thralls[0];
    removeEnemies(game, [t, game.king]);
    game.player.respawnAt(t.position.x, t.position.y, t.position.z - 3, 0);
    let tick = 0;
    run(game, 8, () => {
      tick++;
      world.update(DT, cam);
      for (const v of views) v.update(DT);
      effects.update(DT);
      return frame({ press: tick % 25 === 0 ? ["light"] : tick === 1 ? ["lockOn"] : [] });
    });

    let meshes = 0;
    scene.traverse((o) => {
      expect(Number.isFinite(o.position.x) && Number.isFinite(o.position.y) && Number.isFinite(o.position.z)).toBe(true);
      meshes++;
    });
    expect(meshes).toBeGreaterThan(200);
  });

  it("sizes the characters sensibly", () => {
    const game = makeGame();
    const height = (key: string, actor = game.player) => {
      const v = new ActorView(actor, key);
      v.update(0.016);
      v.rig.root.updateMatrixWorld(true);
      const box = new Box3().setFromObject(v.rig.root);
      return box.max.y - box.min.y;
    };
    const player = height("player");
    const king = height("forgotten-king", game.king as never);
    expect(player).toBeGreaterThan(1.5);
    expect(player).toBeLessThan(2.6);
    expect(king).toBeGreaterThan(player * 1.4);
  });

  it("animates the King through dormant, intro, attacks and death without errors", () => {
    const game = makeGame();
    removeEnemies(game, [game.king]);
    const view = new ActorView(game.king, "forgotten-king");
    enterArena(game);
    run(game, 20, () => {
      view.update(DT);
      game.player.vitals.hp = game.player.vitals.maxHp;
      return frame();
    });
    game.king.vitals.hp = 0;
    run(game, 3, () => {
      view.update(DT);
      return frame();
    });
    expect(game.bossDefeated).toBe(true);
  });
});

describe("HUD and menus", () => {
  it("updates the HUD every frame of a short session", () => {
    const game = makeGame();
    const root = document.createElement("div");
    const hud = new Hud(root);
    run(game, 3, () => {
      hud.update(game, DT, "[E]");
      return frame({ move: [0, 1] });
    });
    hud.toast("hello");
    hud.showBanner("You Have Fallen", "death");
    expect(root.querySelector(".objective")?.textContent).toContain("Kindle");
    expect(root.querySelector(".aether")?.textContent).toContain("Aether");
  });

  it("renders every menu screen, and level up spends aether", () => {
    const game = makeGame();
    game.player.aether = 5000;
    const root = document.createElement("div");
    const opened: Screen[] = [];
    const menus = new Menus(
      root,
      () => game,
      {
        newGame() {},
        newGameConfirmed() {},
        continueGame() {},
        resume() {},
        saveGame() {},
        quitToTitle() {},
        open: (s) => opened.push(s),
        back() {},
        settingsChanged() {},
        click() {},
      },
      defaultSettings(),
      () => true,
    );
    const screens: Screen[] = ["title", "intro", "pause", "inventory", "character", "journal", "sanctuary", "levelup", "settings", "controls", "victory", "confirmNew"];
    for (const s of screens) {
      menus.show(s);
      expect(root.querySelector(".panel")?.children.length).toBeGreaterThan(0);
    }
    // Every button on the title screen does something.
    menus.show("title");
    const titleButtons = Array.from(root.querySelectorAll("button")).map((b) => b.textContent);
    expect(titleButtons).toEqual(["Continue", "New Game", "Settings", "Controls"]);

    menus.show("levelup");
    const level = game.player.level;
    const plus = Array.from(root.querySelectorAll("button")).find((b) => b.textContent === "+1")!;
    plus.click();
    expect(game.player.level).toBe(level + 1);
    expect(game.player.aether).toBeLessThan(5000);

    // Equip the ring from the inventory screen.
    game.giveItem("pilgrims-ring", 1);
    menus.show("inventory");
    const ringRow = Array.from(root.querySelectorAll(".item-row")).find((r) => r.textContent?.includes("Pilgrim's Ring")) as HTMLElement;
    ringRow.click();
    const equip = Array.from(root.querySelectorAll("button")).find((b) => b.textContent === "Equip")!;
    equip.click();
    expect(game.player.inventory.isEquipped("pilgrims-ring")).toBe(true);
  });
});

describe("look sensitivity", () => {
  it("moves an old single sensitivity setting over to the mouse", async () => {
    const { loadSettings } = await import("../src/app/settings");
    localStorage.setItem("mythos.settings", JSON.stringify({ cameraSensitivity: 1.7 }));
    const s = loadSettings();
    expect(s.mouseSensitivity).toBe(1.7);
    expect(s.touchSensitivity).toBe(1);
    expect("cameraSensitivity" in s).toBe(false);
    localStorage.removeItem("mythos.settings");
  });

  it("gives the gamepad stick finer control near the centre", async () => {
    const { InputManager } = await import("../src/input/InputManager");
    const input = new InputManager(document.createElement("canvas"));
    expect(input.curve(0)).toBe(0);
    expect(input.curve(1)).toBeCloseTo(1);
    expect(input.curve(-1)).toBeCloseTo(-1);
    expect(input.curve(0.5)).toBeLessThan(0.4);
    input.dispose();
  });

  it("applies look input fully without smoothing, and gradually with it", async () => {
    const { PerspectiveCamera } = await import("three");
    const { ThirdPersonCamera } = await import("../src/view/ThirdPersonCamera");
    const game = makeGame();
    const raw = new ThirdPersonCamera(new PerspectiveCamera());
    raw.snapBehind(0);
    raw.smoothing = 0;
    raw.update(1 / 60, game, 0.3, 0);
    expect(raw.yaw).toBeCloseTo(-0.3, 2);
    const smooth = new ThirdPersonCamera(new PerspectiveCamera());
    smooth.snapBehind(0);
    smooth.smoothing = 0.6;
    smooth.update(1 / 60, game, 0.3, 0);
    expect(smooth.yaw).toBeGreaterThan(-0.3);
    expect(smooth.yaw).toBeLessThan(0);
    for (let i = 0; i < 120; i++) smooth.update(1 / 60, game, 0, 0);
    expect(smooth.yaw).toBeCloseTo(-0.3, 2);
  });
});
