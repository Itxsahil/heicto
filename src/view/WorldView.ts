import {
  AdditiveBlending,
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
  IcosahedronGeometry,
  InstancedMesh,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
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
  Vector3,
} from "three";
import { Sky } from "three/examples/jsm/objects/Sky.js";
import type { Game } from "../core/Game";
import { clamp, makeRng, smoothstep } from "../core/math";
import { ARENA, CHAPEL, LAKE, LORE_STONES, PILGRIM_SATCHEL, SANCTUARY, WORLD } from "../world/layout";
import { distToPath } from "../world/Terrain";
import type { GraphicsSettings } from "../app/settings";

const SUN_DIR = new Vector3().setFromSphericalCoords(1, MathUtils.degToRad(82), MathUtils.degToRad(215));
const FOG_COLOR = new Color(0x8c8fa0);

/** Everything static or ambient in the world: ground, sky, forest, ruins, water, fire, fog gate. */
export class WorldView {
  readonly sun: DirectionalLight;
  private sanctuaryFlame: Mesh;
  private sanctuaryLight: PointLight;
  private embers: Points;
  private fireflies: Points;
  private fogGate: Mesh;
  private satchel: Group;
  private remnant: Group;
  private stompRing: Mesh;
  private lockMarker: Mesh;
  private runeMaterials: MeshStandardMaterial[] = [];
  private time = 0;

  constructor(
    private scene: Scene,
    private game: Game,
    gfx: GraphicsSettings,
  ) {
    scene.fog = new FogExp2(FOG_COLOR, 0.0105);
    scene.background = FOG_COLOR.clone();

    const sky = new Sky();
    sky.scale.setScalar(4000);
    const u = sky.material.uniforms;
    u.turbidity.value = 8;
    u.rayleigh.value = 2.2;
    u.mieCoefficient.value = 0.006;
    u.mieDirectionalG.value = 0.86;
    u.sunPosition.value.copy(SUN_DIR).multiplyScalar(1000);
    scene.add(sky);

    scene.add(new HemisphereLight(0xa9b8d8, 0x3b3223, 1.1));
    this.sun = new DirectionalLight(0xffcf9e, 2.6);
    this.sun.position.copy(SUN_DIR).multiplyScalar(80);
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

    const sanct = this.buildSanctuary();
    this.sanctuaryFlame = sanct.flame;
    this.sanctuaryLight = sanct.light;
    this.embers = sanct.embers;

    this.fireflies = this.buildFireflies();
    this.fogGate = this.buildFogGate();
    this.satchel = this.buildSatchel();
    this.remnant = this.buildRemnant();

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
    const grass = new Color(0x4d5e33);
    const grassDark = new Color(0x34442a);
    const dirt = new Color(0x6a5a44);
    const rock = new Color(0x6d6a66);
    const snow = new Color(0xb9bcc4);
    const stone = new Color(0x77736c);
    const sand = new Color(0x8a7d5c);
    const c = new Color();
    const rng = makeRng(42);
    for (let iz = 0; iz < n; iz++) {
      for (let ix = 0; ix < n; ix++) {
        const i = iz * n + ix;
        const x = -WORLD.halfSize + ix * t.step;
        const z = -WORLD.halfSize + iz * t.step;
        const h = t.heights[i];
        positions[i * 3] = x;
        positions[i * 3 + 1] = h;
        positions[i * 3 + 2] = z;
        const slope = t.slopeAt(x, z);
        c.copy(grass).lerp(grassDark, rng() * 0.6);
        const path = 1 - smoothstep(1.8, 4.5, distToPath(x, z));
        c.lerp(dirt, path * 0.85);
        if (h < WORLD.waterLevel + 0.6) c.lerp(sand, 0.7);
        c.lerp(rock, smoothstep(0.35, 0.7, slope));
        c.lerp(snow, smoothstep(22, 34, h));
        const arena = 1 - smoothstep(ARENA.radius - 0.5, ARENA.radius + 1.5, Math.hypot(x - ARENA.x, z - ARENA.z));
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
    geo.setIndex(new BufferAttribute(indices, 1));
    geo.computeVertexNormals();
    const mesh = new Mesh(geo, new MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true }));
    mesh.receiveShadow = true;
    return mesh;
  }

  private buildWater(): Mesh {
    const water = new Mesh(
      new CircleGeometry(LAKE.radius + 10, 48),
      new MeshStandardMaterial({ color: 0x24525e, roughness: 0.06, metalness: 0.35, transparent: true, opacity: 0.86 }),
    );
    water.rotation.x = -Math.PI / 2;
    water.position.set(LAKE.x, WORLD.waterLevel, LAKE.z);
    water.receiveShadow = true;
    return water;
  }

  private buildProps(gfx: GraphicsSettings): void {
    const props = this.game.props;
    const dummy = new Object3D();
    const trees = props.filter((p) => p.kind === "tree");
    const pines = props.filter((p) => p.kind === "pine");
    const rocks = props.filter((p) => p.kind === "rock");
    const rng = makeRng(9);

    const trunkMat = new MeshStandardMaterial({ color: 0x4a3626, roughness: 1, flatShading: true });
    const leafMat = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true });
    const rockMat = new MeshStandardMaterial({ color: 0x7b7770, roughness: 0.95, flatShading: true });

    const instanced = (geo: BufferGeometry, mat: MeshStandardMaterial, count: number) => {
      const m = new InstancedMesh(geo, mat, Math.max(1, count));
      m.castShadow = gfx.shadows > 0;
      m.receiveShadow = true;
      m.count = count;
      this.scene.add(m);
      return m;
    };

    const trunks = instanced(new CylinderGeometry(0.18, 0.3, 4, 6).translate(0, 2, 0), trunkMat, trees.length + pines.length);
    const crowns = instanced(new IcosahedronGeometry(2.2, 0).translate(0, 5.2, 0), leafMat, trees.length);
    const crowns2 = instanced(new IcosahedronGeometry(1.6, 0).translate(0.8, 6.4, 0.3), leafMat, trees.length);
    const pineCones = instanced(new ConeGeometry(1.9, 4.6, 7).translate(0, 5.0, 0), leafMat, pines.length);
    const pineTops = instanced(new ConeGeometry(1.3, 3.2, 7).translate(0, 7.4, 0), leafMat, pines.length);
    const rockMesh = instanced(new DodecahedronGeometry(0.8, 0), rockMat, rocks.length);

    const leafA = new Color(0x3d5a2c);
    const leafB = new Color(0x5e6a30);
    const pineA = new Color(0x24402e);
    const c = new Color();
    let ti = 0;
    trees.forEach((p, i) => {
      dummy.position.set(p.x, p.y - 0.2, p.z);
      dummy.rotation.set(0, p.rotation, 0);
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();
      trunks.setMatrixAt(ti++, dummy.matrix);
      crowns.setMatrixAt(i, dummy.matrix);
      crowns2.setMatrixAt(i, dummy.matrix);
      c.copy(leafA).lerp(leafB, rng());
      crowns.setColorAt(i, c);
      crowns2.setColorAt(i, c.offsetHSL(0, 0, 0.04));
    });
    pines.forEach((p, i) => {
      dummy.position.set(p.x, p.y - 0.2, p.z);
      dummy.rotation.set(0, p.rotation, 0);
      dummy.scale.set(p.scale, p.scale * 1.15, p.scale);
      dummy.updateMatrix();
      trunks.setMatrixAt(ti++, dummy.matrix);
      pineCones.setMatrixAt(i, dummy.matrix);
      pineTops.setMatrixAt(i, dummy.matrix);
      c.copy(pineA).offsetHSL(rng() * 0.04, 0, rng() * 0.05);
      pineCones.setColorAt(i, c);
      pineTops.setColorAt(i, c);
    });
    rocks.forEach((p, i) => {
      dummy.position.set(p.x, p.y + 0.1 * p.scale, p.z);
      dummy.rotation.set(rng(), p.rotation, rng());
      dummy.scale.set(p.scale * 1.2, p.scale * 0.8, p.scale);
      dummy.updateMatrix();
      rockMesh.setMatrixAt(i, dummy.matrix);
    });
    for (const m of [trunks, crowns, crowns2, pineCones, pineTops, rockMesh]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }

    // Pillars are few, so plain meshes are fine.
    const stoneMat = new MeshStandardMaterial({ color: 0x9a948a, roughness: 0.9, flatShading: true });
    for (const p of props) {
      if (p.kind !== "pillar" && p.kind !== "brokenPillar") continue;
      const height = (p.kind === "brokenPillar" ? 1.6 + rng() * 1.4 : 5.5) * p.scale;
      const g = new Group();
      const shaft = new Mesh(new CylinderGeometry(0.55 * p.scale, 0.62 * p.scale, height, 8), stoneMat);
      shaft.position.y = height / 2;
      const base = new Mesh(new BoxGeometry(1.5 * p.scale, 0.4, 1.5 * p.scale), stoneMat);
      base.position.y = 0.2;
      g.add(shaft, base);
      if (p.kind === "pillar") {
        const cap = new Mesh(new BoxGeometry(1.4 * p.scale, 0.35, 1.4 * p.scale), stoneMat);
        cap.position.y = height + 0.17;
        g.add(cap);
      } else {
        shaft.rotation.z = (rng() - 0.5) * 0.15;
      }
      g.position.set(p.x, p.y - 0.15, p.z);
      g.traverse((o) => {
        o.castShadow = gfx.shadows > 0;
        o.receiveShadow = true;
      });
      this.scene.add(g);
    }
  }

  private buildGrass(count: number): InstancedMesh {
    const t = this.game.terrain;
    const geo = new ConeGeometry(0.09, 0.5, 3).translate(0, 0.25, 0);
    const mat = new MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true });
    const mesh = new InstancedMesh(geo, mat, count);
    const dummy = new Object3D();
    const rng = makeRng(77);
    const c = new Color();
    let placed = 0;
    for (let tries = 0; placed < count && tries < count * 6; tries++) {
      const x = (rng() * 2 - 1) * 110;
      const z = (rng() * 2 - 1) * 110;
      if (distToPath(x, z) < 2.5) continue;
      if (Math.hypot(x - ARENA.x, z - ARENA.z) < ARENA.radius + 1) continue;
      if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.radius) continue;
      if (t.slopeAt(x, z) > 0.45) continue;
      dummy.position.set(x, t.heightAt(x, z), z);
      dummy.rotation.set((rng() - 0.5) * 0.4, rng() * 6.28, (rng() - 0.5) * 0.4);
      dummy.scale.set(1, 0.6 + rng() * 1.1, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(placed, dummy.matrix);
      c.setHSL(0.22 + rng() * 0.06, 0.45, 0.22 + rng() * 0.1);
      mesh.setColorAt(placed, c);
      placed++;
    }
    mesh.count = placed;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    return mesh;
  }

  private buildSanctuary(): { flame: Mesh; light: PointLight; embers: Points } {
    const t = this.game.terrain;
    const g = new Group();
    const y = t.heightAt(SANCTUARY.x, SANCTUARY.z);
    g.position.set(SANCTUARY.x, y, SANCTUARY.z);
    const stone = new MeshStandardMaterial({ color: 0x8d877c, roughness: 0.9, flatShading: true });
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
    const y = t.heightAt(CHAPEL.x, CHAPEL.z);
    const stone = new MeshStandardMaterial({ color: 0x8a857c, roughness: 0.95, flatShading: true });
    const floor = new Mesh(new CylinderGeometry(9.2, 9.6, 0.4, 10), stone);
    floor.position.set(CHAPEL.x, y, CHAPEL.z);
    floor.receiveShadow = true;
    const altar = new Mesh(new BoxGeometry(2.4, 1.1, 1.1), stone);
    altar.position.set(CHAPEL.x - 5.5, y + 0.55, CHAPEL.z);
    altar.castShadow = true;
    const arch = new Mesh(new TorusGeometry(3.3, 0.45, 5, 10, Math.PI * 0.75), stone);
    arch.position.set(CHAPEL.x + 1, y + 4.2, CHAPEL.z - 6);
    arch.rotation.z = 0.25;
    arch.castShadow = true;
    this.scene.add(floor, altar, arch);
  }

  private buildArena(): void {
    const floorMat = new MeshStandardMaterial({ color: 0x6e6a63, roughness: 0.9, flatShading: true });
    const floor = new Mesh(new CylinderGeometry(ARENA.radius + 0.5, ARENA.radius + 1, 0.3, 28), floorMat);
    floor.position.set(ARENA.x, ARENA.floorHeight - 0.12, ARENA.z);
    floor.receiveShadow = true;
    // Rings of broken flagstones.
    const ringMat = new MeshStandardMaterial({ color: 0x57534d, roughness: 0.95, flatShading: true });
    for (const r of [6, 12, 18]) {
      const ring = new Mesh(new RingGeometry(r - 0.25, r, 40), ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(ARENA.x, ARENA.floorHeight + 0.04, ARENA.z);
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
    throne.position.set(ARENA.x, ARENA.floorHeight, ARENA.z - ARENA.radius + 2.2);
    throne.traverse((o) => (o.castShadow = true));
    this.scene.add(floor, throne);
  }

  private buildLoreStones(): void {
    const t = this.game.terrain;
    const stone = new MeshStandardMaterial({ color: 0x6f6c66, roughness: 0.95, flatShading: true });
    for (const s of LORE_STONES) {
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
    gate.position.set(ARENA.gate.x, t.heightAt(ARENA.gate.x, ARENA.gate.z) + 3, ARENA.gate.z - 2);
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
    g.position.set(PILGRIM_SATCHEL.x, t.heightAt(PILGRIM_SATCHEL.x, PILGRIM_SATCHEL.z), PILGRIM_SATCHEL.z);
    this.scene.add(g);
    return g;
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

  // ------------------------------------------------------------ per frame

  update(dt: number, cameraPos: Vector3): void {
    this.time += dt;
    const g = this.game;
    const tm = this.time;

    // Keep the shadow area centred on the player.
    const p = g.player.position;
    this.sun.target.position.copy(p);
    this.sun.position.copy(p).addScaledVector(SUN_DIR, 80);

    // Sanctuary fire: a dim ember until kindled, then a living flame.
    const lit = g.kindled.has(SANCTUARY.id);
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
    gateMat.color.setHex(g.bossFightActive ? 0xffb070 : 0xdfe6ff);
    gateMat.opacity = (g.bossFightActive ? 0.55 : 0.28) + Math.sin(tm * 2.4) * 0.08;

    this.satchel.visible = !g.lootTaken.has(PILGRIM_SATCHEL.id);
    this.satchel.children[1].position.y = 0.55 + Math.sin(tm * 3) * 0.08;

    const r = g.remnant;
    this.remnant.visible = !!r;
    if (r) {
      this.remnant.position.copy(r.position);
      this.remnant.children[0].position.y = 0.6 + Math.sin(tm * 2.2) * 0.12;
    }

    // Area-attack telegraph: a red ring grows under the King during his stomp wind-up.
    const king = g.king;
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
