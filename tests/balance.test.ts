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
    const results = Array.from({ length: 16 }, (_, i) => botFight(i + 1, 300, "human").won);
    expect(results.some((w) => w)).toBe(true);
    expect(results.some((w) => !w)).toBe(true);
  });
});

describe("deeper bosses", () => {
  for (const [level, name] of [
    [2, "the Blood Empress"],
    [3, "the Eternal Wraith"],
  ] as const) {
    it(`${name} can be beaten at level 1 by careful play, and punishes mashing`, () => {
      const careful = Array.from({ length: 5 }, (_, i) => botFight(i + 1, 300, "careful", level).won);
      expect(careful.filter(Boolean).length).toBeGreaterThanOrEqual(4);
      for (let seed = 1; seed <= 3; seed++) expect(botFight(seed, 300, "greedy", level).won).toBe(false);
    });
  }
});
