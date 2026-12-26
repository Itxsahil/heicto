import type { Game } from "../core/Game";
import { WORLD } from "../world/layout";
import { mapMarkers, paintTerrain, rotateToView, type MapMarker, type MarkerKind } from "./mapMarkers";
import { el } from "./dom";

const TERRAIN_PX = 256;

const STYLE: Record<MarkerKind, { color: string; size: number; shape: "dot" | "diamond" | "square" | "ring" | "flame" }> = {
  sanctuary: { color: "#ffd27a", size: 6, shape: "flame" },
  brazier: { color: "#8a7a66", size: 4, shape: "square" },
  "brazier-lit": { color: "#ff9a3a", size: 5, shape: "flame" },
  spring: { color: "#7ad8ff", size: 5, shape: "ring" },
  arena: { color: "#e05050", size: 7, shape: "diamond" },
  rift: { color: "#b48cff", size: 7, shape: "ring" },
  lore: { color: "#cfc6b0", size: 3.5, shape: "square" },
  satchel: { color: "#e8c070", size: 3.5, shape: "square" },
  remnant: { color: "#9affc8", size: 5, shape: "diamond" },
  mote: { color: "#ffe8a8", size: 2, shape: "dot" },
  enemy: { color: "#ff5a4a", size: 3, shape: "dot" },
  boss: { color: "#ff2a2a", size: 6, shape: "dot" },
};

function drawMarker(ctx: CanvasRenderingContext2D, m: MapMarker, x: number, y: number, scale: number): void {
  const s = STYLE[m.kind];
  const r = s.size * scale;
  ctx.fillStyle = s.color;
  ctx.strokeStyle = s.color;
  ctx.lineWidth = Math.max(1.5, scale * 1.5);
  ctx.beginPath();
  switch (s.shape) {
    case "dot":
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      break;
    case "ring":
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, r * 0.35, 0, Math.PI * 2);
      ctx.fill();
      break;
    case "square":
      ctx.rect(x - r, y - r, r * 2, r * 2);
      ctx.fill();
      break;
    case "diamond":
      ctx.moveTo(x, y - r * 1.3);
      ctx.lineTo(x + r, y);
      ctx.lineTo(x, y + r * 1.3);
      ctx.lineTo(x - r, y);
      ctx.closePath();
      ctx.fill();
      break;
    case "flame":
      ctx.moveTo(x, y - r * 1.5);
      ctx.quadraticCurveTo(x + r, y, x, y + r);
      ctx.quadraticCurveTo(x - r, y, x, y - r * 1.5);
      ctx.fill();
      break;
  }
}

/**
 * A round minimap in the corner that turns with the camera, and a full map of the depth that opens on M
 * (or a tap on the minimap). Shows the sanctuary, braziers, spring, the boss courtyard or rift, unread
 * inscriptions, the satchel, your lost Aether, health motes, and enemies close enough to hear.
 */
export class Minimap {
  readonly root: HTMLDivElement;
  private small: HTMLCanvasElement;
  private big: HTMLCanvasElement;
  private overlay: HTMLDivElement;
  private terrainImg: HTMLCanvasElement | null = null;
  private terrainFor: Game | null = null;
  /** Metres from centre to edge of the round map. */
  range = 55;
  fullOpen = false;

  constructor(parent: HTMLElement) {
    this.small = el("canvas", { class: "minimap-canvas" });
    this.small.width = 220;
    this.small.height = 220;
    this.root = el("div", { class: "minimap", title: "Map (M)" }, this.small, el("div", { class: "minimap-n", text: "N" }));
    this.root.addEventListener("click", () => this.toggle());
    this.root.addEventListener("touchend", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.toggle();
    });
    this.big = el("canvas", { class: "fullmap-canvas" });
    this.big.width = 900;
    this.big.height = 900;
    const legend = el("div", { class: "fullmap-legend" });
    for (const [kind, text] of [
      ["sanctuary", "Sanctuary"],
      ["brazier-lit", "Lit brazier"],
      ["brazier", "Unlit brazier"],
      ["spring", "Healing spring"],
      ["arena", "Boss courtyard"],
      ["rift", "Rift"],
      ["lore", "Inscription"],
      ["remnant", "Lost Aether"],
      ["enemy", "Enemy nearby"],
    ] as const) {
      const sw = el("span", { class: "legend-swatch" });
      sw.style.background = STYLE[kind].color;
      legend.append(el("div", { class: "legend-row" }, sw, el("span", { text })));
    }
    this.overlay = el(
      "div",
      { class: "fullmap" },
      el("div", { class: "fullmap-title", text: "Map" }),
      this.big,
      legend,
      el("div", { class: "fullmap-hint", text: "M or tap to close" }),
    );
    this.overlay.addEventListener("click", () => this.toggle(false));
    this.overlay.addEventListener("touchend", (e) => {
      e.preventDefault();
      this.toggle(false);
    });
    parent.append(this.root, this.overlay);
  }

  toggle(open = !this.fullOpen): void {
    this.fullOpen = open;
    this.overlay.classList.toggle("show", open);
  }

  /** Bakes the land picture once per depth. */
  private terrainCanvas(game: Game): HTMLCanvasElement | null {
    if (this.terrainFor === game) return this.terrainImg;
    this.terrainFor = game;
    this.terrainImg = null;
    const c = document.createElement("canvas");
    c.width = TERRAIN_PX;
    c.height = TERRAIN_PX;
    const ctx = c.getContext?.("2d");
    if (!ctx || typeof ImageData === "undefined") return null;
    const data = paintTerrain(game, TERRAIN_PX);
    ctx.putImageData(new ImageData(data, TERRAIN_PX, TERRAIN_PX), 0, 0);
    this.terrainImg = c;
    return c;
  }

  update(game: Game): void {
    const ctx = this.small.getContext?.("2d");
    if (!ctx) return;
    const land = this.terrainCanvas(game);
    const markers = mapMarkers(game);
    const p = game.player.position;
    const yaw = game.cameraYaw;
    const W = this.small.width;
    const half = W / 2;
    const ppm = half / this.range; // pixels per metre
    const worldToTex = TERRAIN_PX / (WORLD.halfSize * 2);

    ctx.save();
    ctx.clearRect(0, 0, W, W);
    ctx.beginPath();
    ctx.arc(half, half, half - 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = "#1a1c20";
    ctx.fillRect(0, 0, W, W);
    if (land) {
      // Turn the north-up land picture so that the camera's facing points up.
      ctx.save();
      ctx.translate(half, half);
      ctx.rotate(Math.PI + yaw);
      const s = ppm / worldToTex;
      ctx.scale(s, s);
      ctx.translate(-(p.x + WORLD.halfSize) * worldToTex, -(p.z + WORLD.halfSize) * worldToTex);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(land, 0, 0);
      ctx.restore();
    }
    for (const m of markers) {
      const v = rotateToView(m.x - p.x, m.z - p.z, yaw);
      let x = v.x * ppm;
      let y = v.y * ppm;
      const d = Math.hypot(x, y);
      const edge = half - 10;
      const pinned = d > edge;
      // Far landmarks stick to the rim so you always know which way they lie.
      if (pinned) {
        if (m.kind === "mote" || m.kind === "enemy" || m.kind === "lore" || m.kind === "satchel") continue;
        x *= edge / d;
        y *= edge / d;
      }
      ctx.globalAlpha = pinned ? 0.75 : 1;
      drawMarker(ctx, m, half + x, half + y, pinned ? 0.8 : 1);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
    // The player: an arrow for the body's facing (the map itself turns with the camera).
    const body = game.player.yaw - yaw;
    ctx.save();
    ctx.translate(half, half);
    ctx.rotate(-body);
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#000";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(6, 7);
    ctx.lineTo(0, 3);
    ctx.lineTo(-6, 7);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = "rgba(217,179,106,0.7)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(half, half, half - 2, 0, Math.PI * 2);
    ctx.stroke();
    // The N tag rides the rim.
    const n = rotateToView(0, -1, yaw);
    const tag = this.root.querySelector(".minimap-n") as HTMLElement | null;
    if (tag) {
      tag.style.left = `${50 + n.x * 44}%`;
      tag.style.top = `${50 + n.y * 44}%`;
    }

    if (this.fullOpen) this.drawFull(game, markers, land);
  }

  private drawFull(game: Game, markers: MapMarker[], land: HTMLCanvasElement | null): void {
    const ctx = this.big.getContext?.("2d");
    if (!ctx) return;
    const W = this.big.width;
    // Show the playable land, north up.
    const span = WORLD.playRadius * 2 + 20;
    const ppm = W / span;
    const toPx = (x: number, z: number) => ({ x: W / 2 + x * ppm, y: W / 2 + z * ppm });
    ctx.fillStyle = "#121318";
    ctx.fillRect(0, 0, W, W);
    if (land) {
      const texPerM = TERRAIN_PX / (WORLD.halfSize * 2);
      const sx = (WORLD.halfSize - span / 2) * texPerM;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(land, sx, sx, span * texPerM, span * texPerM, 0, 0, W, W);
    }
    ctx.strokeStyle = "rgba(217,179,106,0.4)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(W / 2, W / 2, WORLD.playRadius * ppm, 0, Math.PI * 2);
    ctx.stroke();
    ctx.font = "20px Palatino, Georgia, serif";
    ctx.textAlign = "center";
    for (const m of markers) {
      const q = toPx(m.x, m.z);
      drawMarker(ctx, m, q.x, q.y, 1.8);
      if (m.label && m.kind !== "lore") {
        ctx.fillStyle = "rgba(236,228,212,0.9)";
        ctx.fillText(m.label, q.x, q.y - 18);
      }
    }
    const p = game.player.position;
    const q = toPx(p.x, p.z);
    ctx.save();
    ctx.translate(q.x, q.y);
    // Yaw 0 faces +z, which is down on a north-up map.
    ctx.rotate(Math.PI - game.player.yaw);
    ctx.fillStyle = "#fff";
    ctx.strokeStyle = "#000";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, -16);
    ctx.lineTo(11, 12);
    ctx.lineTo(0, 5);
    ctx.lineTo(-11, 12);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
    ctx.restore();
  }
}
