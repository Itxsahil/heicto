import { BufferAttribute, BufferGeometry, CylinderGeometry, IcosahedronGeometry, PlaneGeometry, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { fbm } from "../core/math";

/** Shapes for the vegetation and rocks, built in code. */

function scaleUv(g: BufferGeometry, su: number, sv: number): BufferGeometry {
  const uv = g.getAttribute("uv") as BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  return g;
}

/** A trunk that flares at the root, with three branches reaching into the canopy. */
export function treeTrunkGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const trunk = new CylinderGeometry(0.2, 0.34, 4.6, 10, 4).translate(0, 2.3, 0);
  // Root flare: widen the bottom ring a little unevenly.
  const pos = trunk.getAttribute("position") as BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < 0.6) {
      const k = 1 + (0.6 - y) * 0.6 * (1 + 0.3 * Math.sin(Math.atan2(pos.getZ(i), pos.getX(i)) * 5));
      pos.setX(i, pos.getX(i) * k);
      pos.setZ(i, pos.getZ(i) * k);
    }
  }
  parts.push(scaleUv(trunk, 2, 3));
  const branch = (angle: number, tilt: number, y: number, len: number) => {
    const b = new CylinderGeometry(0.06, 0.12, len, 6).translate(0, len / 2, 0);
    b.rotateZ(tilt);
    b.rotateY(angle);
    b.translate(0, y, 0);
    parts.push(scaleUv(b, 1, 1.5));
  };
  branch(0.3, 0.75, 3.4, 2.2);
  branch(2.4, 0.65, 3.9, 2.0);
  branch(4.4, 0.8, 3.1, 2.1);
  const merged = mergeGeometries(parts.map((p) => p.toNonIndexed()));
  merged.computeVertexNormals();
  return merged;
}

/**
 * Broadleaf canopy as leaf cards: textured quads scattered through an ellipsoid. Their normals point
 * out from the canopy's centre, which makes the crown light like one soft, rounded mass.
 */
export function leafCanopyGeometry(rng: () => number, cards = 30): BufferGeometry {
  const center = new Vector3(0, 5.7, 0);
  const parts: BufferGeometry[] = [];
  for (let i = 0; i < cards; i++) {
    const size = 2.0 + rng() * 1.2;
    const q = new PlaneGeometry(size, size);
    q.rotateX((rng() - 0.5) * Math.PI);
    q.rotateY(rng() * Math.PI * 2);
    q.rotateZ((rng() - 0.5) * 0.8);
    const theta = rng() * Math.PI * 2;
    const phi = Math.acos(rng() * 2 - 1);
    const r = Math.cbrt(rng());
    q.translate(Math.sin(phi) * Math.cos(theta) * 2.4 * r, Math.cos(phi) * 1.7 * r, Math.sin(phi) * Math.sin(theta) * 2.4 * r);
    q.translate(center.x, center.y, center.z);
    parts.push(q.toNonIndexed());
  }
  const g = mergeGeometries(parts);
  setRadialNormals(g, center);
  return g;
}

/** A conifer: layered skirts of needle cards drooping around the trunk, smaller toward the top. */
export function pineGeometry(rng: () => number): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const layers = 6;
  for (let l = 0; l < layers; l++) {
    const t = l / (layers - 1);
    const radius = 2.4 * (1 - t) + 0.5;
    const y = 2.4 + t * 5.6;
    const count = 9 - Math.floor(t * 4);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + rng() * 0.4 + l;
      const q = new PlaneGeometry(radius * 1.1, radius * 1.3);
      q.translate(0, -radius * 0.65, 0);
      // Hang the card outward and droop it downward from the trunk.
      q.rotateX(-1.1 - rng() * 0.2);
      q.rotateY(a);
      q.translate(0, y + radius * 0.35, 0);
      parts.push(q.toNonIndexed());
    }
  }
  const top = new PlaneGeometry(0.9, 1.6).translate(0, 8.6, 0);
  parts.push(top.toNonIndexed(), top.clone().rotateY(Math.PI / 2).toNonIndexed());
  const g = mergeGeometries(parts);
  setRadialNormals(g, new Vector3(0, 4.5, 0));
  return g;
}

function setRadialNormals(g: BufferGeometry, center: Vector3): void {
  const pos = g.getAttribute("position") as BufferAttribute;
  const normals = new Float32Array(pos.count * 3);
  const v = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.set(pos.getX(i) - center.x, (pos.getY(i) - center.y) * 0.7 + 0.4, pos.getZ(i) - center.z).normalize();
    normals[i * 3] = v.x;
    normals[i * 3 + 1] = v.y;
    normals[i * 3 + 2] = v.z;
  }
  g.setAttribute("normal", new BufferAttribute(normals, 3));
}

/** A lumpy boulder: a sphere pushed in and out by noise, flattened at the base. */
export function rockGeometry(seed = 3): BufferGeometry {
  const g = new IcosahedronGeometry(0.9, 3);
  const pos = g.getAttribute("position") as BufferAttribute;
  const v = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.set(pos.getX(i), pos.getY(i), pos.getZ(i));
    const n = fbm(v.x * 1.6 + seed, v.z * 1.6 + v.y * 1.3, 4, seed);
    const len = 0.9 * (1 + n * 0.35);
    v.normalize().multiplyScalar(len);
    if (v.y < -0.25) v.y = -0.25 + (v.y + 0.25) * 0.2;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return scaleUv(g, 2, 2);
}

/** Three curved grass blades with a dark root and a light tip (vertex colours). */
export function grassClumpGeometry(): BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const segs = 4;
  const blades = [
    { a: 0, lean: 0.18, h: 0.6, w: 0.07 },
    { a: 2.1, lean: 0.25, h: 0.48, w: 0.06 },
    { a: 4.2, lean: 0.12, h: 0.7, w: 0.065 },
  ];
  for (const b of blades) {
    const start = positions.length / 3;
    const ca = Math.cos(b.a);
    const sa = Math.sin(b.a);
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const y = t * b.h;
      const forward = t * t * b.lean;
      const w = b.w * (1 - t * 0.9);
      for (const side of [-1, 1]) {
        const lx = side * w;
        const lz = forward;
        positions.push(lx * ca + lz * sa, y, -lx * sa + lz * ca);
        const k = 0.35 + t * 0.75;
        colors.push(0.32 * k, 0.48 * k, 0.2 * k);
        normals.push(sa * 0.3, 0.9, ca * 0.3);
      }
    }
    for (let s = 0; s < segs; s++) {
      const i = start + s * 2;
      indices.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  g.setAttribute("color", new BufferAttribute(new Float32Array(colors), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(normals), 3));
  g.setIndex(indices);
  return g;
}
