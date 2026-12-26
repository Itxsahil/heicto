import { clamp, makeRng } from "../core/math";

/**
 * Where things are in a level. Every level is generated from a seed: the same seed always gives the
 * same world, and a new game or a deeper level rolls a new one. World units are metres, north is -Z.
 * The overall shape stays readable: the sanctuary sits in the south, a winding path leads north
 * through the Whispering Glade, and the Sunken Courtyard with its boss waits at the end.
 */

export interface Point2 {
  x: number;
  z: number;
}

export const WORLD = {
  /** Half the width of the terrain square. */
  halfSize: 190,
  /** Players can't walk past this distance from the centre. */
  playRadius: 132,
  waterLevel: -1.2,
};

export interface LoreStone extends Point2 {
  id: string;
  title: string;
  text: string;
}

export interface Layout {
  seed: number;
  level: number;
  sanctuary: { id: string; name: string; x: number; z: number; radius: number };
  lake: { x: number; z: number; radius: number };
  chapel: { x: number; z: number; radius: number };
  arena: { x: number; z: number; radius: number; floorHeight: number; gate: Point2 };
  /** The worn path from the sanctuary to the courtyard gate, as a polyline. */
  path: Point2[];
  /** Hollow Thrall camps. Each thrall guards (and returns to) its home point. */
  thrallSpawns: Point2[];
  satchel: { id: string; x: number; z: number };
  loreStones: LoreStone[];
  /** Ember braziers: light them to heal, then rest near them to recover. */
  braziers: { id: string; x: number; z: number }[];
  /** A healing spring: stand in it to recover health. */
  wellspring: { x: number; z: number; radius: number };
}

/** Lore for each depth. Original writing. Deeper levels reuse the cycle. */
const LORE: { title: string; text: string }[][] = [
  [
    { title: "Inscription at the Sanctuary Steps", text: "\"When the sky broke, the ember-keepers carried what fire they could into the hills. Those who wake here wake without names. The flame remembers for them.\"" },
    { title: "Inscription in the Ruined Chapel", text: "\"We prayed to the Dawn and the Dawn did not answer. We prayed to the King and the King answered. We should have feared the answer more than the silence.\"" },
    { title: "Inscription at the Courtyard Gate", text: "\"Here the last king of Eldoria swore to hold the gate until the gods returned. The gods did not return. He is holding it still.\"" },
  ],
  [
    { title: "Scratched into the Sanctuary Stone", text: "\"Each time the King falls, the ground beneath him opens a little further. Below the courtyard is another courtyard. Below that, another.\"" },
    { title: "Chapel Wall, Second Depth", text: "\"The thralls here remember our hymns. They hum them as they walk. I could not bring myself to finish the last verse.\"" },
    { title: "Gate Pillar, Second Depth", text: "\"An echo of a king is still a king to those who kneel. Do not kneel.\"" },
  ],
  [
    { title: "Burned into the Sanctuary Floor", text: "\"The deeper you go, the closer the fire burns to whatever started it.\"" },
    { title: "Chapel Altar, Lower Depths", text: "\"We found the crown's missing shards here, set into the altar like eyes. They were looking up.\"" },
    { title: "Gate of the Lower Depths", text: "\"Turn back, or keep the vow he could not. Those are the only two roads left.\"" },
  ],
];

function lerpPoint(a: Point2, b: Point2, t: number): Point2 {
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
}

/** Point along the polyline at fraction t of its length, plus the direction there. */
export function alongPath(path: Point2[], t: number): { p: Point2; dir: Point2 } {
  const lengths: number[] = [];
  let total = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const l = Math.hypot(path[i + 1].x - path[i].x, path[i + 1].z - path[i].z);
    lengths.push(l);
    total += l;
  }
  let d = clamp(t, 0, 1) * total;
  for (let i = 0; i < lengths.length; i++) {
    if (d <= lengths[i] || i === lengths.length - 1) {
      const a = path[i];
      const b = path[i + 1];
      const f = lengths[i] > 0 ? clamp(d / lengths[i], 0, 1) : 0;
      const len = lengths[i] || 1;
      return { p: lerpPoint(a, b, f), dir: { x: (b.x - a.x) / len, z: (b.z - a.z) / len } };
    }
    d -= lengths[i];
  }
  return { p: path[path.length - 1], dir: { x: 0, z: -1 } };
}

/** Keep a point inside the playable circle with some margin. */
function inside(p: Point2, margin: number): Point2 {
  const r = Math.hypot(p.x, p.z);
  const max = WORLD.playRadius - margin;
  return r > max ? { x: (p.x / r) * max, z: (p.z / r) * max } : p;
}

/** Build the layout for a seed and depth. Deterministic. */
export function generateLayout(seed: number, level = 1): Layout {
  const rng = makeRng((seed ^ 0x5eed) >>> 0);
  const range = (a: number, b: number) => a + rng() * (b - a);
  const side = () => (rng() < 0.5 ? -1 : 1);

  const sanctuary = {
    id: "first-embers",
    name: level === 1 ? "Sanctuary of First Embers" : `Sanctuary of the ${ordinal(level)} Depth`,
    x: range(-16, 16),
    z: range(64, 76),
    radius: 9,
  };
  const arenaCenter = { x: range(-20, 20), z: range(-88, -76) };
  const radius = 22;
  // The gate faces the sanctuary.
  const toSanct = { x: sanctuary.x - arenaCenter.x, z: sanctuary.z - arenaCenter.z };
  const tl = Math.hypot(toSanct.x, toSanct.z);
  const gateDir = { x: toSanct.x / tl, z: toSanct.z / tl };
  const gate = { x: arenaCenter.x + gateDir.x * (radius + 2), z: arenaCenter.z + gateDir.z * (radius + 2) };
  const arena = { ...arenaCenter, radius, floorHeight: -2.5, gate };

  // A winding path: the straight line from sanctuary to gate, with sideways wobble.
  const start = { x: sanctuary.x - gateDir.x * 8, z: sanctuary.z - gateDir.z * 8 };
  const perp = { x: -gateDir.z, z: gateDir.x };
  const path: Point2[] = [start];
  const bends = 5;
  for (let i = 1; i < bends; i++) {
    const base = lerpPoint(start, gate, i / bends);
    const off = range(-11, 11);
    path.push({ x: base.x + perp.x * off, z: base.z + perp.z * off });
  }
  path.push(gate);

  const at = (t: number, lateral: number) => {
    const { p, dir } = alongPath(path, t);
    return inside({ x: p.x - dir.z * lateral, z: p.z + dir.x * lateral }, 20);
  };

  const chapelSide = side();
  const chapel = { ...at(range(0.38, 0.55), chapelSide * range(38, 46)), radius: 11 };
  const lake = { ...at(range(0.45, 0.62), -chapelSide * range(46, 54)), radius: range(19, 24) };
  const wellspring = { ...at(range(0.22, 0.32), chapelSide * range(11, 14)), radius: 3 };

  const thrallSpawns: Point2[] = [];
  const count = Math.min(6 + (level - 1), 10);
  for (let i = 0; i < count; i++) {
    const t = 0.14 + (i / Math.max(1, count - 1)) * 0.78;
    thrallSpawns.push(at(t + range(-0.03, 0.03), side() * range(5, 10)));
  }
  thrallSpawns.push({ x: chapel.x + range(2, 5), z: chapel.z + range(-3, 3) });
  thrallSpawns.push({ x: chapel.x - range(2, 5), z: chapel.z + range(-3, 3) });

  const braziers = [0.2, 0.5, 0.78].map((t, i) => ({ id: `brazier-${i + 1}`, ...at(t + range(-0.03, 0.03), side() * range(7, 9)) }));

  const satchel = { id: "pilgrim-satchel", x: chapel.x + range(-3, 3), z: chapel.z + range(-3, 3) };

  const lore = LORE[(level - 1) % LORE.length];
  const loreStones: LoreStone[] = [
    { id: `lore-${level}-sanctuary`, ...at(0.02, 7), ...lore[0] },
    { id: `lore-${level}-chapel`, x: chapel.x + range(3, 4) * side(), z: chapel.z + range(3, 4) * side(), ...lore[1] },
    { id: `lore-${level}-gate`, ...at(0.96, 6), ...lore[2] },
  ];

  return { seed, level, sanctuary, lake, chapel, arena, path, thrallSpawns, satchel, loreStones, braziers, wellspring };
}

export function ordinal(n: number): string {
  const words = ["First", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh", "Eighth", "Ninth", "Tenth"];
  return words[n - 1] ?? `${n}th`;
}

/** A fresh random seed for a new world. */
export function randomSeed(): number {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c?.getRandomValues) return c.getRandomValues(new Uint32Array(1))[0];
  return Math.floor(Math.random() * 0xffffffff);
}
