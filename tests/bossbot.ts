import type { Action } from "../src/input/actions";
import { DT, enterArena, frame, makeGame, removeEnemies } from "./helpers";
import { makeRng, yawOf } from "../src/core/math";
import { DEFAULT_SEED } from "../src/core/Game";

/** A simple bot that fights the King the way a careful player would. Returns the result. */
export function botFight(seed: number, maxSeconds = 300, style: "careful" | "human" | "greedy" = "careful", level = 1) {
  let r = seed * 9973;
  const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
  let plannedAt = -1;
  let plannedMove: unknown = null;
  const g = makeGame(DEFAULT_SEED, level);
  // The seed varies the fight (the King's choices), not the world.
  g.rng = makeRng(seed);
  removeEnemies(g, [g.boss]);
  enterArena(g);
  let deaths = 0;
  g.events.on("playerDied", () => deaths++);
  const steps = Math.round(maxSeconds / DT);
  let lastRoll = -10;
  for (let i = 0; i < steps; i++) {
    const t = i * DT;
    const p = g.player;
    const k = g.boss;
    if (!k.alive || deaths > 0) break;
    const press: Action[] = [];
    if (!p.lockTarget && g.bossBrain.awake) press.push("lockOn");
    const d = p.distanceTo(k);
    const move = k.attack.move;
    const phase = k.attack.phase;
    let mx = 0;
    let my = 0;
    // Dodge through the swing just before it lands (rolling sideways).
    if (move !== plannedMove) {
      plannedMove = move;
      // A human reacts imperfectly: sometimes early, sometimes late, sometimes not at all.
      plannedAt = style === "careful" ? 0.72 : style === "human" ? (rnd() < 0.2 ? 9 : 0.45 + rnd() * 0.6) : 9;
    }
    if (move && phase === "windup" && k.attack.phaseProgress > Math.min(plannedAt, 0.999) && plannedAt < 9 && d < move.range + 3 && t - lastRoll > 0.7) {
      press.push("dodge");
      mx = 1;
      lastRoll = t;
    } else if (p.vitals.hp < p.vitals.maxHp * 0.4 && p.flasks > 0 && (!move || phase === "recovery") && d > 4) {
      press.push("useItem");
    } else if ((style === "greedy" || k.staggered || (move && phase === "recovery") || (!move && d < 3.2)) && p.vitals.stamina > 25 && d < 3.2) {
      if (i % 12 === 0) press.push("light");
    } else if (d > 3.0 && (!move || phase === "recovery")) {
      my = 1;
    } else if (d < 2.4) {
      my = -1;
    }
    g.cameraYaw = yawOf(k.position.x - p.position.x, k.position.z - p.position.z);
    g.update(DT, frame({ move: [mx, my], press }));
  }
  return { won: !g.boss.alive, deaths, kingHp: Math.round(g.boss.vitals.hp), playerHp: Math.round(g.player.vitals.hp), flasks: g.player.flasks, time: Math.round(g.playTime) };
}
