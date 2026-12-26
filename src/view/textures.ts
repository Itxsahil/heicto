import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, RepeatWrapping, SRGBColorSpace, UnsignedByteType } from "three";

/**
 * Material textures generated in code at start-up: tileable colour, normal and roughness maps for
 * ground, bark, stone, metal, cloth, leaves and water. Nothing is downloaded, so every texture is
 * original and needs no licence. They're plain pixel arrays (DataTexture), so this also runs in tests.
 */

function hash(ix: number, iy: number, seed: number): number {
  let h = (ix * 374761393 + iy * 668265263 + seed * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

/** Value noise that tiles every `period` cells. */
function tileNoise(x: number, y: number, period: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const m = (v: number) => ((v % period) + period) % period;
  const a = hash(m(ix), m(iy), seed);
  const b = hash(m(ix + 1), m(iy), seed);
  const c = hash(m(ix), m(iy + 1), seed);
  const d = hash(m(ix + 1), m(iy + 1), seed);
  return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
}

/** Tileable fractal noise in 0..1 sampled at u, v in 0..1. */
function fbm(u: number, v: number, base: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let period = base;
  for (let o = 0; o < octaves; o++) {
    sum += tileNoise(u * period, v * period, period, seed + o * 31) * amp;
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return sum / norm;
}

type Field = (u: number, v: number) => number;

function makeTexture(size: number, data: Uint8Array, srgb: boolean): DataTexture {
  const t = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  if (srgb) t.colorSpace = SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

/** Colour map from a height field and a function giving RGB (0..1) and optional alpha for a value. */
function colorMap(size: number, field: Field, color: (h: number, u: number, v: number) => [number, number, number, number?]): DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const [r, g, b, a = 1] = color(field(u, v), u, v);
      const i = (y * size + x) * 4;
      data[i] = Math.max(0, Math.min(255, r * 255));
      data[i + 1] = Math.max(0, Math.min(255, g * 255));
      data[i + 2] = Math.max(0, Math.min(255, b * 255));
      data[i + 3] = Math.max(0, Math.min(255, a * 255));
    }
  }
  return makeTexture(size, data, true);
}

/** Tangent-space normal map from a height field (sobel-style differences, wrapping at the edges). */
function normalMap(size: number, field: Field, strength: number): DataTexture {
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) h[y * size + x] = field(x / size, y / size);
  const at = (x: number, y: number) => h[((y + size) % size) * size + ((x + size) % size)];
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 4;
      data[i] = ((-dx / len) * 0.5 + 0.5) * 255;
      data[i + 1] = ((dy / len) * 0.5 + 0.5) * 255;
      data[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      data[i + 3] = 255;
    }
  }
  return makeTexture(size, data, false);
}

/** Roughness map (green channel is what three.js reads). */
function roughnessMap(size: number, field: Field, lo: number, hi: number): DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = lo + (hi - lo) * field(x / size, y / size);
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = Math.max(0, Math.min(255, r * 255));
      data[i + 3] = 255;
    }
  }
  return makeTexture(size, data, false);
}

export interface MaterialMaps {
  map: DataTexture;
  normalMap: DataTexture;
  roughnessMap?: DataTexture;
}

const cache = new Map<string, MaterialMaps>();
function cached(key: string, make: () => MaterialMaps): MaterialMaps {
  let m = cache.get(key);
  if (!m) cache.set(key, (m = make()));
  return m;
}

/**
 * Ground detail. The colour map is close to white so it multiplies the terrain's per-vertex colours
 * (grass, dirt, rock) without changing their hue: it adds grain, clumps and pebbles.
 */
export function groundMaps(size = 256): MaterialMaps {
  return cached(`ground${size}`, () => {
    const field: Field = (u, v) => {
      const clumps = fbm(u, v, 8, 5, 11);
      const grain = fbm(u, v, 64, 2, 12);
      const pebbles = Math.max(0, fbm(u, v, 24, 2, 13) - 0.62) * 3;
      return clumps * 0.55 + grain * 0.3 + pebbles * 0.4;
    };
    return {
      map: colorMap(size, field, (h) => {
        const k = 0.72 + h * 0.42;
        return [k, k * 0.99, k * 0.96];
      }),
      normalMap: normalMap(size, field, 3.5),
      roughnessMap: roughnessMap(size, field, 0.85, 1),
    };
  });
}

/** Tree bark: long vertical ridges with cracks between them. */
export function barkMaps(size = 256): MaterialMaps {
  return cached(`bark${size}`, () => {
    const field: Field = (u, v) => {
      const ridges = fbm(u * 6, v * 0.6, 4, 4, 21);
      const cracks = Math.abs(Math.sin((u * 18 + fbm(u, v, 4, 3, 22) * 2.5) * Math.PI));
      return ridges * 0.6 + Math.pow(cracks, 0.35) * 0.4;
    };
    return {
      map: colorMap(size, field, (h) => [0.2 + h * 0.2, 0.14 + h * 0.13, 0.09 + h * 0.08]),
      normalMap: normalMap(size, field, 5),
      roughnessMap: roughnessMap(size, field, 0.8, 1),
    };
  });
}

/** Weathered stone blocks with mortar lines, lichen and chips. */
export function stoneMaps(size = 256): MaterialMaps {
  return cached(`stone${size}`, () => {
    const rows = 4;
    const field: Field = (u, v) => {
      const row = Math.floor(v * rows);
      const offset = (row % 2) * 0.5;
      const bu = (u * 2 + offset) % 1;
      const bv = (v * rows) % 1;
      const edge = Math.min(bu, 1 - bu, bv * 0.5, (1 - bv) * 0.5) * 8;
      const mortar = Math.min(1, edge);
      const surface = fbm(u, v, 8, 5, 31);
      return mortar * (0.55 + surface * 0.45);
    };
    return {
      map: colorMap(size, field, (h, u, v) => {
        const lichen = Math.max(0, fbm(u, v, 6, 3, 33) - 0.6) * 2.2;
        const base = 0.38 + h * 0.3;
        return [base - lichen * 0.12, base + lichen * 0.06, base * 0.95 - lichen * 0.1];
      }),
      normalMap: normalMap(size, field, 6),
      roughnessMap: roughnessMap(size, field, 0.95, 0.75),
    };
  });
}

/** Rough natural rock. */
export function rockMaps(size = 256): MaterialMaps {
  return cached(`rock${size}`, () => {
    const field: Field = (u, v) => {
      const big = fbm(u, v, 4, 5, 41);
      const strata = Math.sin((v * 10 + big * 3) * Math.PI) * 0.5 + 0.5;
      return big * 0.7 + strata * 0.3;
    };
    return {
      map: colorMap(size, field, (h, u, v) => {
        const moss = Math.max(0, fbm(u, v, 5, 3, 43) - 0.55) * 2;
        const k = 0.36 + h * 0.3;
        return [k * 0.97 - moss * 0.1, k + moss * 0.08, k * 0.92 - moss * 0.12];
      }),
      normalMap: normalMap(size, field, 7),
      roughnessMap: roughnessMap(size, field, 0.8, 1),
    };
  });
}

/** Worn steel: fine brushed lines and scratches. Mostly drives roughness; the colour stays light. */
export function metalMaps(size = 256): MaterialMaps {
  return cached(`metal${size}`, () => {
    const field: Field = (u, v) => {
      const brushed = fbm(u * 0.3, v * 12, 8, 3, 51);
      const scratches = Math.max(0, tileNoise(u * 40, v * 3, 40, 52) - 0.85) * 5;
      const dents = fbm(u, v, 6, 3, 53);
      return brushed * 0.4 + dents * 0.4 + scratches * 0.3;
    };
    return {
      map: colorMap(size, field, (h) => {
        const k = 0.78 + h * 0.22;
        return [k, k, k];
      }),
      normalMap: normalMap(size, field, 1.5),
      roughnessMap: roughnessMap(size, field, 0.28, 0.7),
    };
  });
}

/** Woven cloth: a fine criss-cross weave with some wear. */
export function clothMaps(size = 256): MaterialMaps {
  return cached(`cloth${size}`, () => {
    const field: Field = (u, v) => {
      const warp = Math.sin(u * 96 * Math.PI) * 0.5 + 0.5;
      const weft = Math.sin(v * 96 * Math.PI) * 0.5 + 0.5;
      const weave = (Math.floor(u * 48) + Math.floor(v * 48)) % 2 === 0 ? warp : weft;
      return weave * 0.6 + fbm(u, v, 8, 3, 61) * 0.4;
    };
    return {
      map: colorMap(size, field, (h) => {
        const k = 0.72 + h * 0.28;
        return [k, k, k];
      }),
      normalMap: normalMap(size, field, 2),
    };
  });
}

/** Leather: pebbled grain. */
export function leatherMaps(size = 256): MaterialMaps {
  return cached(`leather${size}`, () => {
    const field: Field = (u, v) => fbm(u, v, 32, 3, 71) * 0.7 + fbm(u, v, 4, 3, 72) * 0.3;
    return {
      map: colorMap(size, field, (h) => {
        const k = 0.7 + h * 0.3;
        return [k, k, k];
      }),
      normalMap: normalMap(size, field, 3),
      roughnessMap: roughnessMap(size, field, 0.55, 0.85),
    };
  });
}

/** Skin: very soft blotching so faces and hands aren't flat plastic. */
export function skinMaps(size = 128): MaterialMaps {
  return cached(`skin${size}`, () => {
    const field: Field = (u, v) => fbm(u, v, 8, 4, 81);
    return {
      map: colorMap(size, field, (h) => {
        const k = 0.85 + h * 0.15;
        return [k, k * 0.97, k * 0.95];
      }),
      normalMap: normalMap(size, field, 1.2),
    };
  });
}

/**
 * A cluster of leaves on a transparent background, for leaf cards on broadleaf trees.
 * Alpha cuts out the leaf shapes.
 */
export function leafMaps(size = 256): MaterialMaps {
  return cached(`leaf${size}`, () => {
    // Scatter leaf ellipses; remember the nearest leaf's shading for each pixel.
    const leaves: { x: number; y: number; a: number; r: number; tone: number }[] = [];
    let s = 1;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 140; i++) {
      const ang = rnd() * Math.PI * 2;
      const dist = Math.sqrt(rnd()) * 0.42;
      leaves.push({ x: 0.5 + Math.cos(ang) * dist, y: 0.5 + Math.sin(ang) * dist, a: rnd() * Math.PI, r: 0.035 + rnd() * 0.03, tone: rnd() });
    }
    const data = new Uint8Array(size * size * 4);
    const nData = new Uint8Array(size * size * 4);
    for (let py = 0; py < size; py++) {
      for (let px = 0; px < size; px++) {
        const u = px / size;
        const v = py / size;
        let hit = -1;
        let along = 0;
        for (let i = leaves.length - 1; i >= 0; i--) {
          const l = leaves[i];
          const dx = u - l.x;
          const dy = v - l.y;
          const ca = Math.cos(l.a);
          const sa = Math.sin(l.a);
          const lx = dx * ca + dy * sa;
          const ly = -dx * sa + dy * ca;
          // Pointed ellipse.
          const w = l.r * 0.45 * (1 - Math.abs(lx) / (l.r * 1.6));
          if (Math.abs(lx) < l.r * 1.6 && Math.abs(ly) < w) {
            hit = i;
            along = ly / Math.max(w, 1e-4);
            break;
          }
        }
        const i4 = (py * size + px) * 4;
        if (hit >= 0) {
          const l = leaves[hit];
          const vein = Math.abs(along) < 0.12 ? 0.85 : 1;
          const k = (0.55 + l.tone * 0.45) * vein;
          data[i4] = 70 * k;
          data[i4 + 1] = 105 * k;
          data[i4 + 2] = 42 * k;
          data[i4 + 3] = 255;
          nData[i4] = 128 + along * 60;
          nData[i4 + 1] = 128;
          nData[i4 + 2] = 230;
        } else {
          data[i4] = 60;
          data[i4 + 1] = 90;
          data[i4 + 2] = 40;
          data[i4 + 3] = 0;
          nData[i4] = 128;
          nData[i4 + 1] = 128;
          nData[i4 + 2] = 255;
        }
        nData[i4 + 3] = 255;
      }
    }
    return { map: makeTexture(size, data, true), normalMap: makeTexture(size, nData, false) };
  });
}

/** Rippling water surface normals, scrolled over time to animate the lake. */
export function waterNormals(size = 256): DataTexture {
  return cached(`water${size}`, () => {
    const field: Field = (u, v) => fbm(u, v, 6, 4, 91) * 0.6 + fbm(u + 0.3, v, 16, 3, 92) * 0.4;
    const n = normalMap(size, field, 2.5);
    return { map: n, normalMap: n };
  }).normalMap;
}
