import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, Points, PointsMaterial, Scene, Vector3 } from "three";

interface Burst {
  points: Points;
  velocities: Float32Array;
  life: number;
  maxLife: number;
}

/** Short particle bursts: sparks on hits, a bright flash on parries, embers on blocks. */
export class Effects {
  private bursts: Burst[] = [];
  private pool: Burst[] = [];

  constructor(private scene: Scene) {}

  private acquire(count: number): Burst {
    const free = this.pool.find((b) => (b.points.geometry.getAttribute("position") as BufferAttribute).count === count);
    if (free) {
      this.pool.splice(this.pool.indexOf(free), 1);
      return free;
    }
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(new Float32Array(count * 3), 3));
    const points = new Points(geo, new PointsMaterial({ size: 0.12, transparent: true, blending: AdditiveBlending, depthWrite: false }));
    return { points, velocities: new Float32Array(count * 3), life: 0, maxLife: 0.5 };
  }

  burst(at: Vector3, color: number, count = 24, speed = 5, life = 0.45, size = 0.12): void {
    const b = this.acquire(count);
    const pos = b.points.geometry.getAttribute("position") as BufferAttribute;
    for (let i = 0; i < count; i++) {
      pos.setXYZ(i, at.x, at.y, at.z);
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(Math.random() * 2 - 1);
      const s = speed * (0.4 + Math.random() * 0.6);
      b.velocities[i * 3] = Math.sin(phi) * Math.cos(theta) * s;
      b.velocities[i * 3 + 1] = Math.abs(Math.cos(phi)) * s * 0.8 + 1;
      b.velocities[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * s;
    }
    pos.needsUpdate = true;
    const mat = b.points.material as PointsMaterial;
    mat.color = new Color(color);
    mat.size = size;
    mat.opacity = 1;
    b.life = life;
    b.maxLife = life;
    this.scene.add(b.points);
    this.bursts.push(b);
  }

  update(dt: number): void {
    for (let k = this.bursts.length - 1; k >= 0; k--) {
      const b = this.bursts[k];
      b.life -= dt;
      const pos = b.points.geometry.getAttribute("position") as BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        b.velocities[i * 3 + 1] -= 9 * dt;
        pos.setXYZ(i, pos.getX(i) + b.velocities[i * 3] * dt, pos.getY(i) + b.velocities[i * 3 + 1] * dt, pos.getZ(i) + b.velocities[i * 3 + 2] * dt);
      }
      pos.needsUpdate = true;
      (b.points.material as PointsMaterial).opacity = Math.max(0, b.life / b.maxLife);
      if (b.life <= 0) {
        this.scene.remove(b.points);
        this.bursts.splice(k, 1);
        this.pool.push(b);
      }
    }
  }
}
