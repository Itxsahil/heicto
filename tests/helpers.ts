import { Game } from "../src/core/Game";
import { emptyFrame, type Action, type InputFrame } from "../src/input/actions";
import { Terrain } from "../src/world/Terrain";

export const DT = 1 / 60;

// Building the terrain is the slow part, so tests share one.
let sharedTerrain: Terrain | null = null;
export function makeGame(seed = 7): Game {
  sharedTerrain ??= new Terrain();
  return new Game(seed, sharedTerrain);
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
