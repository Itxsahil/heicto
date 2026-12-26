// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { ENEMY_RADAR, mapMarkers, paintTerrain, rotateToView } from "../src/ui/mapMarkers";
import { makeGame } from "./helpers";

describe("map", () => {
  it("puts the way the camera faces at the top of the minimap", () => {
    // Yaw π faces north (-z). Something 10 m north should be straight up.
    const up = rotateToView(0, -10, Math.PI);
    expect(up.x).toBeCloseTo(0);
    expect(up.y).toBeCloseTo(-10);
    // Facing north, east (+x) is to the right.
    const right = rotateToView(10, 0, Math.PI);
    expect(right.x).toBeCloseTo(10);
    expect(right.y).toBeCloseTo(0);
    // Facing east (yaw π/2), north is to the left.
    const north = rotateToView(0, -10, Math.PI / 2);
    expect(north.x).toBeCloseTo(-10);
    expect(north.y).toBeCloseTo(0);
  });

  it("shows landmarks, and only enemies close enough to hear", () => {
    const g = makeGame(5, 1);
    const kinds = mapMarkers(g).map((m) => m.kind);
    expect(kinds).toContain("sanctuary");
    expect(kinds).toContain("spring");
    expect(kinds).toContain("arena");
    expect(kinds.filter((k) => k === "brazier")).toHaveLength(3);
    const p = g.player.position;
    for (const m of mapMarkers(g)) {
      if (m.kind === "enemy" || m.kind === "boss") expect(Math.hypot(m.x - p.x, m.z - p.z)).toBeLessThanOrEqual(ENEMY_RADAR);
    }
    // Put the player next to the first thrall: it now shows.
    const thrall = g.enemies.find((e) => e !== g.boss && e.active)!;
    p.set(thrall.position.x + 5, p.y, thrall.position.z);
    expect(mapMarkers(g).some((m) => m.kind === "enemy")).toBe(true);
  });

  it("marks lit braziers and swaps the courtyard for the rift after the boss", () => {
    const g = makeGame(6, 2);
    g.lightBrazier(g.layout.braziers[0].id);
    const kinds = mapMarkers(g).map((m) => m.kind);
    expect(kinds).toContain("brazier-lit");
    g.bossDefeated = true;
    const after = mapMarkers(g).map((m) => m.kind);
    expect(after).toContain("rift");
    expect(after).not.toContain("arena");
  });

  it("paints a full picture of the land", () => {
    const g = makeGame(7, 1);
    const img = paintTerrain(g, 32);
    expect(img.length).toBe(32 * 32 * 4);
    for (let i = 3; i < img.length; i += 4) expect(img[i]).toBe(255);
  });
});

describe("minimap widget", () => {
  it("builds, updates and toggles without a drawing context", async () => {
    const { Minimap } = await import("../src/ui/Minimap");
    const g = makeGame(8, 1);
    const host = document.createElement("div");
    const m = new Minimap(host);
    expect(() => m.update(g)).not.toThrow();
    m.toggle();
    expect(m.fullOpen).toBe(true);
    expect(() => m.update(g)).not.toThrow();
    m.toggle();
    expect(m.fullOpen).toBe(false);
  });
});
