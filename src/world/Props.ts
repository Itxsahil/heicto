import { makeRng } from "../core/math";
import { ARENA, CHAPEL, LAKE, LORE_STONES, SANCTUARY, WORLD } from "./layout";
import { distToPath, type Terrain } from "./Terrain";

export type PropKind = "tree" | "pine" | "rock" | "pillar" | "brokenPillar" | "stone";

export interface Prop {
  kind: PropKind;
  x: number;
  z: number;
  y: number;
  /** Collision radius on XZ. 0 means you can walk through it. */
  radius: number;
  scale: number;
  rotation: number;
}

/** Circles that block movement, bucketed in a grid for fast lookups. */
export class Colliders {
  private cells = new Map<string, Prop[]>();
  constructor(private cellSize = 8) {}

  private key(cx: number, cz: number): string {
    return `${cx},${cz}`;
  }

  add(p: Prop): void {
    if (p.radius <= 0) return;
    const cx = Math.floor(p.x / this.cellSize);
    const cz = Math.floor(p.z / this.cellSize);
    const k = this.key(cx, cz);
    let list = this.cells.get(k);
    if (!list) this.cells.set(k, (list = []));
    list.push(p);
  }

  /** Push a circle at (x, z) with radius r out of every collider it overlaps. Returns the fixed position. */
  resolve(x: number, z: number, r: number): { x: number; z: number } {
    const cx = Math.floor(x / this.cellSize);
    const cz = Math.floor(z / this.cellSize);
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const list = this.cells.get(this.key(cx + ox, cz + oz));
        if (!list) continue;
        for (const p of list) {
          const dx = x - p.x;
          const dz = z - p.z;
          const min = r + p.radius;
          const d2 = dx * dx + dz * dz;
          if (d2 < min * min) {
            const d = Math.sqrt(d2) || 0.0001;
            x = p.x + (dx / d) * min;
            z = p.z + (dz / d) * min;
          }
        }
      }
    }
    return { x, z };
  }

  count(): number {
    let n = 0;
    for (const l of this.cells.values()) n += l.length;
    return n;
  }
}

/** True where trees and rocks must not grow (paths, clearings, water, ruins). */
function isClearing(x: number, z: number): boolean {
  if (distToPath(x, z) < 5) return true;
  if (Math.hypot(x - SANCTUARY.x, z - SANCTUARY.z) < SANCTUARY.radius + 6) return true;
  if (Math.hypot(x - CHAPEL.x, z - CHAPEL.z) < CHAPEL.radius + 3) return true;
  if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.radius + 2) return true;
  if (Math.hypot(x - ARENA.x, z - ARENA.z) < ARENA.radius + 6) return true;
  for (const s of LORE_STONES) if (Math.hypot(x - s.x, z - s.z) < 3) return true;
  return false;
}

/** Build every static prop for the slice. Deterministic for a given seed. */
export function buildProps(terrain: Terrain, seed = 1337): Prop[] {
  const rng = makeRng(seed);
  const props: Prop[] = [];
  const place = (kind: PropKind, x: number, z: number, radius: number, scale: number, rotation = rng() * Math.PI * 2) => {
    props.push({ kind, x, z, y: terrain.heightAt(x, z), radius, scale, rotation });
  };

  // Forest: denser in the middle band (the Whispering Glade), thinner near the sanctuary hill.
  let attempts = 0;
  let trees = 0;
  while (trees < 520 && attempts < 9000) {
    attempts++;
    const x = (rng() * 2 - 1) * WORLD.playRadius;
    const z = (rng() * 2 - 1) * WORLD.playRadius;
    if (Math.hypot(x, z) > WORLD.playRadius + 15) continue;
    if (isClearing(x, z)) continue;
    if (terrain.heightAt(x, z) < WORLD.waterLevel + 0.4) continue;
    const density = z > 55 ? 0.35 : 1;
    if (rng() > density) continue;
    const pine = rng() < 0.35;
    const scale = 0.8 + rng() * 0.7;
    place(pine ? "pine" : "tree", x, z, 0.45 * scale, scale);
    trees++;
  }

  for (let i = 0; i < 140; i++) {
    const x = (rng() * 2 - 1) * WORLD.playRadius;
    const z = (rng() * 2 - 1) * WORLD.playRadius;
    if (isClearing(x, z) && rng() > 0.15) continue;
    if (distToPath(x, z) < 3) continue;
    const scale = 0.5 + rng() * 1.6;
    place("rock", x, z, scale > 1.1 ? 0.7 * scale : 0, scale);
  }

  // Ruined chapel: a ring of pillars, some broken.
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    if (i === 3) continue; // the doorway, facing the path
    const x = CHAPEL.x + Math.cos(a) * 8;
    const z = CHAPEL.z + Math.sin(a) * 8;
    place(i % 3 === 0 ? "brokenPillar" : "pillar", x, z, 0.75, 1, 0);
  }

  // Sunken Courtyard: twelve pillars around the edge, with a gap at the gate (south, +Z side).
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const x = ARENA.x + Math.cos(a) * (ARENA.radius - 1);
    const z = ARENA.z + Math.sin(a) * (ARENA.radius - 1);
    if (z > ARENA.z + ARENA.radius - 5) continue;
    place(i % 4 === 1 ? "brokenPillar" : "pillar", x, z, 0.9, 1.25, 0);
  }

  // Inscribed standing stones.
  for (const s of LORE_STONES) place("stone", s.x, s.z, 0.5, 1, rng() * 0.4);

  return props;
}

export function buildColliders(props: Prop[]): Colliders {
  const c = new Colliders();
  for (const p of props) c.add(p);
  return c;
}
