import {
  BoxGeometry,
  CapsuleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  SphereGeometry,
  Vector3,
  DoubleSide,
  type Material,
} from "three";
import { clamp, damp, lerp } from "../core/math";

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
  weapon: "longsword" | "rustblade" | "greatsword";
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

export const BLOCK_POSE = P({ shoulderR: [-1.25, 0, 0.35], elbowR: -0.9, wristR: 0.2, shoulderL: [-1.1, 0, -0.2], elbowL: -1.2, torsoYaw: 0.15 });
export const PARRY_POSE = P({ shoulderR: [-1.65, 0, 0.95], elbowR: -0.3, wristR: 0.4, torsoYaw: 0.45, bodyPitch: -0.05 });
export const STAGGER_POSE = P({ torsoPitch: -0.45, headPitch: -0.4, shoulderR: [-0.3, 0, -0.8], shoulderL: [-0.3, 0, 0.8], bodyPitch: -0.15, bodyY: -0.05, hipL: -0.3, kneeR: 0.4 });
export const DRINK_POSE = P({ shoulderL: [-2.3, 0, -0.35], elbowL: -2.0, headPitch: -0.35, shoulderR: [0.1, 0, -0.2] });
export const KNEEL_POSE = P({ bodyY: -0.55, hipR: -1.5, kneeR: 1.6, hipL: 0.2, kneeL: 1.9, torsoPitch: 0.25, headPitch: 0.45, shoulderR: [-0.9, 0, -0.1], elbowR: -0.2, wristR: 0.2, shoulderL: [-0.6, 0, 0.1] });
export const ROAR_POSE = P({ torsoPitch: -0.5, headPitch: -0.6, shoulderR: [-0.6, 0, -1.4], shoulderL: [-0.6, 0, 1.4], elbowR: -0.3, elbowL: -0.3, bodyY: -0.1 });

/** A low-poly humanoid made of simple shapes, animated procedurally. */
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

  pose: Pose = neutralPose();
  private flash = 0;
  private readonly bodyCenter: number;

  constructor(readonly opts: RigOptions) {
    const s = opts.scale;
    const mat = (color: number, rough = 0.85, metal = 0): MeshStandardMaterial => {
      const m = new MeshStandardMaterial({ color, roughness: rough, metalness: metal, flatShading: true });
      this.materials.push(m);
      return m;
    };
    const skin = mat(opts.skin);
    const armor = mat(opts.armor, 0.55, 0.45);
    const cloth = mat(opts.cloth);
    this.weaponMaterial = new MeshStandardMaterial({ color: opts.metal, roughness: 0.35, metalness: 0.8, flatShading: true, emissive: new Color(0x000000) });
    this.materials.push(this.weaponMaterial);

    const add = (parent: Group, geo: ConstructorParameters<typeof Mesh>[0], m: Material, x = 0, y = 0, z = 0) => {
      const mesh = new Mesh(geo, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      parent.add(mesh);
      return mesh;
    };

    // The body pivots at its centre of mass so rolls and falls look right.
    this.bodyCenter = 0.92;
    this.root.add(this.body);
    this.body.position.y = this.bodyCenter;
    this.body.add(this.hips);
    this.hips.position.y = 0.03;

    add(this.hips, new BoxGeometry(0.34, 0.2, 0.22), cloth);
    // Tabard/skirt.
    add(this.hips, new CylinderGeometry(0.2, 0.28, 0.34, 6, 1, true), cloth, 0, -0.18, 0).material = cloth;

    this.hips.add(this.torso);
    this.torso.position.y = 0.08;
    add(this.torso, new BoxGeometry(0.42, 0.5, 0.25), armor, 0, 0.3, 0);
    add(this.torso, new BoxGeometry(0.36, 0.2, 0.27), cloth, 0, 0.08, 0);
    // Pauldrons.
    add(this.torso, new SphereGeometry(0.11, 6, 4), armor, 0.25, 0.52, 0);
    add(this.torso, new SphereGeometry(0.11, 6, 4), armor, -0.25, 0.52, 0);

    this.torso.add(this.head);
    this.head.position.y = 0.6;
    add(this.head, new BoxGeometry(0.08, 0.08, 0.08), skin, 0, 0.02, 0); // neck
    add(this.head, new SphereGeometry(0.13, 7, 5), skin, 0, 0.15, 0.01);
    if (opts.hood) {
      add(this.head, new ConeGeometry(0.19, 0.38, 7), cloth, 0, 0.22, -0.03);
    }
    if (opts.eyeGlow !== undefined) {
      const eye = new MeshStandardMaterial({ color: 0x111111, emissive: new Color(opts.eyeGlow), emissiveIntensity: 1.2 });
      (this as { eyeMaterial: MeshStandardMaterial | null }).eyeMaterial = eye;
      add(this.head, new BoxGeometry(0.04, 0.02, 0.02), eye, 0.05, 0.17, 0.12);
      add(this.head, new BoxGeometry(0.04, 0.02, 0.02), eye, -0.05, 0.17, 0.12);
    }
    if (opts.crown) {
      const gold = mat(0x8a6a2a, 0.4, 0.9);
      const crown = add(this.head, new CylinderGeometry(0.15, 0.14, 0.08, 8, 1, true), gold, 0, 0.29, 0);
      crown.material = gold;
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        add(this.head, new ConeGeometry(0.025, 0.1, 4), gold, Math.sin(a) * 0.14, 0.37, Math.cos(a) * 0.14);
      }
      // Helm face plate.
      add(this.head, new BoxGeometry(0.24, 0.2, 0.05), armor, 0, 0.13, 0.12);
    }
    if (opts.cape !== undefined) {
      const capeMat = new MeshStandardMaterial({ color: opts.cape, roughness: 0.95, side: DoubleSide, flatShading: true });
      this.materials.push(capeMat);
      const cape = new Mesh(new PlaneGeometry(0.5, 1.1, 1, 3), capeMat);
      cape.position.set(0, 0.05, -0.15);
      cape.rotation.x = 0.12;
      cape.castShadow = true;
      this.torso.add(cape);
    }

    // Arms hang down from the shoulders. The character faces +Z, so its right side is -X.
    const arm = (shoulder: Group, elbow: Group, hand: Group, side: number) => {
      this.torso.add(shoulder);
      shoulder.position.set(0.27 * side, 0.5, 0);
      add(shoulder, new CapsuleGeometry(0.055, 0.22, 2, 6), armor, 0, -0.15, 0);
      shoulder.add(elbow);
      elbow.position.y = -0.3;
      add(elbow, new CapsuleGeometry(0.05, 0.2, 2, 6), skin, 0, -0.13, 0);
      elbow.add(hand);
      hand.position.y = -0.28;
      add(hand, new BoxGeometry(0.08, 0.08, 0.08), armor);
    };
    arm(this.shoulderR, this.elbowR, this.handR, -1);
    arm(this.shoulderL, this.elbowL, this.handL, 1);

    const leg = (hip: Group, knee: Group, side: number) => {
      this.hips.add(hip);
      hip.position.set(0.11 * side, -0.06, 0);
      add(hip, new CapsuleGeometry(0.07, 0.3, 2, 6), cloth, 0, -0.22, 0);
      hip.add(knee);
      knee.position.y = -0.44;
      add(knee, new CapsuleGeometry(0.06, 0.3, 2, 6), armor, 0, -0.2, 0);
      add(knee, new BoxGeometry(0.11, 0.07, 0.22), armor, 0, -0.42, 0.04);
    };
    leg(this.hipR, this.kneeR, -1);
    leg(this.hipL, this.kneeL, 1);

    this.handR.add(this.weapon);
    this.buildWeapon(opts.weapon);

    this.flask = new Mesh(new CylinderGeometry(0.04, 0.05, 0.12, 6), new MeshStandardMaterial({ color: 0xffa040, emissive: new Color(0xff6a10), emissiveIntensity: 0.9 }));
    this.flask.position.set(0, -0.05, 0.03);
    this.flask.visible = false;
    this.handL.add(this.flask);

    if (opts.hunched) {
      this.torso.rotation.x = 0.35;
    }
    this.root.scale.setScalar(s);
  }

  private buildWeapon(kind: RigOptions["weapon"]): void {
    const w = this.weapon;
    const m = this.weaponMaterial;
    const grip = new MeshStandardMaterial({ color: 0x3a2a1c, roughness: 0.9, flatShading: true });
    this.materials.push(grip);
    const len = kind === "greatsword" ? 1.5 : kind === "rustblade" ? 0.75 : 0.95;
    const width = kind === "greatsword" ? 0.11 : 0.055;
    const add = (geo: ConstructorParameters<typeof Mesh>[0], mat: Material, z: number) => {
      const mesh = new Mesh(geo, mat);
      mesh.position.z = z;
      mesh.castShadow = true;
      w.add(mesh);
    };
    add(new CylinderGeometry(0.022, 0.022, 0.2, 5).rotateX(Math.PI / 2), grip, 0);
    add(new BoxGeometry(width * 3.2, 0.03, 0.04), m, 0.11);
    add(new BoxGeometry(width, 0.014, len), m, 0.13 + len / 2);
    add(new ConeGeometry(width * 0.72, 0.12, 4).rotateX(Math.PI / 2), m, 0.13 + len + 0.05);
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
