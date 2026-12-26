import { ACESFilmicToneMapping, HalfFloatType, PCFSoftShadowMap, PMREMGenerator, PerspectiveCamera, SRGBColorSpace, Scene, Vector2, Vector3, WebGLRenderTarget, WebGLRenderer } from "three";
import { BokehPass } from "three/examples/jsm/postprocessing/BokehPass.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import type { GraphicsSettings } from "../app/settings";
import type { Game } from "../core/Game";
import { ActorView } from "./ActorView";
import { Effects } from "./Effects";
import { ThirdPersonCamera } from "./ThirdPersonCamera";
import { GradeShader } from "./grade";
import { WorldView, makeSky } from "./WorldView";

/** Owns the WebGL renderer and draws the game's state every frame. */
export class SceneView {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera: PerspectiveCamera;
  readonly cam: ThirdPersonCamera;
  private composer: EffectComposer | null = null;
  private grade: ShaderPass | null = null;
  private bokeh: BokehPass | null = null;
  private time = 0;
  private world: WorldView;
  private actors: ActorView[] = [];
  private effects: Effects;
  private unsub: (() => void)[] = [];

  constructor(
    canvas: HTMLCanvasElement,
    private game: Game,
    private gfx: GraphicsSettings,
  ) {
    this.renderer = new WebGLRenderer({ canvas, antialias: gfx.antialias, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, gfx.maxPixelRatio));
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = gfx.shadows > 0;
    this.renderer.shadowMap.type = PCFSoftShadowMap;

    this.camera = new PerspectiveCamera(60, 1, 0.1, 900);
    this.cam = new ThirdPersonCamera(this.camera);
    this.cam.snapBehind(game.cameraYaw);

    this.world = new WorldView(this.scene, game, gfx);

    // Image-based lighting: render the sky once into an environment map, so every PBR surface
    // (armour, wet stone, water, leaves) picks up the sky's colour and reflections.
    try {
      const pmrem = new PMREMGenerator(this.renderer);
      const envScene = new Scene();
      envScene.add(makeSky(game.bossSpec.arena));
      this.scene.environment = pmrem.fromScene(envScene, 0.02).texture;
      this.scene.environmentIntensity = game.bossSpec.arena.sunElevation < 0 ? 0.4 : 0.65;
      this.world.hemi.intensity = 0.55;
      pmrem.dispose();
    } catch (err) {
      console.warn("[view] environment lighting unavailable", err);
    }
    this.effects = new Effects(this.scene);

    this.addActor(new ActorView(game.player, "player"));
    for (const e of game.enemies) this.addActor(new ActorView(e, e.kind));

    if (gfx.bloom || gfx.grade || gfx.ao || gfx.dof) {
      try {
        this.buildComposer(gfx, game);
      } catch (err) {
        // Older devices may lack a feature a pass needs. Fall back to the plain picture.
        console.warn("[view] post-processing unavailable", err);
        this.composer = null;
      }
    }

    const ev = game.events;
    this.unsub.push(
      ev.on("hit", (e) => {
        this.effects.burst(e.position, e.critical ? 0xffe070 : 0xff7040, e.critical ? 48 : 22, e.critical ? 8 : 5);
        if (e.target === game.player) this.cam.addShake(0.5);
        else if (e.critical) this.cam.addShake(0.45);
        else this.cam.addShake(0.12);
      }),
      ev.on("blocked", (e) => {
        const at = e.target.position.clone();
        at.y += 1.3;
        this.effects.burst(at, 0xffd890, 14, 4, 0.3, 0.08);
        this.cam.addShake(e.guardBroken ? 0.5 : 0.15);
      }),
      ev.on("parried", (e) => {
        const at = e.parrier.position.clone().lerp(e.attacker.position, 0.5);
        at.y += 1.4;
        this.effects.burst(at, 0xffffff, 40, 7, 0.4, 0.14);
        this.cam.addShake(0.3);
      }),
      ev.on("swing", (e) => {
        if (e.actor === game.boss) {
          const move = game.boss.attack.move;
          if (move?.shape === "circle") {
            this.effects.burst(game.boss.position.clone().setY(game.boss.position.y + 0.2), 0xd8b890, 60, 9, 0.6, 0.18);
            this.cam.addShake(0.6);
          }
        }
      }),
      ev.on("bossPhaseChanged", () => this.cam.addShake(0.9)),
      ev.on("rested", () => {
        const s = new Vector3(0, 0, 0).copy(game.player.position);
        s.y += 1;
        this.effects.burst(s, 0xffb060, 40, 3, 0.9, 0.1);
      }),
      ev.on("playerRespawned", () => this.cam.snapBehind(game.cameraYaw)),
    );
  }

  /**
   * The finishing chain, in the order a film camera would see it: soft contact shadows (AO), light
   * glowing past bright edges (bloom), a softened far distance (depth of field), then tone mapping and
   * a colour grade with a vignette and grain.
   */
  private buildComposer(gfx: GraphicsSettings, game: Game): void {
    const size = this.renderer.getDrawingBufferSize(new Vector2());
    // Multisampled, high-precision buffer so edges stay smooth and bright light doesn't clip early.
    const target = new WebGLRenderTarget(size.x, size.y, { type: HalfFloatType, samples: gfx.antialias ? 4 : 0 });
    const composer = new EffectComposer(this.renderer, target);
    composer.addPass(new RenderPass(this.scene, this.camera));
    if (gfx.ao) {
      const ao = new GTAOPass(this.scene, this.camera, size.x, size.y);
      ao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.4, thickness: 1.2, scale: 1.1, samples: gfx.dof ? 16 : 12 });
      ao.blendIntensity = 0.85;
      composer.addPass(ao);
    }
    if (gfx.bloom) composer.addPass(new UnrealBloomPass(new Vector2(size.x / 2, size.y / 2), 0.32, 0.55, 0.88));
    if (gfx.dof) {
      this.bokeh = new BokehPass(this.scene, this.camera, { focus: 6, aperture: 0.00012, maxblur: 0.0045 });
      composer.addPass(this.bokeh);
    }
    composer.addPass(new OutputPass());
    if (gfx.grade) {
      const grade = new ShaderPass(GradeShader);
      const t = game.bossSpec.arena;
      if (t.sunElevation < 0) {
        // Night: colder, darker corners.
        grade.uniforms.warm.value.set(1.0, 1.0, 1.0);
        grade.uniforms.cool.value.set(0.88, 0.96, 1.1);
        grade.uniforms.vignette.value = 0.42;
        grade.uniforms.saturation.value = 0.8;
      } else if (t.sunElevation < 5) {
        // Low red sun: warmer highlights.
        grade.uniforms.warm.value.set(1.08, 0.98, 0.9);
      }
      composer.addPass(grade);
      this.grade = grade;
    }
    this.composer = composer;
  }

  private addActor(v: ActorView): void {
    this.actors.push(v);
    this.scene.add(v.rig.root);
  }

  resize(width: number, height: number): void {
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.composer?.setSize(width, height);
  }

  render(dt: number, lookX: number, lookY: number): void {
    this.cam.update(dt, this.game, lookX, lookY);
    for (const a of this.actors) a.update(dt);
    this.world.update(dt, this.camera.position);
    this.effects.update(dt);
    this.time += dt;
    if (this.grade) this.grade.uniforms.time.value = this.time;
    if (this.bokeh) {
      // Keep the hero sharp and let the far distance soften.
      const focus = this.camera.position.distanceTo(this.game.player.position);
      (this.bokeh.uniforms as Record<string, { value: number }>).focus.value = focus;
    }
    if (this.composer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    for (const u of this.unsub) u();
    this.renderer.dispose();
  }

  get graphics(): GraphicsSettings {
    return this.gfx;
  }
}
