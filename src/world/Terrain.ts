import { clamp, distToSegment, fbm, lerp, smoothstep } from "../core/math";
import { WORLD, type Layout, type Point2 } from "./layout";

/** Distance from (x, z) to the worn path. */
export function distToPath(path: Point2[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const b = path[i + 1];
    best = Math.min(best, distToSegment(x, z, a.x, a.z, b.x, b.z));
  }
  return best;
}

/** Blend weight that is 1 inside `inner` and fades to 0 at `outer`. */
function falloff(x: number, z: number, cx: number, cz: number, inner: number, outer: number): number {
  const d = Math.hypot(x - cx, z - cz);
  return 1 - smoothstep(inner, outer, d);
}

/** The shaped height function the grid is sampled from. The layout's seed changes the hills. */
export function shapedHeight(layout: Layout, x: number, z: number): number {
  const { sanctuary: SANCTUARY, chapel: CHAPEL, lake: LAKE, arena: ARENA, wellspring } = layout;
  const s = (layout.seed % 100000) + 1;
  // Each world gets its own roughness and hill size.
  const hills = 5 + (s % 7);
  let h = fbm(x * 0.011 + s * 0.37, z * 0.011 - s * 0.21, 4, 7 + s) * hills + fbm(x * 0.045, z * 0.045, 3, 11 + s) * 1.4;
  // Occasional ridges.
  h += Math.max(0, fbm(x * 0.02 - s, z * 0.02 + s, 3, 3 + s) - 0.25) * 10;

  // Gentle rise toward the sanctuary hill in the south.
  h += falloff(x, z, SANCTUARY.x, SANCTUARY.z, 10, 60) * 4;

  // The path is worn down and smoother than the forest floor.
  const pathW = 1 - smoothstep(2.5, 7, distToPath(layout.path, x, z));
  h = lerp(h, h * 0.4, pathW);

  // Flat plateau for the sanctuary.
  const sanctuaryTarget = 4.2;
  h = lerp(h, sanctuaryTarget, falloff(x, z, SANCTUARY.x, SANCTUARY.z, SANCTUARY.radius, SANCTUARY.radius + 8));

  // Level ground for the chapel ruins.
  h = lerp(h, 1.0, falloff(x, z, CHAPEL.x, CHAPEL.z, CHAPEL.radius, CHAPEL.radius + 7));

  // The lake basin sits below the water line.
  h = lerp(h, -4.5, falloff(x, z, LAKE.x, LAKE.z, LAKE.radius * 0.55, LAKE.radius + 6));

  // The Sunken Courtyard: a flat bowl lower than its surroundings.
  h = lerp(h, ARENA.floorHeight, falloff(x, z, ARENA.x, ARENA.z, ARENA.radius + 1, ARENA.radius + 9));

  // A shallow hollow for the healing spring.
  h = lerp(h, WORLD.waterLevel + 1.6, falloff(x, z, wellspring.x, wellspring.z, wellspring.radius + 1, wellspring.radius + 5));
  h -= falloff(x, z, wellspring.x, wellspring.z, 0, wellspring.radius) * 0.5;

  // Mountains ring the playable area.
  const d = Math.hypot(x, z);
  h += smoothstep(WORLD.playRadius - 18, WORLD.playRadius + 40, d) * (34 + fbm(x * 0.03, z * 0.03, 3, 5 + s) * 14);
  return h;
}

/**
 * Heightfield terrain. Gameplay height queries interpolate the same triangles the mesh draws,
 * so feet sit on the visible ground.
 */
export class Terrain {
  readonly segments: number;
  readonly size: number;
  readonly step: number;
  readonly heights: Float32Array;

  constructor(
    readonly layout: Layout,
    segments = 190,
  ) {
    this.segments = segments;
    this.size = WORLD.halfSize * 2;
    this.step = this.size / segments;
    const n = segments + 1;
    this.heights = new Float32Array(n * n);
    for (let iz = 0; iz < n; iz++) {
      for (let ix = 0; ix < n; ix++) {
        const x = -WORLD.halfSize + ix * this.step;
        const z = -WORLD.halfSize + iz * this.step;
        this.heights[iz * n + ix] = shapedHeight(layout, x, z);
      }
    }
  }

  vertex(ix: number, iz: number): number {
    const n = this.segments + 1;
    return this.heights[clamp(iz, 0, this.segments) * n + clamp(ix, 0, this.segments)];
  }

  /**
   * Height of the drawn surface at (x, z). Each grid cell is split into the triangles
   * (00, 01, 10) and (01, 11, 10), matching TerrainView's index buffer.
   */
  heightAt(x: number, z: number): number {
    const gx = clamp((x + WORLD.halfSize) / this.step, 0, this.segments - 1e-6);
    const gz = clamp((z + WORLD.halfSize) / this.step, 0, this.segments - 1e-6);
    const ix = Math.floor(gx);
    const iz = Math.floor(gz);
    const fx = gx - ix;
    const fz = gz - iz;
    const h00 = this.vertex(ix, iz);
    const h10 = this.vertex(ix + 1, iz);
    const h01 = this.vertex(ix, iz + 1);
    const h11 = this.vertex(ix + 1, iz + 1);
    if (fx + fz <= 1) return h00 + (h10 - h00) * fx + (h01 - h00) * fz;
    return h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
  }

  /** Steepness at (x, z): 0 flat, 1 very steep. */
  slopeAt(x: number, z: number): number {
    const e = this.step;
    const dx = this.heightAt(x + e, z) - this.heightAt(x - e, z);
    const dz = this.heightAt(x, z + e) - this.heightAt(x, z - e);
    return clamp(Math.hypot(dx, dz) / (2 * e), 0, 1);
  }
}
