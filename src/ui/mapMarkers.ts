import type { Game } from "../core/Game";
import { distToPath } from "../world/Terrain";
import { WORLD } from "../world/layout";

/** Everything the map can show. Kept free of DOM and canvas so it can be tested headless. */
export type MarkerKind =
  | "sanctuary"
  | "brazier"
  | "brazier-lit"
  | "spring"
  | "arena"
  | "rift"
  | "lore"
  | "satchel"
  | "remnant"
  | "mote"
  | "enemy"
  | "boss";

export interface MapMarker {
  kind: MarkerKind;
  x: number;
  z: number;
  label?: string;
}

/** Enemies show on the map only within this many metres, like hearing them nearby. */
export const ENEMY_RADAR = 40;

export function mapMarkers(game: Game): MapMarker[] {
  const L = game.layout;
  const p = game.player.position;
  const out: MapMarker[] = [
    { kind: "sanctuary", x: L.sanctuary.x, z: L.sanctuary.z, label: L.sanctuary.name },
    { kind: "spring", x: L.wellspring.x, z: L.wellspring.z, label: "Healing spring" },
  ];
  for (const b of L.braziers) out.push({ kind: game.braziersLit.has(b.id) ? "brazier-lit" : "brazier", x: b.x, z: b.z, label: "Ember brazier" });
  out.push({ kind: game.bossDefeated ? "rift" : "arena", x: L.arena.x, z: L.arena.z, label: game.bossDefeated ? "Rift to the next depth" : game.bossSpec.title });
  for (const s of L.loreStones) if (!game.loreRead.has(s.id)) out.push({ kind: "lore", x: s.x, z: s.z, label: "Inscription" });
  if (!game.lootTaken.has(L.satchel.id)) out.push({ kind: "satchel", x: L.satchel.x, z: L.satchel.z, label: "Satchel" });
  if (game.remnant) out.push({ kind: "remnant", x: game.remnant.position.x, z: game.remnant.position.z, label: "Your lost Aether" });
  for (const m of game.lifeMotes) out.push({ kind: "mote", x: m.position.x, z: m.position.z });
  for (const e of game.enemies) {
    if (!e.active || !e.alive) continue;
    if (Math.hypot(e.position.x - p.x, e.position.z - p.z) > ENEMY_RADAR) continue;
    out.push({ kind: e === game.boss ? "boss" : "enemy", x: e.position.x, z: e.position.z });
  }
  return out;
}

/**
 * Where a world offset lands on a map that turns with the camera, so "up" is always the way you face.
 * Returns screen-style coordinates: +x right, +y down.
 */
export function rotateToView(dx: number, dz: number, cameraYaw: number): { x: number; y: number } {
  const s = Math.sin(cameraYaw);
  const c = Math.cos(cameraYaw);
  const forward = dx * s + dz * c;
  const right = -dx * c + dz * s;
  return { x: right, y: -forward };
}

/**
 * Paints the land as a small top-down picture, north up: water, grass, rock and the road.
 * Returns RGBA bytes for a size×size image covering the whole world.
 */
export function paintTerrain(game: Game, size: number): Uint8ClampedArray<ArrayBuffer> {
  const t = game.terrain;
  const L = game.layout;
  const img = new Uint8ClampedArray(new ArrayBuffer(size * size * 4));
  const half = WORLD.halfSize;
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const x = -half + ((i + 0.5) / size) * half * 2;
      const z = -half + ((j + 0.5) / size) * half * 2;
      const h = t.heightAt(x, z);
      // Light from the north-west, from the slope.
      const shade = (t.heightAt(x - 1, z - 1) - h) * 0.35;
      let r: number, g: number, b: number;
      if (h < WORLD.waterLevel) {
        const deep = Math.min(1, (WORLD.waterLevel - h) / 4);
        r = 40 - deep * 20;
        g = 66 - deep * 26;
        b = 82 - deep * 20;
      } else if (h > 9) {
        r = 104;
        g = 98;
        b = 88;
      } else {
        const k = Math.min(1, Math.max(0, h / 9));
        r = 66 + k * 30;
        g = 78 + k * 16;
        b = 48 + k * 26;
      }
      const road = distToPath(L.path, x, z);
      if (road < 2.6) {
        r = 128;
        g = 112;
        b = 84;
      }
      const inArena = Math.hypot(x - L.arena.x, z - L.arena.z) < L.arena.radius;
      if (inArena) {
        r = 112;
        g = 106;
        b = 100;
      }
      const outside = Math.hypot(x, z) > WORLD.playRadius;
      const dim = outside ? 0.45 : 1;
      const o = (j * size + i) * 4;
      img[o] = Math.max(0, Math.min(255, (r + shade * 60) * dim));
      img[o + 1] = Math.max(0, Math.min(255, (g + shade * 60) * dim));
      img[o + 2] = Math.max(0, Math.min(255, (b + shade * 60) * dim));
      img[o + 3] = 255;
    }
  }
  return img;
}
