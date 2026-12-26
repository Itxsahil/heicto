import { PerspectiveCamera, Vector3 } from "three";
import type { Game } from "../core/Game";
import { clamp, damp, dampAngle, yawOf } from "../core/math";

/**
 * Over-the-shoulder orbit camera. Free look normally; on lock-on it swings behind the player
 * to frame the target. Never dips under the ground, and shakes on heavy hits.
 */
export class ThirdPersonCamera {
  yaw = Math.PI;
  pitch = 0.32;
  distance = 5.2;
  private shake = 0;
  private readonly focus = new Vector3();
  private readonly desired = new Vector3();
  /** Vertical look speed relative to horizontal. */
  verticalScale = 0.8;
  invertY = false;
  shakeScale = 1;
  /** 0 = instant, up to about 0.8 = very smooth. */
  smoothing = 0.25;
  private targetYaw = Math.PI;
  private targetPitch = 0.32;

  constructor(readonly camera: PerspectiveCamera) {}

  addShake(amount: number): void {
    this.shake = Math.min(1, this.shake + amount * this.shakeScale);
  }

  snapBehind(yaw: number): void {
    this.yaw = this.targetYaw = yaw;
    this.pitch = this.targetPitch = 0.32;
  }

  update(dt: number, game: Game, lookX: number, lookY: number): void {
    const p = game.player;
    const target = p.lockTarget;

    if (target) {
      // Frame both: look from behind the player toward the target.
      const toTarget = yawOf(target.position.x - p.position.x, target.position.z - p.position.z);
      this.yaw = dampAngle(this.yaw, toTarget, 7, dt);
      const tall = target.height > 2.5;
      this.pitch = damp(this.pitch, tall ? 0.42 : 0.28, 5, dt);
      this.targetYaw = this.yaw;
      this.targetPitch = this.pitch;
    } else {
      // Input moves a target; the camera follows it with optional smoothing.
      this.targetYaw -= lookX;
      this.targetPitch = clamp(this.targetPitch + lookY * this.verticalScale * (this.invertY ? -1 : 1), -0.35, 1.15);
      const rate = this.smoothing <= 0.01 ? 1000 : 40 * Math.pow(1 - Math.min(0.9, this.smoothing), 2) + 4;
      this.yaw = dampAngle(this.yaw, this.targetYaw, rate, dt);
      this.pitch = damp(this.pitch, this.targetPitch, rate, dt);
    }
    game.cameraYaw = this.yaw;

    const bossClose = game.bossFightActive;
    const wantDist = bossClose ? 7.2 : this.distance;

    this.focus.set(p.position.x, p.position.y + 1.55, p.position.z);
    // The camera sits behind the player: opposite to the yaw direction.
    const cosP = Math.cos(this.pitch);
    this.desired.set(
      this.focus.x - Math.sin(this.yaw) * cosP * wantDist,
      this.focus.y + Math.sin(this.pitch) * wantDist,
      this.focus.z - Math.cos(this.yaw) * cosP * wantDist,
    );
    // Shoulder offset to the right, so the player doesn't block the view.
    this.desired.x += Math.cos(this.yaw) * -0.55;
    this.desired.z += -Math.sin(this.yaw) * -0.55;

    // Stay above the ground.
    const ground = game.terrain.heightAt(this.desired.x, this.desired.z) + 0.45;
    if (this.desired.y < ground) this.desired.y = ground;

    const cam = this.camera;
    cam.position.x = damp(cam.position.x, this.desired.x, 14, dt);
    cam.position.y = damp(cam.position.y, this.desired.y, 14, dt);
    cam.position.z = damp(cam.position.z, this.desired.z, 14, dt);

    const look = this.focus.clone();
    if (target) look.lerp(new Vector3(target.position.x, target.position.y + target.height * 0.5, target.position.z), 0.35);

    if (this.shake > 0) {
      const s = this.shake * this.shake * 0.25;
      look.x += (Math.random() - 0.5) * s;
      look.y += (Math.random() - 0.5) * s;
      this.shake = Math.max(0, this.shake - dt * 2.5);
    }
    cam.lookAt(look);
  }
}
