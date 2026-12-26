import { describe, expect, it } from "vitest";
import { botFight } from "./bossbot";

// "Difficult but fair": a player who reads the King's tells and punishes his recovery wins at level 1,
// while one who just mashes attack loses. If tuning breaks either side, these fail.
describe("boss balance", () => {
  it("a careful player who dodges the tells and punishes recovery wins at level 1", () => {
    for (let seed = 1; seed <= 5; seed++) expect(botFight(seed, 300, "careful").won).toBe(true);
  });

  it("a player who only mashes attack loses", () => {
    for (let seed = 1; seed <= 5; seed++) expect(botFight(seed, 300, "greedy").won).toBe(false);
  });

  it("an imperfect player sometimes wins and sometimes dies", () => {
    const results = Array.from({ length: 10 }, (_, i) => botFight(i + 1, 300, "human").won);
    expect(results.some((w) => w)).toBe(true);
    expect(results.some((w) => !w)).toBe(true);
  });
});
