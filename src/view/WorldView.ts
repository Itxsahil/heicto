import {
  AdditiveBlending,
  NormalBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  DodecahedronGeometry,
  DoubleSide,
  FogExp2,
  Group,
  HemisphereLight,
  InstancedMesh,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  PointLight,
  Points,
  PointsMaterial,
  Quaternion,
  RingGeometry,
  Scene,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
} from "three";
import { Sky } from "three/examples/jsm/objects/Sky.js";
import type { Game } from "../core/Game";
import { clamp, fbm, makeRng, smoothstep } from "../core/math";
import { grassClumpGeometry, leafCanopyGeometry, pineGeometry, rockGeometry, treeTrunkGeometry } from "./geometry";
import { barkMaps, groundMaps, leafMaps, rockMaps, stoneMaps, waterNormals } from "./textures";
import { WORLD, type Layout } from "../world/layout";
import { distToPath } from "../world/Terrain";
import type { GraphicsSettings } from "../app/settings";
import type { BossSpec } from "../ai/bosses";

export type Theme = BossSpec["arena"];

/** Direction toward the sun (or the moon, at night). */
function sunDir(theme: Theme): Vector3 {
  return new Vector3().setFromSphericalCoords(1, MathUtils.degToRad(90 - theme.sunElevation), MathUtils.degToRad(215));
}

/** The light source used for shading: at night the moon stands higher than the sunken sun. */
function lightDir(theme: Theme): Vector3 {
  return new Vector3().setFromSphericalCoords(1, MathUtils.degToRad(90 - (theme.sunElevation < 0 ? 28 : Math.max(8, theme.sunElevation))), MathUtils.degToRad(theme.sunElevation < 0 ? 140 : 215));
}

/** Each depth's sky. Also rendered once into an environment map so metal, water and skin reflect it. */
export function makeSky(theme: Theme): Sky {
  const sky = new Sky();
  sky.scale.setScalar(4000);
  const u = sky.material.uniforms;
  u.turbidity.value = theme.turbidity;
  u.rayleigh.value = theme.sunElevation < 0 ? 0.6 : 2.2;
  u.mieCoefficient.value = 0.006;
  u.mieDirectionalG.value = 0.86;
  u.sunPosition.value.copy(sunDir(theme)).multiplyScalar(1000);
  return sky;
}

/** Everything static or ambient in the world: ground, sky, forest, ruins, water, fire, fog gate. */
export class WorldView {
  readonly sun: DirectionalLight;
  hemi!: HemisphereLight;
  private sanctuaryFlame: Mesh;
  private sanctuaryLight: PointLight;
  private embers: Points;
  private fireflies: Points;
  private fogGate: Mesh;
  private satchel: Group;
  private remnant: Group;
  private braziers: { id: string; flame: Mesh; light: PointLight; glow: Mesh }[] = [];
  private motes: Mesh[] = [];
  private moteGeo = new SphereGeometry(0.22, 12, 8);
  private moteMat = new MeshBasicMaterial({ color: 0xff8a7a, transparent: true, opacity: 0.9, blending: AdditiveBlending, depthWrite: false });
  private springGlow!: Mesh;
  private rift!: Group;
  private stompRing: Mesh;
  private lockMarker: Mesh;
  private runeMaterials: MeshStandardMaterial[] = [];
  private time = 0;
  private readonly L: Layout;
  private readonly theme: Theme;
  private readonly lightDir: Vector3;
  private arenaParticles: Points | null = null;

  constructor(
    private scene: Scene,
    private game: Game,
    gfx: GraphicsSettings,
  ) {
    this.L = game.layout;
    this.theme = game.bossSpec.arena;
    const night = this.theme.sunElevation < 0;
    this.lightDir = lightDir(this.theme);
    const fog = new Color(this.theme.fog);
    scene.fog = new FogExp2(fog, night ? 0.013 : 0.0105);
    scene.background = fog.clone();

    scene.add(makeSky(this.theme));

    this.hemi = new HemisphereLight(night ? 0x5a6a90 : 0xa9b8d8, 0x2b2620, night ? 0.8 : 1.1);
    scene.add(this.hemi);
    this.sun = new DirectionalLight(night ? 0x9fb4ff : this.theme.sunElevation < 5 ? 0xffb080 : 0xffcf9e, night ? 1.2 : 2.6);
    this.sun.position.copy(this.lightDir).multiplyScalar(80);
    this.sun.castShadow = gfx.shadows > 0;
    if (gfx.shadows > 0) {
      this.sun.shadow.mapSize.set(gfx.shadows, gfx.shadows);
      const c = this.sun.shadow.camera;
      c.left = -40;
      c.right = 40;
      c.top = 40;
      c.bottom = -40;
      c.near = 1;
      c.far = 220;
      this.sun.shadow.bias = -0.0006;
      this.sun.shadow.normalBias = 0.04;
    }
    scene.add(this.sun, this.sun.target);

    scene.add(this.buildTerrain());
    scene.add(this.buildWater());
    this.buildProps(gfx);
    if (gfx.grass > 0) scene.add(this.buildGrass(gfx.grass));
    this.buildChapel();
    this.buildArena();
    this.buildLoreStones();
    this.buildArenaTouches();

    const sanct = this.buildSanctuary();
    this.sanctuaryFlame = sanct.flame;
    this.sanctuaryLight = sanct.light;
    this.embers = sanct.embers;

    this.fireflies = this.buildFireflies();
    this.fogGate = this.buildFogGate();
    this.satchel = this.buildSatchel();
    this.remnant = this.buildRemnant();
    this.buildBraziers();
    this.buildSpring();
    this.buildRift();

    this.stompRing = new Mesh(
      new RingGeometry(0.85, 1, 48),
      new MeshBasicMaterial({ color: 0xff3a1a, transparent: true, opacity: 0, side: DoubleSide, depthWrite: false, blending: AdditiveBlending }),
    );
    this.stompRing.rotation.x = -Math.PI / 2;
    scene.add(this.stompRing);

    this.lockMarker = new Mesh(
      new TorusGeometry(0.16, 0.025, 6, 20),
      new MeshBasicMaterial({ color: 0xfff0c8, transparent: true, opacity: 0.9, depthTest: false }),
    );
    this.lockMarker.renderOrder = 10;
    scene.add(this.lockMarker);
  }

  // ------------------------------------------------------------ builders

  private buildTerrain(): Mesh {
    const t = this.game.terrain;
    const n = t.segments + 1;
    const positions = new Float32Array(n * n * 3);
    const colors = new Float32Array(n * n * 3);
    const uvs = new Float32Array(n * n * 2);
    const grass = new Color(0x55663a);
    const grassDry = new Color(0x7a7448);
    const grassDark = new Color(0x34482a);
    const dirt = new Color(0x6b5843);
    const rock = new Color(0x6f6b66);
    const snow = new Color(0xc9ccd4);
    const stone = new Color(0x807b72);
    const sand = new Color(0x8f8160);
    const c = new Color();
    const L = this.L;
    for (let iz = 0; iz < n; iz++) {
      for (let ix = 0; ix < n; ix++) {
        const i = iz * n + ix;
        const x = -WORLD.halfSize + ix * t.step;
        const z = -WORLD.halfSize + iz * t.step;
        const h = t.heights[i];
        positions[i * 3] = x;
        positions[i * 3 + 1] = h;
        positions[i * 3 + 2] = z;
        // World-space UVs so ground detail tiles every few metres everywhere.
        uvs[i * 2] = x / 5;
        uvs[i * 2 + 1] = z / 5;
        const slope = t.slopeAt(x, z);
        // Large patches of lush and dry grass, so the ground isn't one flat green.
        const patch = fbm(x * 0.03, z * 0.03, 3, L.seed % 997);
        c.copy(grass).lerp(grassDry, smoothstep(0.1, 0.6, patch)).lerp(grassDark, smoothstep(-0.2, -0.6, patch));
        const path = 1 - smoothstep(1.8, 4.5, distToPath(L.path, x, z));
        c.lerp(dirt, path * 0.9);
        if (h < WORLD.waterLevel + 0.6) c.lerp(sand, 0.75);
        c.lerp(rock, smoothstep(0.32, 0.65, slope));
        c.lerp(snow, smoothstep(24, 36, h));
        const arena = 1 - smoothstep(L.arena.radius - 0.5, L.arena.radius + 1.5, Math.hypot(x - L.arena.x, z - L.arena.z));
        c.lerp(stone, arena);
        colors[i * 3] = c.r;
        colors[i * 3 + 1] = c.g;
        colors[i * 3 + 2] = c.b;
      }
    }
    // Two triangles per cell, (00, 01, 10) and (01, 11, 10): the same split Terrain.heightAt uses.
    const indices = new Uint32Array(t.segments * t.segments * 6);
    let k = 0;
    for (let iz = 0; iz < t.segments; iz++) {
      for (let ix = 0; ix < t.segments; ix++) {
        const a = iz * n + ix;
        const b = a + 1;
        const cIdx = a + n;
        const d = cIdx + 1;
        indices[k++] = a;
        indices[k++] = cIdx;
        indices[k++] = b;
        indices[k++] = cIdx;
        indices[k++] = d;
        indices[k++] = b;
      }
    }
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(positions, 3));
    geo.setAttribute("color", new BufferAttribute(colors, 3));
    geo.setAttribute("uv", new BufferAttribute(uvs, 2));
    geo.setIndex(new BufferAttribute(indices, 1));
    geo.computeVertexNormals();
    const ground = groundMaps();
    const mesh = new Mesh(
      geo,
      new MeshStandardMaterial({
        vertexColors: true,
        map: ground.map,
        normalMap: ground.normalMap,
        normalScale: new Vector2(1.1, 1.1),
        roughnessMap: ground.roughnessMap,
        roughness: 1,
      }),
    );
    mesh.receiveShadow = true;
    return mesh;
  }

  private water: Mesh | null = null;

  private buildWater(): Mesh {
    const normals = waterNormals();
    const water = new Mesh(
      new CircleGeometry(this.L.lake.radius + 10, 64),
      new MeshPhysicalMaterial({
        color: 0x1d4652,
        roughness: 0.05,
        metalness: 0.1,
        transparent: true,
        opacity: 0.88,
        normalMap: normals,
        normalScale: new Vector2(0.35, 0.35),
        clearcoat: 1,
        clearcoatRoughness: 0.1,
      }),
    );
    water.rotation.x = -Math.PI / 2;
    water.position.set(this.L.lake.x, WORLD.waterLevel, this.L.lake.z);
    water.receiveShadow = true;
    this.water = water;
    return water;
  }

  private buildProps(gfx: GraphicsSettings): void {
    const props = this.game.props;
    const dummy = new Object3D();
    const trees = props.filter((p) => p.kind === "tree");
    const pines = props.filter((p) => p.kind === "pine");
    const rocks = props.filter((p) => p.kind === "rock");
    const rng = makeRng(9 + (this.L.seed % 1000));

    const bark = barkMaps();
    const trunkMat = new MeshStandardMaterial({ color: 0xffffff, map: bark.map, normalMap: bark.normalMap, roughnessMap: bark.roughnessMap, roughness: 1 });
    const leaves = leafMaps();
    const leafMat = new MeshStandardMaterial({ color: 0xffffff, map: leaves.map, normalMap: leaves.normalMap, alphaTest: 0.5, side: DoubleSide, roughness: 0.85 });
    const needleMat = new MeshStandardMaterial({ color: 0xffffff, map: leaves.map, alphaTest: 0.45, side: DoubleSide, roughness: 0.9 });
    const rockTex = rockMaps();
    const rockMat = new MeshStandardMaterial({ color: 0xffffff, map: rockTex.map, normalMap: rockTex.normalMap, roughnessMap: rockTex.roughnessMap, roughness: 1 });
    this.windMaterials.push(this.addWind(leafMat, 0.18), this.addWind(needleMat, 0.1));

    const instanced = (geo: BufferGeometry, mat: MeshStandardMaterial, count: number, shadows = true) => {
      const m = new InstancedMesh(geo, mat, Math.max(1, count));
      m.castShadow = shadows && gfx.shadows > 0;
      m.receiveShadow = true;
      m.count = count;
      this.scene.add(m);
      return m;
    };

    const trunks = instanced(treeTrunkGeometry(), trunkMat, trees.length);
    const crowns = instanced(leafCanopyGeometry(rng), leafMat, trees.length);
    const pineTrunks = instanced(new CylinderGeometry(0.16, 0.32, 8, 8, 1).translate(0, 4, 0), trunkMat, pines.length);
    const pineNeedles = instanced(pineGeometry(rng), needleMat, pines.length);
    const rockMesh = instanced(rockGeometry(), rockMat, rocks.length);

    const leafA = new Color(0.95, 1, 0.9);
    const leafB = new Color(1.15, 1.05, 0.75);
    const pineTint = new Color(0.55, 0.75, 0.62);
    const c = new Color();
    trees.forEach((p, i) => {
      dummy.position.set(p.x, p.y - 0.2, p.z);
      dummy.rotation.set(0, p.rotation, 0);
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      crowns.setMatrixAt(i, dummy.matrix);
      c.copy(leafA).lerp(leafB, rng());
      crowns.setColorAt(i, c);
    });
    pines.forEach((p, i) => {
      dummy.position.set(p.x, p.y - 0.2, p.z);
      dummy.rotation.set(0, p.rotation, 0);
      dummy.scale.set(p.scale, p.scale * 1.15, p.scale);
      dummy.updateMatrix();
      pineTrunks.setMatrixAt(i, dummy.matrix);
      pineNeedles.setMatrixAt(i, dummy.matrix);
      c.copy(pineTint).offsetHSL(rng() * 0.03, 0, rng() * 0.06 - 0.03);
      pineNeedles.setColorAt(i, c);
    });
    rocks.forEach((p, i) => {
      dummy.position.set(p.x, p.y + 0.05 * p.scale, p.z);
      dummy.rotation.set(rng() * 0.5, p.rotation, rng() * 0.5);
      dummy.scale.set(p.scale * 1.2, p.scale * 0.75, p.scale);
      dummy.updateMatrix();
      rockMesh.setMatrixAt(i, dummy.matrix);
    });
    for (const m of [trunks, crowns, pineTrunks, pineNeedles, rockMesh]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }

    // Pillars are few, so plain meshes are fine.
    const stone = stoneMaps();
    const stoneMat = new MeshStandardMaterial({ color: 0xd8d2c6, map: stone.map, normalMap: stone.normalMap, roughnessMap: stone.roughnessMap, roughness: 1 });
    for (const p of props) {
      if (p.kind !== "pillar" && p.kind !== "brokenPillar") continue;
      const height = (p.kind === "brokenPillar" ? 1.6 + rng() * 1.4 : 5.5) * p.scale;
      const g = new Group();
      const shaft = new Mesh(new CylinderGeometry(0.55 * p.scale, 0.62 * p.scale, height, 16, 4), stoneMat);
      shaft.position.y = height / 2;
      const base = new Mesh(new BoxGeometry(1.5 * p.scale, 0.45, 1.5 * p.scale), stoneMat);
      base.position.y = 0.22;
      const plinth = new Mesh(new CylinderGeometry(0.75 * p.scale, 0.8 * p.scale, 0.25, 16), stoneMat);
      plinth.position.y = 0.55;
      g.add(shaft, base, plinth);
      if (p.kind === "pillar") {
        const cap = new Mesh(new BoxGeometry(1.45 * p.scale, 0.4, 1.45 * p.scale), stoneMat);
        cap.position.y = height + 0.2;
        const echinus = new Mesh(new CylinderGeometry(0.75 * p.scale, 0.55 * p.scale, 0.3, 16), stoneMat);
        echinus.position.y = height - 0.05;
        g.add(cap, echinus);
      } else {
        shaft.rotation.z = (rng() - 0.5) * 0.15;
        // Rubble at the foot of a broken pillar.
        for (let r = 0; r < 3; r++) {
          const chunk = new Mesh(new DodecahedronGeometry(0.3 + rng() * 0.3, 0), stoneMat);
          chunk.position.set((rng() - 0.5) * 2.4, 0.2, (rng() - 0.5) * 2.4);
          chunk.rotation.set(rng() * 3, rng() * 3, rng() * 3);
          g.add(chunk);
        }
      }
      g.position.set(p.x, p.y - 0.15, p.z);
      g.traverse((o) => {
        o.castShadow = gfx.shadows > 0;
        o.receiveShadow = true;
      });
      this.scene.add(g);
    }
  }

  private windMaterials: { uniforms: { uTime: { value: number } } }[] = [];

  /** Bend a material's vertices with the wind: more at the top, phase-shifted by where each instance stands. */
  private addWind(mat: MeshStandardMaterial, strength: number): { uniforms: { uTime: { value: number } } } {
    const holder = { uniforms: { uTime: { value: 0 } } };
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = holder.uniforms.uTime;
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nuniform float uTime;")
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          #ifdef USE_INSTANCING
            vec3 ip = vec3(instanceMatrix[3]);
          #else
            vec3 ip = vec3(0.0);
          #endif
          float bend = max(position.y, 0.0);
          bend = bend * bend * ${strength.toFixed(3)} * 0.02;
          transformed.x += sin(uTime * 1.3 + ip.x * 0.21 + ip.z * 0.13) * bend;
          transformed.z += cos(uTime * 1.1 + ip.z * 0.19) * bend * 0.7;`,
        );
    };
    return holder;
  }

  private buildGrass(count: number): InstancedMesh {
    const t = this.game.terrain;
    // A clump of three curved blades, coloured dark at the root and light at the tip.
    const geo = grassClumpGeometry();
    const mat = new MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.9, side: DoubleSide });
    this.windMaterials.push(this.addWind(mat, 7));
    const mesh = new InstancedMesh(geo, mat, count);
    const dummy = new Object3D();
    const rng = makeRng(77 + (this.L.seed % 1000));
    const c = new Color();
    let placed = 0;
    for (let tries = 0; placed < count && tries < count * 6; tries++) {
      // Denser near the path, where the player spends most time.
      const base = this.L.path[Math.floor(rng() * this.L.path.length)];
      const spread = rng() < 0.6 ? 30 : 110;
      const near = spread < 50;
      const x = (near ? base.x : 0) + (rng() * 2 - 1) * spread;
      const z = (near ? base.z : 0) + (rng() * 2 - 1) * spread;
      if (distToPath(this.L.path, x, z) < 2.2) continue;
      if (Math.hypot(x - this.L.arena.x, z - this.L.arena.z) < this.L.arena.radius + 1) continue;
      if (Math.hypot(x - this.L.lake.x, z - this.L.lake.z) < this.L.lake.radius) continue;
      if (Math.hypot(x, z) > WORLD.playRadius) continue;
      if (t.slopeAt(x, z) > 0.45) continue;
      dummy.position.set(x, t.heightAt(x, z) - 0.02, z);
      dummy.rotation.set((rng() - 0.5) * 0.25, rng() * 6.28, (rng() - 0.5) * 0.25);
      const sc = 0.7 + rng() * 0.8;
      dummy.scale.set(sc, sc * (0.7 + rng() * 0.7), sc);
      dummy.updateMatrix();
      mesh.setMatrixAt(placed, dummy.matrix);
      c.setHSL(0.2 + rng() * 0.07, 0.35 + rng() * 0.2, 0.8 + rng() * 0.25);
      mesh.setColorAt(placed, c);
      placed++;
    }
    mesh.count = placed;
    mesh.receiveShadow = true;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    return mesh;
  }

  private buildSanctuary(): { flame: Mesh; light: PointLight; embers: Points } {
    const t = this.game.terrain;
    const g = new Group();
    const y = t.heightAt(this.L.sanctuary.x, this.L.sanctuary.z);
    g.position.set(this.L.sanctuary.x, y, this.L.sanctuary.z);
    const stone = this.stoneMaterial(0x8d877c);
    const floor = new Mesh(new CylinderGeometry(4.2, 4.6, 0.3, 12), stone);
    floor.position.y = 0.05;
    floor.receiveShadow = true;
    g.add(floor);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + 0.3;
      const h = 1.6 + (i % 3) * 0.5;
      const s = new Mesh(new BoxGeometry(0.6, h, 0.35), stone);
      s.position.set(Math.cos(a) * 5.4, h / 2, Math.sin(a) * 5.4);
      s.rotation.y = -a;
      s.castShadow = true;
      g.add(s);
    }
    const bowl = new Mesh(new CylinderGeometry(0.75, 0.4, 0.6, 8), new MeshStandardMaterial({ color: 0x3a3430, roughness: 0.7, metalness: 0.5, flatShading: true }));
    bowl.position.y = 0.6;
    const stand = new Mesh(new CylinderGeometry(0.22, 0.35, 0.5, 6), stone);
    stand.position.y = 0.25;
    g.add(bowl, stand);

    const flame = new Mesh(new ConeGeometry(0.35, 1.1, 7, 1, true), new MeshBasicMaterial({ color: 0xff9a40, transparent: true, opacity: 0.9, blending: AdditiveBlending, depthWrite: false }));
    flame.position.y = 1.35;
    g.add(flame);
    const light = new PointLight(0xff9a50, 0, 22, 1.6);
    light.position.y = 1.8;
    g.add(light);

    const count = 60;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 0.8;
      pos[i * 3 + 1] = 1 + Math.random() * 3;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 0.8;
    }
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(pos, 3));
    const embers = new Points(geo, new PointsMaterial({ color: 0xffb060, size: 0.09, transparent: true, opacity: 0.9, blending: AdditiveBlending, depthWrite: false }));
    g.add(embers);
    this.scene.add(g);
    return { flame, light, embers };
  }

  private buildChapel(): void {
    const t = this.game.terrain;
    const y = t.heightAt(this.L.chapel.x, this.L.chapel.z);
    const stone = this.stoneMaterial(0x8a857c);
    const floor = new Mesh(new CylinderGeometry(9.2, 9.6, 0.4, 10), stone);
    floor.position.set(this.L.chapel.x, y, this.L.chapel.z);
    floor.receiveShadow = true;
    const altar = new Mesh(new BoxGeometry(2.4, 1.1, 1.1), stone);
    altar.position.set(this.L.chapel.x - 5.5, y + 0.55, this.L.chapel.z);
    altar.castShadow = true;
    const arch = new Mesh(new TorusGeometry(3.3, 0.45, 5, 10, Math.PI * 0.75), stone);
    arch.position.set(this.L.chapel.x + 1, y + 4.2, this.L.chapel.z - 6);
    arch.rotation.z = 0.25;
    arch.castShadow = true;
    this.scene.add(floor, altar, arch);
  }

  private buildArena(): void {
    const floorMat = this.stoneMaterial(0x6e6a63);
    const floor = new Mesh(new CylinderGeometry(this.L.arena.radius + 0.5, this.L.arena.radius + 1, 0.3, 28), floorMat);
    floor.position.set(this.L.arena.x, this.L.arena.floorHeight - 0.12, this.L.arena.z);
    floor.receiveShadow = true;
    // Rings of broken flagstones.
    const ringMat = this.stoneMaterial(0x57534d);
    for (const r of [6, 12, 18]) {
      const ring = new Mesh(new RingGeometry(r - 0.25, r, 40), ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(this.L.arena.x, this.L.arena.floorHeight + 0.04, this.L.arena.z);
      ring.receiveShadow = true;
      this.scene.add(ring);
    }
    // The empty throne behind the King.
    const throneMat = new MeshStandardMaterial({ color: 0x3e3a36, roughness: 0.7, metalness: 0.3, flatShading: true });
    const throne = new Group();
    const seat = new Mesh(new BoxGeometry(3, 1.2, 2.4), throneMat);
    seat.position.y = 0.6;
    const back = new Mesh(new BoxGeometry(3, 5, 0.6), throneMat);
    back.position.set(0, 2.5, -1.2);
    const steps = new Mesh(new BoxGeometry(5, 0.4, 4), throneMat);
    steps.position.set(0, 0.2, 0.3);
    throne.add(steps, seat, back);
    throne.position.set(this.L.arena.x, this.L.arena.floorHeight, this.L.arena.z - this.L.arena.radius + 2.2);
    throne.traverse((o) => (o.castShadow = true));
    this.scene.add(floor, throne);
  }

  /** Each boss marks its courtyard: banners in its colours and drifting embers, petals or ghost lights. */
  private buildArenaTouches(): void {
    const A = this.L.arena;
    const t = this.game.terrain;
    const bannerMat = new MeshStandardMaterial({ color: this.theme.banner, side: DoubleSide, roughness: 0.9 });
    const cloth = new PlaneGeometry(1.1, 3.2, 1, 6);
    const cp = cloth.getAttribute("position");
    for (let i = 0; i < cp.count; i++) {
      // Torn bottom edge and a slight curl.
      if (cp.getY(i) < -1.5) cp.setY(i, cp.getY(i) + (i % 2) * 0.35);
      cp.setZ(i, Math.sin(cp.getY(i) * 1.5) * 0.06);
    }
    cloth.computeVertexNormals();
    for (const p of this.game.props) {
      if (p.kind !== "pillar" || Math.hypot(p.x - A.x, p.z - A.z) > A.radius + 1) continue;
      const b = new Mesh(cloth, bannerMat);
      const inward = Math.atan2(A.x - p.x, A.z - p.z);
      b.position.set(p.x + Math.sin(inward) * 0.72, p.y + 4.2, p.z + Math.cos(inward) * 0.72);
      b.rotation.y = inward;
      b.castShadow = true;
      this.scene.add(b);
    }
    const count = 160;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * A.radius;
      pos[i * 3] = A.x + Math.cos(a) * r;
      pos[i * 3 + 1] = t.heightAt(A.x, A.z) + Math.random() * 6;
      pos[i * 3 + 2] = A.z + Math.sin(a) * r;
    }
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(pos, 3));
    const kind = this.theme.particles;
    const color = kind === "petals" ? 0xc01a2a : kind === "wisps" ? 0x8ae8ff : 0xffa050;
    this.arenaParticles = new Points(
      geo,
      new PointsMaterial({ color, size: kind === "petals" ? 0.12 : 0.09, transparent: true, opacity: 0.85, blending: kind === "petals" ? NormalBlending : AdditiveBlending, depthWrite: false }),
    );
    this.scene.add(this.arenaParticles);
    const accent = new PointLight(this.theme.accent, 8, 30, 2);
    accent.position.set(A.x, t.heightAt(A.x, A.z) + 6, A.z);
    this.scene.add(accent);
  }

  private buildLoreStones(): void {
    const t = this.game.terrain;
    const stone = this.stoneMaterial(0x6f6c66);
    for (const s of this.L.loreStones) {
      const g = new Group();
      const slab = new Mesh(new BoxGeometry(0.9, 1.9, 0.35), stone);
      slab.position.y = 0.95;
      slab.castShadow = true;
      const runeMat = new MeshStandardMaterial({ color: 0x0, emissive: new Color(0x7fd8ff), emissiveIntensity: 0.8 });
      this.runeMaterials.push(runeMat);
      const rune = new Mesh(new PlaneGeometry(0.5, 1.1), runeMat);
      rune.position.set(0, 1.0, 0.18);
      g.add(slab, rune);
      g.position.set(s.x, t.heightAt(s.x, s.z) - 0.1, s.z);
      // Face the path so the glowing side is seen.
      g.rotation.y = Math.atan2(-s.x, 0) || 0;
      this.scene.add(g);
    }
  }

  private buildFireflies(): Points {
    const count = 220;
    const pos = new Float32Array(count * 3);
    const rng = makeRng(5);
    const t = this.game.terrain;
    for (let i = 0; i < count; i++) {
      const x = (rng() * 2 - 1) * 70;
      const z = -40 + rng() * 100;
      pos[i * 3] = x;
      pos[i * 3 + 1] = t.heightAt(x, z) + 0.6 + rng() * 2.5;
      pos[i * 3 + 2] = z;
    }
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(pos, 3));
    const pts = new Points(geo, new PointsMaterial({ color: 0xd8ff9a, size: 0.12, transparent: true, opacity: 0.8, blending: AdditiveBlending, depthWrite: false }));
    this.scene.add(pts);
    return pts;
  }

  private buildFogGate(): Mesh {
    const gate = new Mesh(
      new PlaneGeometry(9, 6, 1, 1),
      new MeshBasicMaterial({ color: 0xdfe6ff, transparent: true, opacity: 0.35, side: DoubleSide, depthWrite: false, blending: AdditiveBlending }),
    );
    const t = this.game.terrain;
    gate.position.set(this.L.arena.gate.x, t.heightAt(this.L.arena.gate.x, this.L.arena.gate.z) + 3, this.L.arena.gate.z - 2);
    this.scene.add(gate);
    return gate;
  }

  private buildSatchel(): Group {
    const g = new Group();
    const bag = new Mesh(new BoxGeometry(0.5, 0.35, 0.3), new MeshStandardMaterial({ color: 0x5a3e24, roughness: 1, flatShading: true }));
    bag.position.y = 0.18;
    bag.castShadow = true;
    const glint = new Mesh(new SphereGeometry(0.08, 6, 4), new MeshBasicMaterial({ color: 0xfff2b0 }));
    glint.position.y = 0.55;
    g.add(bag, glint);
    const t = this.game.terrain;
    g.position.set(this.L.satchel.x, t.heightAt(this.L.satchel.x, this.L.satchel.z), this.L.satchel.z);
    this.scene.add(g);
    return g;
  }

  private buildBraziers(): void {
    const t = this.game.terrain;
    const iron = new MeshStandardMaterial({ color: 0x2e2a26, roughness: 0.6, metalness: 0.7, flatShading: true });
    const stone = this.stoneMaterial(0x77726a);
    for (const b of this.L.braziers) {
      const g = new Group();
      const base = new Mesh(new CylinderGeometry(0.5, 0.65, 0.35, 8), stone);
      base.position.y = 0.17;
      const stem = new Mesh(new CylinderGeometry(0.1, 0.14, 0.9, 6), iron);
      stem.position.y = 0.8;
      const bowl = new Mesh(new CylinderGeometry(0.55, 0.25, 0.4, 10, 1, true), iron);
      bowl.position.y = 1.4;
      for (const m of [base, stem, bowl]) m.castShadow = true;
      const flame = new Mesh(new ConeGeometry(0.32, 0.9, 7, 1, true), new MeshBasicMaterial({ color: 0xff9a40, transparent: true, opacity: 0.9, blending: AdditiveBlending, depthWrite: false }));
      flame.position.y = 1.9;
      const glow = new Mesh(new SphereGeometry(0.12, 6, 4), new MeshBasicMaterial({ color: 0xff5a20 }));
      glow.position.y = 1.5;
      const light = new PointLight(0xff9a50, 0, 16, 1.6);
      light.position.y = 2.2;
      g.add(base, stem, bowl, flame, glow, light);
      g.position.set(b.x, t.heightAt(b.x, b.z), b.z);
      this.scene.add(g);
      this.braziers.push({ id: b.id, flame, light, glow });
    }
  }

  private buildSpring(): void {
    const t = this.game.terrain;
    const w = this.L.wellspring;
    const y = t.heightAt(w.x, w.z);
    const water = new Mesh(
      new CircleGeometry(w.radius + 0.6, 32),
      new MeshStandardMaterial({ color: 0x3a8a8a, roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.8, emissive: new Color(0x0a3a3a) }),
    );
    water.rotation.x = -Math.PI / 2;
    water.position.set(w.x, y + 0.35, w.z);
    this.springGlow = new Mesh(new CircleGeometry(w.radius * 0.7, 24), new MeshBasicMaterial({ color: 0x7affd8, transparent: true, opacity: 0.25, blending: AdditiveBlending, depthWrite: false }));
    this.springGlow.rotation.x = -Math.PI / 2;
    this.springGlow.position.set(w.x, y + 0.37, w.z);
    const light = new PointLight(0x6affd0, 6, 10, 2);
    light.position.set(w.x, y + 1.2, w.z);
    // A ring of mossy stones around the spring.
    const stone = new MeshStandardMaterial({ color: 0x5e6a58, roughness: 1, flatShading: true });
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      const r = new Mesh(new DodecahedronGeometry(0.35 + (i % 3) * 0.12, 0), stone);
      r.position.set(w.x + Math.cos(a) * (w.radius + 0.7), y + 0.2, w.z + Math.sin(a) * (w.radius + 0.7));
      r.castShadow = true;
      this.scene.add(r);
    }
    this.scene.add(water, this.springGlow, light);
  }

  private buildRift(): void {
    const g = new Group();
    const A = this.L.arena;
    const disc = new Mesh(new CircleGeometry(2.4, 40), new MeshBasicMaterial({ color: 0x120818, transparent: true, opacity: 0.95 }));
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = 0.06;
    const ring = new Mesh(new RingGeometry(2.3, 2.7, 48), new MeshBasicMaterial({ color: 0xb070ff, transparent: true, opacity: 0.8, blending: AdditiveBlending, side: DoubleSide, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.08;
    const beam = new Mesh(new CylinderGeometry(2.4, 2.4, 14, 32, 1, true), new MeshBasicMaterial({ color: 0x9a60ff, transparent: true, opacity: 0.12, blending: AdditiveBlending, side: DoubleSide, depthWrite: false }));
    beam.position.y = 7;
    const light = new PointLight(0xa070ff, 10, 18, 2);
    light.position.y = 2;
    g.add(disc, ring, beam, light);
    g.position.set(A.x, this.game.terrain.heightAt(A.x, A.z), A.z);
    g.visible = false;
    this.rift = g;
    this.scene.add(g);
  }

  private buildRemnant(): Group {
    const g = new Group();
    const orb = new Mesh(new SphereGeometry(0.28, 12, 8), new MeshBasicMaterial({ color: 0xb8ffcf, transparent: true, opacity: 0.85, blending: AdditiveBlending }));
    orb.position.y = 0.6;
    const light = new PointLight(0x8affb0, 3, 8, 2);
    light.position.y = 0.8;
    g.add(orb, light);
    g.visible = false;
    this.scene.add(g);
    return g;
  }

  private stoneMaterial(tint: number): MeshStandardMaterial {
    const m = stoneMaps();
    const c = new Color(tint).multiplyScalar(1.6);
    return new MeshStandardMaterial({ color: c, map: m.map, normalMap: m.normalMap, roughnessMap: m.roughnessMap, roughness: 1 });
  }

  // ------------------------------------------------------------ per frame

  update(dt: number, cameraPos: Vector3): void {
    this.time += dt;
    const g = this.game;
    const tm = this.time;
    for (const w of this.windMaterials) w.uniforms.uTime.value = tm;
    if (this.water) {
      const n = (this.water.material as MeshPhysicalMaterial).normalMap;
      if (n) n.offset.set(tm * 0.012, tm * 0.008);
    }

    // Keep the shadow area centred on the player.
    const p = g.player.position;
    this.sun.target.position.copy(p);
    this.sun.position.copy(p).addScaledVector(this.lightDir, 80);

    // Sanctuary fire: a dim ember until kindled, then a living flame.
    const lit = g.kindled.has(this.L.sanctuary.id);
    const flicker = 0.85 + Math.sin(tm * 13) * 0.08 + Math.sin(tm * 7.3) * 0.07;
    this.sanctuaryFlame.scale.set(lit ? 1 : 0.35, (lit ? 1 : 0.3) * flicker, lit ? 1 : 0.35);
    this.sanctuaryLight.intensity = (lit ? 26 : 4) * flicker;
    this.embers.visible = lit;
    const ep = this.embers.geometry.getAttribute("position") as BufferAttribute;
    for (let i = 0; i < ep.count; i++) {
      let y = ep.getY(i) + dt * (0.6 + (i % 5) * 0.15);
      if (y > 4.5) y = 1.2;
      ep.setY(i, y);
      ep.setX(i, ep.getX(i) + Math.sin(tm * 2 + i) * dt * 0.1);
    }
    ep.needsUpdate = true;

    // Fireflies drift.
    const fp = this.fireflies.geometry.getAttribute("position") as BufferAttribute;
    for (let i = 0; i < fp.count; i++) {
      fp.setX(i, fp.getX(i) + Math.sin(tm * 0.7 + i * 1.7) * dt * 0.3);
      fp.setY(i, fp.getY(i) + Math.cos(tm * 0.9 + i) * dt * 0.15);
    }
    fp.needsUpdate = true;
    (this.fireflies.material as PointsMaterial).opacity = 0.55 + Math.sin(tm * 3) * 0.25;

    for (const m of this.runeMaterials) m.emissiveIntensity = 0.6 + Math.sin(tm * 1.6) * 0.3;

    // Fog gate: faint before the fight, burning bright while it holds you in, gone after victory.
    const gateMat = this.fogGate.material as MeshBasicMaterial;
    this.fogGate.visible = !g.bossDefeated;
    gateMat.color.setHex(g.bossFightActive ? this.theme.accent : 0xdfe6ff);
    gateMat.opacity = (g.bossFightActive ? 0.55 : 0.28) + Math.sin(tm * 2.4) * 0.08;

    this.satchel.visible = !g.lootTaken.has(this.L.satchel.id);
    this.satchel.children[1].position.y = 0.55 + Math.sin(tm * 3) * 0.08;

    // Braziers: dark until lit, then a living flame.
    for (const b of this.braziers) {
      const lit = g.braziersLit.has(b.id);
      const fl = 0.85 + Math.sin(tm * 11 + b.light.id) * 0.1 + Math.sin(tm * 6.1) * 0.05;
      b.flame.visible = lit;
      b.flame.scale.set(1, fl, 1);
      b.light.intensity = lit ? 14 * fl : 0;
      (b.glow.material as MeshBasicMaterial).color.setHex(lit ? 0xffa050 : 0x401808);
    }

    // Life motes: pulsing red-gold orbs that drift up and down.
    while (this.motes.length < g.lifeMotes.length) {
      const m = new Mesh(this.moteGeo, this.moteMat);
      this.scene.add(m);
      this.motes.push(m);
    }
    this.motes.forEach((m, i) => {
      const lm = g.lifeMotes[i];
      m.visible = !!lm;
      if (lm) {
        m.position.set(lm.position.x, lm.position.y + 0.8 + Math.sin(tm * 3 + i) * 0.15, lm.position.z);
        m.scale.setScalar(1 + Math.sin(tm * 6 + i) * 0.15);
      }
    });
    (this.springGlow.material as MeshBasicMaterial).opacity = 0.18 + Math.sin(tm * 1.7) * 0.08;

    if (this.arenaParticles) {
      const ap = this.arenaParticles.geometry.getAttribute("position") as BufferAttribute;
      const A = this.L.arena;
      const floor = A.floorHeight;
      const falling = this.theme.particles === "petals";
      for (let i = 0; i < ap.count; i++) {
        let y = ap.getY(i) + dt * (falling ? -0.5 : 0.35) * (0.6 + (i % 4) * 0.2);
        if (y > floor + 7) y = floor + 0.2;
        if (y < floor) y = floor + 7;
        ap.setY(i, y);
        ap.setX(i, ap.getX(i) + Math.sin(tm * 0.8 + i) * dt * 0.4);
      }
      ap.needsUpdate = true;
    }

    this.rift.visible = g.bossDefeated;
    if (this.rift.visible) this.rift.children[1].rotation.z = tm * 0.8;

    const r = g.remnant;
    this.remnant.visible = !!r;
    if (r) {
      this.remnant.position.copy(r.position);
      this.remnant.children[0].position.y = 0.6 + Math.sin(tm * 2.2) * 0.12;
    }

    // Area-attack telegraph: a red ring grows under the King during his stomp wind-up.
    const king = g.boss;
    const ringMat = this.stompRing.material as MeshBasicMaterial;
    if (king.active && king.alive && king.attack.move?.shape === "circle" && king.attack.phase === "windup") {
      const t = king.attack.phaseProgress;
      const radius = king.attack.move.range * clamp(t * 1.2, 0.2, 1);
      this.stompRing.position.set(king.position.x, king.position.y + 0.08, king.position.z);
      this.stompRing.scale.setScalar(radius);
      ringMat.opacity = 0.4 + t * 0.5;
    } else {
      ringMat.opacity = Math.max(0, ringMat.opacity - dt * 3);
    }

    const target = g.player.lockTarget;
    this.lockMarker.visible = !!target;
    if (target) {
      this.lockMarker.position.set(target.position.x, target.position.y + target.height * 0.62, target.position.z);
      this.lockMarker.quaternion.copy(new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(cameraPos, this.lockMarker.position, new Vector3(0, 1, 0))));
    }
  }
}
