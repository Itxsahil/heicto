export type ItemCategory = "weapon" | "ring" | "consumable" | "material" | "quest";
export type Rarity = "common" | "uncommon" | "rare" | "epic" | "legendary" | "mythical";

export interface ItemDef {
  id: string;
  name: string;
  category: ItemCategory;
  rarity: Rarity;
  description: string;
  stackable: boolean;
  maxStack: number;
  /** Stat effects when equipped. */
  stats?: {
    attack?: number;
    staminaRegen?: number;
    maxHp?: number;
  };
}

export const RARITY_ORDER: Rarity[] = ["common", "uncommon", "rare", "epic", "legendary", "mythical"];

export const RARITY_COLOR: Record<Rarity, string> = {
  common: "#cfc8b8",
  uncommon: "#7fbf6a",
  rare: "#5aa2e6",
  epic: "#b07ae8",
  legendary: "#e8a94a",
  mythical: "#e8564a",
};

export const ITEMS: Record<string, ItemDef> = {
  "pilgrim-longsword": {
    id: "pilgrim-longsword",
    name: "Pilgrim's Longsword",
    category: "weapon",
    rarity: "common",
    description: "A plain, well-balanced blade carried by those who walked to the sanctuary. Its edge has been kept by someone who expected to need it.",
    stackable: false,
    maxStack: 1,
    stats: { attack: 58 },
  },
  "ember-flask": {
    id: "ember-flask",
    name: "Ember Flask",
    category: "consumable",
    rarity: "uncommon",
    description: "A clay flask holding a sip of sanctuary fire. Drinking it mends wounds. Refills when you rest at a sanctuary.",
    stackable: false,
    maxStack: 1,
  },
  "hollow-bone": {
    id: "hollow-bone",
    name: "Hollow Bone",
    category: "material",
    rarity: "common",
    description: "Light, brittle bone from a Hollow Thrall. Smiths of the old kingdom ground it into tempering ash.",
    stackable: true,
    maxStack: 99,
  },
  "pilgrims-ring": {
    id: "pilgrims-ring",
    name: "Pilgrim's Ring",
    category: "ring",
    rarity: "rare",
    description: "A worn copper ring engraved with a road that never ends. The wearer catches their breath faster.",
    stackable: false,
    maxStack: 1,
    stats: { staminaRegen: 0.25 },
  },
  "ember-shard": {
    id: "ember-shard",
    name: "Ember Shard",
    category: "consumable",
    rarity: "uncommon",
    description: "A splinter of sanctuary fire that never cooled. Crush it to mend a large part of your wounds at once. Use it from the inventory.",
    stackable: true,
    maxStack: 9,
  },
  "crown-shard": {
    id: "crown-shard",
    name: "Shard of the Fallen Crown",
    category: "quest",
    rarity: "legendary",
    description: "A sliver of the Forgotten King's crown, still warm. Something inside it is listening. Each echo of the King you defeat adds another.",
    stackable: true,
    maxStack: 99,
  },
};

export function itemDef(id: string): ItemDef {
  const def = ITEMS[id];
  if (!def) throw new Error(`Unknown item: ${id}`);
  return def;
}
