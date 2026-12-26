import type { GameEvents } from "../core/events";
import { LORE_STONES, PILGRIM_SATCHEL, SANCTUARY } from "../world/layout";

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
  rewards: { aether: number; items: { id: string; count: number }[] };
}

export const QUESTS: QuestDef[] = [
  {
    id: "crownless-throne",
    title: "The Crownless Throne",
    kind: "main",
    summary:
      "You woke at a dead sanctuary with no name and no memory. The path north leads through the Whispering Glade " +
      "to the Sunken Courtyard, where something old still keeps a vow nobody remembers making.",
    objectives: [
      {
        id: "kindle",
        text: "Kindle the Sanctuary of First Embers",
        count: 1,
        on: "rested",
        match: ((p: { sanctuaryId: string }) => p.sanctuaryId === SANCTUARY.id) as (p: never) => boolean,
        marker: { x: SANCTUARY.x, z: SANCTUARY.z },
      },
      {
        id: "thralls",
        text: "Clear the Whispering Glade of Hollow Thralls",
        count: 4,
        on: "enemyKilled",
        match: ((p: { kind: string }) => p.kind === "hollow-thrall") as (p: never) => boolean,
        marker: { x: 0, z: 10 },
      },
      {
        id: "satchel",
        text: "Recover the lost pilgrim's satchel in the ruined chapel",
        optional: true,
        count: 1,
        on: "itemGained",
        match: ((p: { itemId: string }) => p.itemId === "pilgrims-ring") as (p: never) => boolean,
        marker: { x: PILGRIM_SATCHEL.x, z: PILGRIM_SATCHEL.z },
      },
      {
        id: "inscriptions",
        text: "Read the weathered inscriptions",
        optional: true,
        count: LORE_STONES.length,
        on: "loreRead",
      },
      {
        id: "king",
        text: "Face what waits in the Sunken Courtyard",
        count: 1,
        on: "bossDefeated",
        match: ((p: { kind: string }) => p.kind === "forgotten-king") as (p: never) => boolean,
        marker: { x: 0, z: -82 },
      },
    ],
    rewards: { aether: 1000, items: [] },
  },
];
