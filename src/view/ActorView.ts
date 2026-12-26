import { Vector3 } from "three";
import { clamp, lerp } from "../core/math";
import type { Actor } from "../entities/Actor";
import type { Enemy } from "../entities/Enemy";
import { PLAYER_TUNING, type Player } from "../entities/Player";
import {
  ATTACK_POSES,
  BLOCK_POSE,
  CharacterRig,
  DRINK_POSE,
  KNEEL_POSE,
  PARRY_POSE,
  ROAR_POSE,
  STAGGER_POSE,
  locomotionPose,
  mixPose,
  neutralPose,
  type Pose,
  type RigOptions,
} from "./CharacterRig";

export const RIGS: Record<string, RigOptions> = {
  player: { scale: 1, skin: 0xc99a7c, armor: 0x9ea3ab, cloth: 0x4a3a30, metal: 0xd6d9de, cape: 0x2c3a5a, hood: true, weapon: "longsword" },
  "hollow-thrall": { scale: 0.98, skin: 0x7d8670, armor: 0x5a4a3c, cloth: 0x3a352c, metal: 0x8a5a3a, eyeGlow: 0x9fe0ff, hunched: true, weapon: "rustblade" },
  "blood-empress": { scale: 1.12, skin: 0xd8b8a8, armor: 0x7a1820, cloth: 0x3a0a10, metal: 0xd8d2d8, cape: 0x8a0e18, tiara: true, slender: true, eyeGlow: 0xff3a3a, weapon: "rapier" },
  "eternal-wraith": { scale: 1.55, skin: 0x9aa8b8, armor: 0x2a3440, cloth: 0x1a2230, metal: 0xb8d8e8, hood: true, robe: true, spectral: 0x4ac8ff, eyeGlow: 0x7ae8ff, weapon: "scythe" },
  "wraith-shade": { scale: 1, skin: 0x8898a8, armor: 0x202a34, cloth: 0x141a22, metal: 0x9ab8c8, hood: true, robe: true, spectral: 0x4ac8ff, eyeGlow: 0x7ae8ff, weapon: "rustblade" },
  "forgotten-king": { scale: 1.9, skin: 0x8a8578, armor: 0x55565e, cloth: 0x3a2a24, metal: 0xa8adb5, cape: 0x6a1616, crown: true, eyeGlow: 0xffb050, weapon: "greatsword" },
};

/** Ties one simulated actor to its rig and turns the actor's state into a pose every frame. */
export class ActorView {
  readonly rig: CharacterRig;
  private walkPhase = Math.random() * 10;
  private time = 0;
  private lastHp: number;
  private readonly rollAxis = new Vector3();

  constructor(readonly actor: Actor, rigKey: string) {
    this.rig = new CharacterRig(RIGS[rigKey]);
    this.lastHp = actor.vitals.hp;
  }

  update(dt: number): void {
    const a = this.actor;
    this.time += dt;
    this.rig.root.position.copy(a.position);
    this.rig.root.rotation.y = a.yaw;

    if (a.vitals.hp < this.lastHp) this.rig.hitFlash();
    this.lastHp = a.vitals.hp;

    if (a.faction === "player") this.updatePlayer(a as Player, dt);
    else this.updateEnemy(a as Enemy, dt);
    const v = (a as Player | Enemy).moveVelocity;
    this.rig.capeSway(Math.hypot(v.x, v.z), this.time);
  }

  private attackPose(moveId: string, phase: string, t: number): { pose: Pose; rate: number } {
    const keys = ATTACK_POSES[moveId] ?? ATTACK_POSES.slash;
    if (phase === "windup") return { pose: mixPose(neutralPose(), keys[0], clamp(t * 1.6, 0, 1)), rate: 16 };
    if (phase === "active") return { pose: keys[1], rate: 34 };
    return { pose: mixPose(keys[1], neutralPose(), clamp(t, 0, 1)), rate: 10 };
  }

  private deathPose(deadTime: number): Pose {
    const t = clamp(deadTime / 0.7, 0, 1);
    const p = mixPose(STAGGER_POSE, neutralPose(), 0.3);
    p.bodyPitch = lerp(0, -1.45, t);
    p.bodyY = lerp(0, -0.7, t);
    return p;
  }

  /** Robed spirits float a little above the ground. */
  private hover(e: Enemy): void {
    if (RIGS[e.kind]?.robe) this.rig.root.position.y += 0.25 + Math.sin(this.time * 2) * 0.08;
  }

  private updatePlayer(p: Player, dt: number): void {
    const rig = this.rig;
    rig.flask.visible = p.state === "drink";
    const speed = p.moveVelocity.length();
    this.walkPhase += dt * (p.gait >= 2 ? 11 : 7.5) * clamp(speed / 4, 0.4, 1.3);

    switch (p.state) {
      case "dead":
        rig.apply(this.deathPose(p.deadTime), 8, dt);
        return;
      case "dodge": {
        // Roll around the axis across the direction of travel.
        const v = p.moveVelocity;
        const local = new Vector3(v.x, 0, v.z).applyAxisAngle(new Vector3(0, 1, 0), -p.yaw);
        const backstep = speed < 0.1 || local.z < -0.5 * local.length();
        const total = backstep ? PLAYER_TUNING.backstepTime : PLAYER_TUNING.dodgeTime;
        const t = clamp(p.stateTime / total, 0, 1);
        if (backstep) {
          const pose = mixPose(neutralPose(), STAGGER_POSE, 0.4);
          pose.bodyY = Math.sin(t * Math.PI) * 0.15;
          rig.apply(pose, 20, dt);
        } else {
          this.rollAxis.set(local.z, 0, -local.x).normalize();
          const crouch = { ...neutralPose(), bodyY: -0.4, hipL: -1.2, hipR: -1.2, kneeL: 1.8, kneeR: 1.8, torsoPitch: 0.6, shoulderR: [-1.2, 0, 0] as [number, number, number], shoulderL: [-1.2, 0, 0] as [number, number, number] };
          rig.apply(crouch, 30, dt, { axis: this.rollAxis, angle: t * Math.PI * 2 });
        }
        return;
      }
      case "attack": {
        const move = p.attack.move;
        if (move) {
          const { pose, rate } = this.attackPose(move.id, p.attack.phase, p.attack.phaseProgress);
          rig.apply(pose, rate, dt);
          rig.setWeaponGlow(move.heavy && p.attack.phase === "windup" ? 0.6 * p.attack.phaseProgress : 0);
        }
        return;
      }
      case "parry":
        rig.apply(p.stateTime < 0.3 ? PARRY_POSE : neutralPose(), p.stateTime < 0.3 ? 30 : 10, dt);
        return;
      case "stagger":
        rig.apply(STAGGER_POSE, 18, dt);
        return;
      case "drink":
        rig.apply(locomotionPose(this.walkPhase, speed > 0.2 ? 1 : 0, DRINK_POSE), 10, dt);
        return;
      case "move":
        rig.setWeaponGlow(0);
        rig.apply(locomotionPose(this.walkPhase, p.gait, p.blocking ? BLOCK_POSE : neutralPose()), p.blocking ? 18 : 10, dt);
        return;
    }
  }

  private updateEnemy(e: Enemy, dt: number): void {
    const rig = this.rig;
    rig.root.visible = e.active;
    if (!e.active) return;
    const speed = e.moveVelocity.length();
    this.walkPhase += dt * (e.gait >= 2 ? 9 : 6) * clamp(speed / 3, 0.4, 1.3);

    if (!e.alive) {
      rig.apply(this.deathPose(e.deadTime), 8, dt);
      rig.setOpacity(1 - clamp((e.deadTime - 2.5) / 1.5, 0, 1));
      rig.setEyeGlow(0);
      return;
    }
    const brainState = e.brain.state;
    // Fade out while the Wraith blinks.
    rig.setOpacity(brainState === "blink" ? 0.08 : RIGS[e.kind]?.spectral !== undefined ? 0.78 : 1);
    if (brainState === "backstep") {
      rig.apply(mixPose(STAGGER_POSE, neutralPose(), 0.5), 20, dt);
      return;
    }
    if (e.def.boss) {
      if (brainState === "dormant") {
        rig.apply(KNEEL_POSE, 6, dt);
        rig.setEyeGlow(0.1);
        return;
      }
      if (brainState === "intro") {
        rig.apply(ROAR_POSE, 2.5, dt);
        rig.setEyeGlow(2.5);
        return;
      }
      if (brainState === "roar") {
        rig.apply(ROAR_POSE, 10, dt);
        rig.setEyeGlow(4);
        rig.setWeaponGlow(1.2, 0xff3010);
        return;
      }
      if (brainState === "guard") {
        rig.apply(locomotionPose(this.walkPhase, 1, BLOCK_POSE), 12, dt);
        rig.setWeaponGlow(0.4, 0x6aa0ff);
        return;
      }
    }

    if (e.staggerTime > 0) {
      rig.apply(STAGGER_POSE, 16, dt);
      rig.setWeaponGlow(0);
      rig.setEyeGlow(0.3);
      return;
    }

    const move = e.attack.move;
    if (move) {
      const { pose, rate } = this.attackPose(move.id, e.attack.phase, e.attack.phaseProgress);
      rig.apply(pose, rate, dt);
      // Tells: the blade and eyes light up through the wind-up so every attack reads in advance.
      const windup = e.attack.phase === "windup" ? e.attack.phaseProgress : 0;
      rig.setWeaponGlow(windup * (move.heavy ? 1.4 : 0.7), move.unblockable ? 0xff2020 : 0xff7a2a);
      rig.setEyeGlow(1 + windup * 3);
      return;
    }
    rig.setWeaponGlow(e.phase === 2 ? 0.25 : 0, 0xff3010);
    rig.setEyeGlow(e.phase === 2 ? 2 : 1);
    // Bosses carry their weapon low and out to the side between attacks, so it never sits in your way.
    const base = e.def.boss ? { ...neutralPose(), shoulderR: [-0.05, 0, -0.38] as [number, number, number], wristR: 1.45 } : neutralPose();
    rig.apply(locomotionPose(this.walkPhase, e.gait, base), 10, dt);
    this.hover(e);
  }
}
