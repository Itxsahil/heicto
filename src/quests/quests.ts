import type { GameEvents } from "../core/events";
import { alongPath, ordinal, type Layout } from "../world/layout";

export interface ObjectiveDef {
  id: string;
  text: string;
  optional?: boolean;
  /** How many matching events complete it. */
  count: number;
  /** Which event moves this objective forward, and a filter on its payload. */
  on: keyof GameEvents;
  match?: (payload: never) => boolean;
  /** Where the compass points while this is the current objective. */
  marker?: { x: number; z: number };
}

export interface QuestDef {
  id: string;
  title: string;
  kind: "main" | "side";
  summary: string;
  objectives: ObjectiveDef[];
  rewards: { aether: number; items: { id: string; count: number }[]; maxFlasks?: number };
}

const matchSanctuary = (id: string) => ((p: { sanctuaryId: string }) => p.sanctuaryId === id) as (p: never) => boolean;
const matchKind = (kind: string) => ((p: { kind: string }) => p.kind === kind) as (p: never) => boolean;
const matchLoot = (id: string) => ((p: { id: string }) => p.id === id) as (p: never) => boolean;

/** The quests of one level. Their markers follow the level's generated layout. */
export function questsFor(L: Layout): QuestDef[] {
  const first = L.level === 1;
  const mid = alongPath(L.path, 0.45).p;
  return [
    {
      id: "crownless-throne",
      title: first ? "The Crownless Throne" : `Echoes Below: the ${ordinal(L.level)} Depth`,
      kind: "main",
      summary: first
        ? "You woke at a dead sanctuary with no name and no memory. The path north leads through the Whispering Glade " +
          "to the Sunken Courtyard, where something old still keeps a vow nobody remembers making."
        : "The courtyard floor gave way and you fell into another glade, older and darker. Somewhere ahead an echo of the King " +
          "has taken up the same vow, and he is stronger for it.",
      objectives: [
        { id: "kindle", text: `Kindle the ${L.sanctuary.name}`, count: 1, on: "rested", match: matchSanctuary(L.sanctuary.id), marker: { x: L.sanctuary.x, z: L.sanctuary.z } },
        { id: "thralls", text: "Clear the Whispering Glade of Hollow Thralls", count: 4, on: "enemyKilled", match: matchKind("hollow-thrall"), marker: mid },
        { id: "satchel", text: "Recover the lost pilgrim's satchel in the ruined chapel", optional: true, count: 1, on: "lootFound", match: matchLoot(L.satchel.id), marker: { x: L.satchel.x, z: L.satchel.z } },
        { id: "inscriptions", text: "Read the weathered inscriptions", optional: true, count: L.loreStones.length, on: "loreRead" },
        { id: "king", text: first ? "Face what waits in the Sunken Courtyard" : "Silence the King's echo in the courtyard", count: 1, on: "bossDefeated", match: matchKind("forgotten-king"), marker: { x: L.arena.x, z: L.arena.z } },
      ],
      rewards: { aether: 1000 * L.level, items: [] },
    },
    {
      id: "embers-in-the-dark",
      title: "Embers in the Dark",
      kind: "side",
      summary: "Old ember braziers line the path. Each one you light mends your wounds, and a lit brazier keeps healing anyone who rests beside it.",
      objectives: [{ id: "braziers", text: "Light the ember braziers along the path", count: L.braziers.length, on: "brazierLit", marker: { x: L.braziers[0].x, z: L.braziers[0].z } }],
      rewards: { aether: 300 * L.level, items: [], maxFlasks: 1 },
    },
  ];
}
