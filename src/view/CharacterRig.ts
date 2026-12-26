import {
  LatheGeometry,
  MeshBasicMaterial,
  TorusGeometry,
  Vector2,
  BoxGeometry,
  CapsuleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  SphereGeometry,
  Vector3,
  DoubleSide,
  type Material,
} from "three";
import { clamp, damp, lerp } from "../core/math";
import { clothMaps, leatherMaps, metalMaps, skinMaps } from "./textures";

export interface RigOptions {
  scale: number;
  skin: number;
  armor: number;
  cloth: number;
  metal: number;
  eyeGlow?: number;
  crown?: boolean;
  cape?: number;
  hood?: boolean;
  hunched?: boolean;
  /** Narrower, taller build. */
  slender?: boolean;
  /** Long robe to the ground in place of legs. */
  robe?: boolean;
  /** Half-transparent and faintly glowing in this colour. */
  spectral?: number;
  tiara?: boolean;
  weapon: "longsword" | "rustblade" | "greatsword" | "rapier" | "scythe";
}

/** Joint angles the animator drives. All in radians. */
export interface Pose {
  bodyY: number;
  bodyPitch: number;
  bodyRoll: number;
  torsoYaw: number;
  torsoPitch: number;
  headPitch: number;
  shoulderR: [number, number, number];
  elbowR: number;
  wristR: number;
  shoulderL: [number, number, number];
  elbowL: number;
  hipR: number;
  hipL: number;
  kneeR: number;
  kneeL: number;
}

export function neutralPose(): Pose {
  return {
    bodyY: 0,
    bodyPitch: 0,
    bodyRoll: 0,
    torsoYaw: 0,
    torsoPitch: 0,
    headPitch: 0,
    shoulderR: [-0.15, 0, -0.08],
    elbowR: -0.35,
    wristR: 1.1,
    shoulderL: [0.05, 0, 0.1],
    elbowL: -0.2,
    hipR: 0,
    hipL: 0,
    kneeR: 0,
    kneeL: 0,
  };
}

function mixPose(a: Pose, b: Pose, t: number): Pose {
  const m = (x: number, y: number) => lerp(x, y, t);
  const m3 = (x: [number, number, number], y: [number, number, number]): [number, number, number] => [m(x[0], y[0]), m(x[1], y[1]), m(x[2], y[2])];
  return {
    bodyY: m(a.bodyY, b.bodyY),
    bodyPitch: m(a.bodyPitch, b.bodyPitch),
    bodyRoll: m(a.bodyRoll, b.bodyRoll),
    torsoYaw: m(a.torsoYaw, b.torsoYaw),
    torsoPitch: m(a.torsoPitch, b.torsoPitch),
    headPitch: m(a.headPitch, b.headPitch),
    shoulderR: m3(a.shoulderR, b.shoulderR),
    elbowR: m(a.elbowR, b.elbowR),
    wristR: m(a.wristR, b.wristR),
    shoulderL: m3(a.shoulderL, b.shoulderL),
    elbowL: m(a.elbowL, b.elbowL),
    hipR: m(a.hipR, b.hipR),
    hipL: m(a.hipL, b.hipL),
    kneeR: m(a.kneeR, b.kneeR),
    kneeL: m(a.kneeL, b.kneeL),
  };
}
export { mixPose };

/** Key poses for each attack: [wind-up, strike]. Recovery blends from strike back to idle. */
const P = (o: Partial<Pose>): Pose => ({ ...neutralPose(), ...o });
export const ATTACK_POSES: Record<string, [Pose, Pose]> = {
  light1: [
    P({ torsoYaw: -0.75, shoulderR: [-1.25, 0, -1.15], elbowR: -0.5, wristR: 1.3, shoulderL: [-0.3, 0, 0.4] }),
    P({ torsoYaw: 0.65, shoulderR: [-1.35, 0, 0.55], elbowR: -0.1, wristR: 1.4, bodyPitch: 0.08, shoulderL: [0.3, 0, 0.3] }),
  ],
  light2: [
    P({ torsoYaw: 0.6, shoulderR: [-1.3, 0, 0.7], elbowR: -0.9, wristR: 1.4 }),
    P({ torsoYaw: -0.65, shoulderR: [-1.35, 0, -1.0], elbowR: -0.1, wristR: 1.3, bodyPitch: 0.08 }),
  ],
  light3: [
    P({ torsoYaw: -0.35, shoulderR: [-0.5, 0, -0.3], elbowR: -1.7, wristR: 1.5, hipR: 0.3, kneeR: 0.4 }),
    P({ torsoYaw: 0.25, shoulderR: [-1.55, 0, 0.05], elbowR: 0, wristR: 1.55, bodyPitch: 0.18, hipL: -0.5, kneeL: 0.3, hipR: 0.35 }),
  ],
  heavy: [
    P({ torsoPitch: -0.25, shoulderR: [-2.9, 0, 0.1], elbowR: -0.6, wristR: 0.6, shoulderL: [-2.8, 0, -0.1], elbowL: -0.6, headPitch: -0.2 }),
    P({ torsoPitch: 0.45, shoulderR: [-0.85, 0, 0.05], elbowR: 0, wristR: 1.5, shoulderL: [-0.85, 0, -0.05], elbowL: 0, bodyPitch: 0.15, bodyY: -0.12, hipL: -0.6, kneeL: 0.5 }),
  ],
  slash: [
    P({ torsoYaw: -0.8, shoulderR: [-1.4, 0, -1.2], elbowR: -0.4, wristR: 1.3, headPitch: 0.2 }),
    P({ torsoYaw: 0.7, shoulderR: [-1.3, 0, 0.6], elbowR: -0.1, wristR: 1.3, bodyPitch: 0.15 }),
  ],
  overhead: [
    P({ torsoPitch: -0.3, shoulderR: [-3.0, 0, 0.1], elbowR: -0.5, wristR: 0.7, shoulderL: [-2.7, 0, -0.1], elbowL: -0.5 }),
    P({ torsoPitch: 0.55, shoulderR: [-0.8, 0, 0.05], elbowR: 0, wristR: 1.5, shoulderL: [-0.8, 0, -0.05], bodyPitch: 0.2, bodyY: -0.15 }),
  ],
  sweep: [
    P({ torsoYaw: -1.0, shoulderR: [-1.3, 0, -1.3], elbowR: -0.2, wristR: 1.5, shoulderL: [-1.2, 0, -0.6], elbowL: -0.4, bodyY: -0.08 }),
    P({ torsoYaw: 0.95, shoulderR: [-1.4, 0, 0.8], elbowR: 0, wristR: 1.5, shoulderL: [-1.3, 0, 0.6], bodyY: -0.1 }),
  ],
  thrust: [
    P({ torsoYaw: -0.5, shoulderR: [-0.4, 0, -0.4], elbowR: -1.8, wristR: 1.55, hipR: 0.5, kneeR: 0.6, bodyY: -0.15 }),
    P({ torsoYaw: 0.3, shoulderR: [-1.55, 0, 0.1], elbowR: 0, wristR: 1.6, bodyPitch: 0.25, hipL: -0.7, kneeL: 0.4, hipR: 0.5, bodyY: -0.1 }),
  ],
  stomp: [
    P({ shoulderR: [-2.6, 0, -0.4], elbowR: -0.5, wristR: 0.4, shoulderL: [-2.4, 0, 0.5], hipR: -1.3, kneeR: 1.5, torsoPitch: -0.2, headPitch: -0.2 }),
    P({ shoulderR: [-0.6, 0, -0.6], elbowR: 0, wristR: 1.5, shoulderL: [-0.4, 0, 0.6], hipR: -0.3, kneeR: 0.2, bodyY: -0.3, torsoPitch: 0.4, bodyPitch: 0.1 }),
  ],
};

// The deeper bosses reuse these key poses for their own moves.
Object.assign(ATTACK_POSES, {
  flurry1: ATTACK_POSES.light1,
  flurry2: ATTACK_POSES.light2,
  flurry3: ATTACK_POSES.light3,
  dash: ATTACK_POSES.thrust,
  spin: ATTACK_POSES.sweep,
  nova: ATTACK_POSES.stomp,
  reap: ATTACK_POSES.sweep,
  rise: ATTACK_POSES.overhead,
  blinkStrike: ATTACK_POSES.sweep,
  soulburst: ATTACK_POSES.stomp,
});

export const BLOCK_POSE = P({ shoulderR: [-1.25, 0, 0.35], elbowR: -0.9, wristR: 0.2, shoulderL: [-1.1, 0, -0.2], elbowL: -1.2, torsoYaw: 0.15 });
export const PARRY_POSE = P({ shoulderR: [-1.65, 0, 0.95], elbowR: -0.3, wristR: 0.4, torsoYaw: 0.45, bodyPitch: -0.05 });
export const STAGGER_POSE = P({ torsoPitch: -0.45, headPitch: -0.4, shoulderR: [-0.3, 0, -0.8], shoulderL: [-0.3, 0, 0.8], bodyPitch: -0.15, bodyY: -0.05, hipL: -0.3, kneeR: 0.4 });
export const DRINK_POSE = P({ shoulderL: [-2.3, 0, -0.35], elbowL: -2.0, headPitch: -0.35, shoulderR: [0.1, 0, -0.2] });
export const KNEEL_POSE = P({ bodyY: -0.55, hipR: -1.5, kneeR: 1.6, hipL: 0.2, kneeL: 1.9, torsoPitch: 0.25, headPitch: 0.45, shoulderR: [-0.9, 0, -0.1], elbowR: -0.2, wristR: 0.2, shoulderL: [-0.6, 0, 0.1] });
export const ROAR_POSE = P({ torsoPitch: -0.5, headPitch: -0.6, shoulderR: [-0.6, 0, -1.4], shoulderL: [-0.6, 0, 1.4], elbowR: -0.3, elbowL: -0.3, bodyY: -0.1 });

/**
 * A humanoid built from shaped parts (lathed torso, layered plate armour, cloth, leather) with
 * generated PBR textures, animated procedurally by joint angles.
 */
export class CharacterRig {
  readonly root = new Group();
  readonly body = new Group();
  readonly hips = new Group();
  readonly torso = new Group();
  readonly head = new Group();
  readonly shoulderR = new Group();
  readonly shoulderL = new Group();
  readonly elbowR = new Group();
  readonly elbowL = new Group();
  readonly handR = new Group();
  readonly handL = new Group();
  readonly hipR = new Group();
  readonly hipL = new Group();
  readonly kneeR = new Group();
  readonly kneeL = new Group();
  readonly weapon = new Group();
  readonly flask: Mesh;
  readonly materials: MeshStandardMaterial[] = [];
  readonly weaponMaterial: MeshStandardMaterial;
  readonly eyeMaterial: MeshStandardMaterial | null = null;
  private cape: Group | null = null;

  pose: Pose = neutralPose();
  private flash = 0;
  private readonly bodyCenter: number;

  constructor(readonly opts: RigOptions) {
    const s = opts.scale;
    const metal = metalMaps();
    const cloth = clothMaps();
    const leather = leatherMaps();
    const skinTex = skinMaps();
    const track = <T extends MeshStandardMaterial>(m: T): T => {
      this.materials.push(m);
      return m;
    };
    const skin = track(new MeshPhysicalMaterial({ color: opts.skin, map: skinTex.map, normalMap: skinTex.normalMap, roughness: 0.58, sheen: 0.35, sheenRoughness: 0.6, sheenColor: new Color(0xffb8a0), specularIntensity: 0.45 }));
    const armor = track(
      new MeshPhysicalMaterial({ color: opts.armor, map: metal.map, normalMap: metal.normalMap, roughnessMap: metal.roughnessMap, metalness: 0.85, roughness: 1, envMapIntensity: 1.2, clearcoat: 0.25, clearcoatRoughness: 0.45 }),
    );
    const clothMat = track(new MeshPhysicalMaterial({ color: opts.cloth, map: cloth.map, normalMap: cloth.normalMap, roughness: 0.95, side: DoubleSide, sheen: 1, sheenRoughness: 0.75, sheenColor: new Color(opts.cloth).lerp(new Color(0xffffff), 0.35) }));
    const leatherMat = track(new MeshStandardMaterial({ color: 0x4a3322, map: leather.map, normalMap: leather.normalMap, roughnessMap: leather.roughnessMap, roughness: 1 }));
    this.weaponMaterial = track(
      new MeshStandardMaterial({ color: opts.metal, map: metal.map, normalMap: metal.normalMap, roughnessMap: metal.roughnessMap, metalness: 0.95, roughness: 1, emissive: new Color(0x000000) }),
    );

    const add = (parent: Group, geo: ConstructorParameters<typeof Mesh>[0], m: Material, x = 0, y = 0, z = 0) => {
      const mesh = new Mesh(geo, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const thin = opts.hunched ? 0.78 : opts.slender ? 0.86 : 1;

    // The body pivots at its centre of mass so rolls and falls look right.
    this.bodyCenter = 0.92;
    this.root.add(this.body);
    this.body.position.y = this.bodyCenter;
    this.body.add(this.hips);
    this.hips.position.y = 0.03;

    // Pelvis and tunic skirt.
    add(this.hips, new SphereGeometry(0.17, 16, 10).scale(1.05 * thin, 0.7, 0.8), clothMat);
    const skirt = add(this.hips, new CylinderGeometry(0.19 * thin, 0.3, 0.42, 16, 2, true), clothMat, 0, -0.2, 0);
    skirt.scale.z = 0.85;
    // Belt with buckle.
    add(this.hips, new TorusGeometry(0.19 * thin, 0.028, 6, 24).rotateX(Math.PI / 2).scale(1, 1, 0.82), leatherMat, 0, 0.06, 0);
    add(this.hips, new BoxGeometry(0.06, 0.05, 0.02), armor, 0, 0.06, 0.16);
    if (!opts.hunched) {
      // Tassets: small plates hanging from the belt.
      for (const x of [-0.13, 0.13]) {
        const plate = add(this.hips, new BoxGeometry(0.14, 0.18, 0.02), armor, x, -0.06, 0.15);
        plate.rotation.x = 0.15;
      }
    }

    this.hips.add(this.torso);
    this.torso.position.y = 0.08;
    // Lathed torso: narrow waist widening to the chest, flattened front to back.
    const torsoProfile = [
      new Vector2(0.15 * thin, 0),
      new Vector2(0.17 * thin, 0.12),
      new Vector2(0.21 * thin, 0.3),
      new Vector2(0.23 * thin, 0.42),
      new Vector2(0.2 * thin, 0.52),
      new Vector2(0.09, 0.6),
    ];
    const torsoMesh = add(this.torso, new LatheGeometry(torsoProfile, 20), opts.hunched ? skin : clothMat);
    torsoMesh.scale.z = 0.72;
    if (opts.hunched) {
      // Ribs showing through the skin.
      for (let i = 0; i < 4; i++) {
        const rib = add(this.torso, new TorusGeometry(0.18 - i * 0.01, 0.012, 4, 18, Math.PI * 1.2).rotateX(Math.PI / 2), skin, 0, 0.22 + i * 0.07, 0);
        rib.rotation.y = -Math.PI * 0.1;
        rib.scale.z = 0.75;
      }
      // Torn rags hanging from the shoulders.
      for (const x of [-0.12, 0.05, 0.14]) {
        const rag = add(this.torso, new PlaneGeometry(0.1, 0.45, 1, 3), clothMat, x, 0.25, 0.14);
        rag.rotation.set(0.1, 0, (Math.random() - 0.5) * 0.3);
      }
    } else {
      // Breastplate: a slightly larger shell over the chest.
      const plate = add(
        this.torso,
        new LatheGeometry([new Vector2(0.2, 0.18), new Vector2(0.24, 0.3), new Vector2(0.25, 0.42), new Vector2(0.21, 0.53), new Vector2(0.12, 0.58)], 20, -Math.PI / 2, Math.PI),
        armor,
      );
      plate.scale.z = 0.8;
      plate.rotation.y = Math.PI / 2;
      // Back plate.
      const back = add(this.torso, new LatheGeometry([new Vector2(0.2, 0.2), new Vector2(0.235, 0.4), new Vector2(0.12, 0.57)], 16, Math.PI / 2, Math.PI), armor);
      back.scale.z = 0.78;
      back.rotation.y = Math.PI / 2;
      // Gorget at the neck.
      add(this.torso, new CylinderGeometry(0.1, 0.14, 0.1, 16), armor, 0, 0.6, 0);
    }
    // Pauldrons: two overlapping curved plates per shoulder.
    const pauldron = (x: number) => {
      const big = opts.crown ? 1.35 : 1;
      if (opts.hunched) {
        add(this.torso, new SphereGeometry(0.07, 10, 8), skin, x * 0.9, 0.52, 0);
        return;
      }
      for (let i = 0; i < 2; i++) {
        const p = add(this.torso, new SphereGeometry(0.13 * big - i * 0.02, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), armor, x, 0.54 - i * 0.07, 0);
        p.rotation.z = -Math.sign(x) * (0.5 + i * 0.25);
        p.scale.set(1.1, 0.8, 1);
      }
      if (opts.crown) {
        for (let k = 0; k < 3; k++) {
          const spike = add(this.torso, new ConeGeometry(0.03, 0.16, 6), armor, x * (1.05 + k * 0.08), 0.64, -0.05 + k * 0.05);
          spike.rotation.z = -Math.sign(x) * 0.5;
        }
      }
    };
    pauldron(0.25);
    pauldron(-0.25);

    // Head.
    this.torso.add(this.head);
    this.head.position.y = 0.6;
    add(this.head, new CylinderGeometry(0.05, 0.06, 0.09, 10), skin, 0, 0.03, 0);
    add(this.head, new SphereGeometry(0.115, 20, 16).scale(0.92, 1.08, 1), skin, 0, 0.16, 0.0);
    // Jaw and nose give the face a profile.
    add(this.head, new SphereGeometry(0.08, 14, 10).scale(1, 0.8, 1), skin, 0, 0.09, 0.04);
    add(this.head, new ConeGeometry(0.016, 0.045, 6).rotateX(Math.PI / 2), skin, 0, 0.15, 0.115);
    if (opts.hood) {
      // A deep hood with a dark opening, and a mantle over the shoulders.
      const hood = add(this.head, new SphereGeometry(0.15, 18, 14, Math.PI * 0.15, Math.PI * 1.7, 0, Math.PI * 0.75), clothMat, 0, 0.17, -0.01);
      hood.rotation.y = Math.PI;
      hood.scale.set(1, 1.12, 1.05);
      add(this.torso, new CylinderGeometry(0.16, 0.3, 0.16, 18, 1, true), clothMat, 0, 0.53, -0.01);
    }
    if (opts.eyeGlow !== undefined) {
      const eye = new MeshStandardMaterial({ color: 0x111111, emissive: new Color(opts.eyeGlow), emissiveIntensity: 1.2 });
      (this as { eyeMaterial: MeshStandardMaterial | null }).eyeMaterial = eye;
      add(this.head, new SphereGeometry(0.014, 8, 6), eye, 0.04, 0.175, 0.1);
      add(this.head, new SphereGeometry(0.014, 8, 6), eye, -0.04, 0.175, 0.1);
    }
    if (opts.crown) {
      // Great helm with a visor slit, under a gold crown.
      add(this.head, new CylinderGeometry(0.135, 0.13, 0.26, 20), armor, 0, 0.17, 0);
      add(this.head, new SphereGeometry(0.135, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), armor, 0, 0.3, 0);
      const slit = new MeshBasicMaterial({ color: opts.eyeGlow ?? 0xffb050 });
      add(this.head, new BoxGeometry(0.16, 0.018, 0.02), slit, 0, 0.19, 0.13);
      const gold = track(new MeshStandardMaterial({ color: 0xb08a3a, map: metal.map, normalMap: metal.normalMap, roughnessMap: metal.roughnessMap, roughness: 0.8, metalness: 1 }));
      add(this.head, new CylinderGeometry(0.15, 0.145, 0.07, 20, 1, true), gold, 0, 0.36, 0);
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        add(this.head, new ConeGeometry(0.022, 0.12, 5), gold, Math.sin(a) * 0.145, 0.44, Math.cos(a) * 0.145);
      }
      // Heavy fur collar.
      add(this.torso, new TorusGeometry(0.22, 0.07, 8, 20).rotateX(Math.PI / 2), clothMat, 0, 0.55, 0);
    }

    if (opts.cape !== undefined) {
      const capeMat = track(new MeshPhysicalMaterial({ color: opts.cape, map: cloth.map, normalMap: cloth.normalMap, roughness: 0.95, side: DoubleSide, sheen: 1, sheenRoughness: 0.7, sheenColor: new Color(opts.cape).lerp(new Color(0xffffff), 0.3) }));
      const capeGeo = new PlaneGeometry(0.5, 1.1, 4, 8).translate(0, -0.55, 0);
      // Let the cape drape: curve it around the back and flare it toward the hem.
      const pos = capeGeo.getAttribute("position");
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const t = -y / 1.1;
        pos.setX(i, x * (1 + t * 0.6));
        pos.setZ(i, -Math.abs(x) * 0.35 - t * 0.08);
      }
      capeGeo.computeVertexNormals();
      this.cape = new Group();
      this.cape.position.set(0, 0.56, -0.15);
      const capeMesh = new Mesh(capeGeo, capeMat);
      capeMesh.castShadow = true;
      this.cape.add(capeMesh);
      this.torso.add(this.cape);
    }

    // Arms hang from the shoulders. The character faces +Z, so its right side is -X.
    const arm = (shoulder: Group, elbow: Group, hand: Group, side: number) => {
      this.torso.add(shoulder);
      shoulder.position.set(0.26 * side * thin, 0.5, 0);
      add(shoulder, new CapsuleGeometry(0.052 * thin, 0.22, 4, 12), opts.hunched ? skin : clothMat, 0, -0.15, 0);
      shoulder.add(elbow);
      elbow.position.y = -0.3;
      add(elbow, new SphereGeometry(0.05 * thin, 10, 8), opts.hunched ? skin : armor);
      add(elbow, new CapsuleGeometry(0.045 * thin, 0.2, 4, 12), skin, 0, -0.13, 0);
      if (!opts.hunched) add(elbow, new CylinderGeometry(0.058, 0.05, 0.18, 14), armor, 0, -0.15, 0);
      elbow.add(hand);
      hand.position.y = -0.28;
      // Gauntlet: palm block and curled fingers.
      add(hand, new BoxGeometry(0.075, 0.08, 0.06), opts.hunched ? skin : leatherMat);
      add(hand, new BoxGeometry(0.07, 0.04, 0.05), opts.hunched ? skin : leatherMat, 0, -0.05, 0.015);
    };
    arm(this.shoulderR, this.elbowR, this.handR, -1);
    arm(this.shoulderL, this.elbowL, this.handL, 1);

    const leg = (hip: Group, knee: Group, side: number) => {
      this.hips.add(hip);
      hip.position.set(0.1 * side * thin, -0.06, 0);
      add(hip, new CapsuleGeometry(0.07 * thin, 0.3, 4, 12), opts.hunched ? skin : clothMat, 0, -0.22, 0);
      hip.add(knee);
      knee.position.y = -0.44;
      add(knee, new SphereGeometry(0.06 * thin, 12, 8), opts.hunched ? skin : armor, 0, 0, 0.02);
      add(knee, new CapsuleGeometry(0.055 * thin, 0.28, 4, 12), opts.hunched ? skin : armor, 0, -0.2, 0);
      // Boot with a rounded toe.
      add(knee, new CylinderGeometry(0.065, 0.07, 0.16, 12), leatherMat, 0, -0.36, 0);
      const foot = add(knee, new CapsuleGeometry(0.05, 0.12, 4, 10).rotateX(Math.PI / 2), leatherMat, 0, -0.43, 0.05);
      foot.scale.set(1.1, 0.8, 1);
    };
    leg(this.hipR, this.kneeR, -1);
    leg(this.hipL, this.kneeL, 1);

    this.handR.add(this.weapon);
    this.buildWeapon(opts.weapon, leatherMat, armor);

    this.flask = new Mesh(new CylinderGeometry(0.04, 0.05, 0.12, 10), new MeshStandardMaterial({ color: 0xffa040, emissive: new Color(0xff6a10), emissiveIntensity: 0.9 }));
    this.flask.position.set(0, -0.05, 0.03);
    this.flask.visible = false;
    this.handL.add(this.flask);

    if (opts.tiara) {
      const gold = track(new MeshStandardMaterial({ color: 0xc09040, map: metal.map, normalMap: metal.normalMap, roughness: 0.6, metalness: 1 }));
      add(this.head, new TorusGeometry(0.118, 0.01, 6, 28).rotateX(Math.PI / 2), gold, 0, 0.24, 0);
      for (let i = -2; i <= 2; i++) add(this.head, new ConeGeometry(0.012, 0.06 - Math.abs(i) * 0.01, 4), gold, i * 0.035, 0.27, 0.11 - Math.abs(i) * 0.012);
      // Long hair falling down the back.
      const hair = track(new MeshPhysicalMaterial({ color: 0x1a0d0a, roughness: 0.5, side: DoubleSide, sheen: 0.8, sheenRoughness: 0.35, sheenColor: new Color(0x6a4a3a) }));
      add(this.head, new SphereGeometry(0.125, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), hair, 0, 0.18, -0.01);
      add(this.head, new CylinderGeometry(0.1, 0.14, 0.45, 14, 1, true, Math.PI * 0.6, Math.PI * 0.8), hair, 0, -0.05, -0.04);
    }
    if (opts.robe) {
      // A tattered robe reaching the ground; the legs inside it are hidden.
      const robeMat = track(new MeshPhysicalMaterial({ color: opts.cloth, map: cloth.map, normalMap: cloth.normalMap, roughness: 0.95, side: DoubleSide, sheen: 1, sheenRoughness: 0.75, sheenColor: new Color(opts.cloth).lerp(new Color(0xffffff), 0.35) }));
      const robe = new CylinderGeometry(0.24, 0.6, 1.0, 20, 4, true);
      const rp = robe.getAttribute("position");
      for (let i = 0; i < rp.count; i++) {
        // Ragged hem.
        if (rp.getY(i) < -0.45) rp.setY(i, rp.getY(i) + Math.sin(i * 2.3) * 0.08);
      }
      robe.computeVertexNormals();
      add(this.hips, robe, robeMat, 0, -0.45, 0);
      this.hipL.visible = false;
      this.hipR.visible = false;
    }
    if (opts.spectral !== undefined) {
      for (const m of this.materials) {
        m.transparent = true;
        m.opacity = 0.78;
        m.emissive = new Color(opts.spectral);
        m.emissiveIntensity = 0.35;
        m.depthWrite = true;
      }
    }

    if (opts.hunched) this.torso.rotation.x = 0.35;
    this.root.scale.setScalar(s);
  }

  private buildWeapon(kind: RigOptions["weapon"], grip: Material, guard: Material): void {
    const w = this.weapon;
    const m = this.weaponMaterial;
    if (kind === "scythe") {
      // A long haft held near its base, with a curved blade at the far end.
      const haft = new Mesh(new CylinderGeometry(0.025, 0.03, 2.3, 10).rotateX(Math.PI / 2), grip);
      haft.position.z = 0.75;
      const blade = new Mesh(new TorusGeometry(0.55, 0.035, 4, 24, Math.PI * 0.55).scale(1, 1, 0.25), m);
      blade.position.set(0.3, 0.05, 1.85);
      blade.rotation.set(Math.PI / 2, 0, Math.PI * 0.15);
      haft.castShadow = blade.castShadow = true;
      w.add(haft, blade);
      return;
    }
    const len = kind === "greatsword" ? 1.5 : kind === "rustblade" ? 0.75 : kind === "rapier" ? 1.05 : 0.95;
    const width = kind === "greatsword" ? 0.11 : kind === "rapier" ? 0.022 : 0.055;
    const add = (geo: ConstructorParameters<typeof Mesh>[0], mat: Material, z: number) => {
      const mesh = new Mesh(geo, mat);
      mesh.position.z = z;
      mesh.castShadow = true;
      w.add(mesh);
      return mesh;
    };
    add(new CylinderGeometry(0.02, 0.022, 0.2, 10).rotateX(Math.PI / 2), grip, 0);
    add(new SphereGeometry(0.03, 10, 8), guard, -0.11);
    add(new BoxGeometry(width * 3.4, 0.028, 0.035), guard, 0.11);
    // Blade with a raised fuller line, tapering to a point.
    const blade = new BoxGeometry(width, 0.012, len, 1, 1, 6);
    const pos = blade.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i) / len + 0.5;
      pos.setX(i, pos.getX(i) * (1 - z * 0.25));
      if (Math.abs(pos.getX(i)) < width * 0.2) pos.setY(i, pos.getY(i) * 1.6);
    }
    blade.computeVertexNormals();
    add(blade, m, 0.13 + len / 2);
    add(new ConeGeometry(width * 0.4, 0.12, 4).rotateX(Math.PI / 2).scale(1, 0.25, 1), m, 0.13 + len + 0.05);
  }

  /** Swing the cape back with speed and let it flutter. */
  capeSway(speed: number, time: number): void {
    if (!this.cape) return;
    this.cape.rotation.x = 0.1 + Math.min(1.1, speed * 0.12) + Math.sin(time * 4 + speed) * 0.04 * (1 + speed * 0.3);
    this.cape.rotation.z = Math.sin(time * 2.3) * 0.04;
  }

  /** A short white-hot flash when this character is hit. */
  hitFlash(): void {
    this.flash = 1;
  }

  /** Heavy attack and boss tells: the blade glows while winding up. */
  setWeaponGlow(amount: number, color = 0xff5a1a): void {
    this.weaponMaterial.emissive.setHex(color);
    this.weaponMaterial.emissiveIntensity = amount;
  }

  setEyeGlow(intensity: number): void {
    if (this.eyeMaterial) this.eyeMaterial.emissiveIntensity = intensity;
  }

  /**
   * Ease toward `target`. `rate` controls snappiness (higher is faster).
   * `roll` is an optional whole-body rotation (dodge rolls) applied as a quaternion.
   */
  apply(target: Pose, rate: number, dt: number, roll?: { axis: Vector3; angle: number }): void {
    const p = this.pose;
    const d = (a: number, b: number) => damp(a, b, rate, dt);
    p.bodyY = d(p.bodyY, target.bodyY);
    p.bodyPitch = d(p.bodyPitch, target.bodyPitch);
    p.bodyRoll = d(p.bodyRoll, target.bodyRoll);
    p.torsoYaw = d(p.torsoYaw, target.torsoYaw);
    p.torsoPitch = d(p.torsoPitch, target.torsoPitch);
    p.headPitch = d(p.headPitch, target.headPitch);
    for (let i = 0; i < 3; i++) {
      p.shoulderR[i] = d(p.shoulderR[i], target.shoulderR[i]);
      p.shoulderL[i] = d(p.shoulderL[i], target.shoulderL[i]);
    }
    p.elbowR = d(p.elbowR, target.elbowR);
    p.elbowL = d(p.elbowL, target.elbowL);
    p.wristR = d(p.wristR, target.wristR);
    p.hipR = d(p.hipR, target.hipR);
    p.hipL = d(p.hipL, target.hipL);
    p.kneeR = d(p.kneeR, target.kneeR);
    p.kneeL = d(p.kneeL, target.kneeL);

    this.body.position.y = this.bodyCenter + p.bodyY;
    if (roll) {
      this.body.quaternion.copy(new Quaternion().setFromAxisAngle(roll.axis, roll.angle));
    } else {
      this.body.rotation.set(p.bodyPitch, 0, p.bodyRoll);
    }
    this.torso.rotation.set((this.opts.hunched ? 0.35 : 0) + p.torsoPitch, p.torsoYaw, 0);
    this.head.rotation.x = p.headPitch;
    this.shoulderR.rotation.set(p.shoulderR[0], p.shoulderR[1], p.shoulderR[2]);
    this.shoulderL.rotation.set(p.shoulderL[0], p.shoulderL[1], p.shoulderL[2]);
    this.elbowR.rotation.x = p.elbowR;
    this.elbowL.rotation.x = p.elbowL;
    this.handR.rotation.x = p.wristR;
    this.hipR.rotation.x = p.hipR;
    this.hipL.rotation.x = p.hipL;
    this.kneeR.rotation.x = Math.max(0, p.kneeR);
    this.kneeL.rotation.x = Math.max(0, p.kneeL);

    if (this.flash > 0) {
      this.flash = Math.max(0, this.flash - dt * 6);
      for (const m of this.materials) {
        if (m === this.weaponMaterial) continue;
        m.emissive.setRGB(this.flash * 0.9, this.flash * 0.75, this.flash * 0.6);
      }
    }
  }

  /** Fade a dead body out. */
  setOpacity(a: number): void {
    for (const m of this.materials) {
      m.transparent = a < 1;
      m.opacity = clamp(a, 0, 1);
    }
  }
}

/** Walking and running: legs swing, arms counter-swing, the body bobs. */
export function locomotionPose(phase: number, gait: number, base: Pose = neutralPose()): Pose {
  const p: Pose = { ...base, shoulderR: [...base.shoulderR], shoulderL: [...base.shoulderL] };
  if (gait <= 0) {
    // Idle: breathe.
    const b = Math.sin(phase * 0.5) * 0.02;
    p.torsoPitch += b;
    p.bodyY += b * 0.5;
    return p;
  }
  const amp = gait >= 2 ? 0.85 : 0.5;
  const s = Math.sin(phase);
  p.hipR += s * amp;
  p.hipL -= s * amp;
  p.kneeR += Math.max(0, -Math.cos(phase)) * amp * 1.3;
  p.kneeL += Math.max(0, Math.cos(phase)) * amp * 1.3;
  p.shoulderL[0] += s * amp * 0.6;
  p.shoulderR[0] -= s * amp * 0.35;
  p.bodyY += -Math.abs(Math.cos(phase)) * (gait >= 2 ? 0.07 : 0.03);
  p.bodyPitch += gait >= 2 ? 0.14 : 0.04;
  p.torsoYaw += s * 0.12;
  return p;
}
