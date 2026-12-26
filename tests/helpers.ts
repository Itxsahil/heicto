import { DEFAULT_SEED, Game } from "../src/core/Game";
import { generateLayout } from "../src/world/layout";
import { emptyFrame, type Action, type InputFrame } from "../src/input/actions";
import { Terrain } from "../src/world/Terrain";

export const DT = 1 / 60;

// Building the terrain is the slow part, so tests share one per world.
const terrains = new Map<string, Terrain>();
export function terrainFor(seed = DEFAULT_SEED, level = 1): Terrain {
  const key = `${seed}:${level}`;
  let t = terrains.get(key);
  if (!t) terrains.set(key, (t = new Terrain(generateLayout(seed, level))));
  return t;
}
export function makeGame(seed = DEFAULT_SEED, level = 1): Game {
  return new Game({ terrain: terrainFor(seed, level) });
}

export function frame(opts: { move?: [number, number]; press?: Action[]; hold?: Action[] } = {}): InputFrame {
  const f = emptyFrame();
  if (opts.move) {
    f.moveX = opts.move[0];
    f.moveY = opts.move[1];
  }
  for (const a of opts.press ?? []) f.pressed.add(a);
  for (const a of opts.hold ?? []) f.held.add(a);
  return f;
}

/** Run the game for `seconds`, asking `input` for a frame each tick. */
export function run(game: Game, seconds: number, input: (t: number) => InputFrame = () => emptyFrame()): void {
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) game.update(DT, input(i * DT));
}

/** Walk the player toward a point (camera kept behind the player). Returns true if reached. */
export function walkTo(game: Game, x: number, z: number, maxSeconds = 60, stopAt = 1.5): boolean {
  const steps = Math.round(maxSeconds / DT);
  for (let i = 0; i < steps; i++) {
    const p = game.player.position;
    const dx = x - p.x;
    const dz = z - p.z;
    const d = Math.hypot(dx, dz);
    if (d <= stopAt) return true;
    game.cameraYaw = Math.atan2(dx, dz);
    game.update(DT, frame({ move: [0, 1] }));
  }
  return false;
}

/** Put every enemy to sleep far away, so a test can focus on one thing. */
export function removeEnemies(game: Game, keep: unknown[] = []): void {
  for (const e of game.enemies) {
    if (keep.includes(e)) continue;
    e.active = false;
  }
}

/** Put the player at the courtyard gate and walk them in, which wakes the King. */
export function enterArena(game: Game): void {
  const A = game.layout.arena;
  game.player.respawnAt(A.gate.x, game.terrain.heightAt(A.gate.x, A.gate.z), A.gate.z, 0);
  const inX = A.x + (A.gate.x - A.x) * 0.5;
  const inZ = A.z + (A.gate.z - A.z) * 0.5;
  walkTo(game, inX, inZ, 20, 1);
}
