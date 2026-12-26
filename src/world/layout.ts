/**
 * Where things are in the Phase 1 slice: the edge of the Whispering Forest.
 * World units are metres. North is -Z. The player starts at the sanctuary in the south
 * and walks north through the glade to the Sunken Courtyard, where the Forgotten King waits.
 */

export interface Point2 {
  x: number;
  z: number;
}

export const WORLD = {
  /** Half the width of the terrain square. */
  halfSize: 190,
  /** Players can't walk past this distance from the centre. */
  playRadius: 132,
  waterLevel: -1.2,
};

export const SANCTUARY = { id: "first-embers", name: "Sanctuary of First Embers", x: 0, z: 72, radius: 9 };

export const LAKE = { x: 52, z: 8, radius: 24 };

export const CHAPEL = { x: -46, z: 2, radius: 11 };

export const ARENA = {
  x: 0,
  z: -82,
  radius: 22,
  floorHeight: -2.5,
  /** The fog gate on the south side of the courtyard. */
  gate: { x: 0, z: -58 },
};

/** The worn path from the sanctuary to the courtyard gate, as a polyline. */
export const PATH: Point2[] = [
  { x: 0, z: 64 },
  { x: -6, z: 40 },
  { x: 4, z: 14 },
  { x: -3, z: -14 },
  { x: 2, z: -40 },
  { x: 0, z: -56 },
];

/** Hollow Thrall camps. Each thrall guards (and returns to) its home point. */
export const THRALL_SPAWNS: Point2[] = [
  { x: -8, z: 36 },
  { x: 10, z: 22 },
  { x: 2, z: 6 },
  { x: -10, z: -6 },
  { x: -42, z: 6 },
  { x: -50, z: -4 },
  { x: 8, z: -30 },
  { x: -4, z: -44 },
];

export const PILGRIM_SATCHEL = { id: "pilgrim-satchel", x: -49, z: -2 };

export interface LoreStone extends Point2 {
  id: string;
  title: string;
  text: string;
}

/** Weathered inscriptions. Environmental storytelling for the slice, all original writing. */
export const LORE_STONES: LoreStone[] = [
  {
    id: "lore-awakening",
    x: 7,
    z: 60,
    title: "Inscription at the Sanctuary Steps",
    text:
      "\"When the sky broke, the ember-keepers carried what fire they could into the hills. " +
      "Those who wake here wake without names. The flame remembers for them.\"",
  },
  {
    id: "lore-chapel",
    x: -40,
    z: 9,
    title: "Inscription in the Ruined Chapel",
    text:
      "\"We prayed to the Dawn and the Dawn did not answer. We prayed to the King and the King answered. " +
      "We should have feared the answer more than the silence.\"",
  },
  {
    id: "lore-courtyard",
    x: 6,
    z: -54,
    title: "Inscription at the Courtyard Gate",
    text:
      "\"Here the last king of Eldoria swore to hold the gate until the gods returned. " +
      "The gods did not return. He is holding it still.\"",
  },
];
