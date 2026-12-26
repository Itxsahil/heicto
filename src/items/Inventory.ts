import { ITEMS, RARITY_ORDER, itemDef, type ItemCategory, type ItemDef } from "./items";

export interface ItemStack {
  id: string;
  count: number;
}

export type EquipSlot = "weapon" | "ring";

export interface InventoryData {
  stacks: ItemStack[];
  equipped: Partial<Record<EquipSlot, string>>;
}

const CATEGORY_ORDER: ItemCategory[] = ["weapon", "ring", "consumable", "material", "quest"];

/** Slot-limited inventory with stacking and two equipment slots. */
export class Inventory {
  stacks: ItemStack[] = [];
  equipped: Partial<Record<EquipSlot, string>> = {};

  constructor(readonly capacity = 30) {}

  count(id: string): number {
    return this.stacks.filter((s) => s.id === id).reduce((n, s) => n + s.count, 0);
  }

  has(id: string): boolean {
    return this.count(id) > 0;
  }

  get usedSlots(): number {
    return this.stacks.length;
  }

  /** Add items. Returns how many fit. */
  add(id: string, count = 1): number {
    const def = itemDef(id);
    let left = count;
    if (def.stackable) {
      for (const s of this.stacks) {
        if (s.id !== id || left <= 0) continue;
        const room = def.maxStack - s.count;
        const n = Math.min(room, left);
        s.count += n;
        left -= n;
      }
    }
    while (left > 0 && this.stacks.length < this.capacity) {
      const n = def.stackable ? Math.min(def.maxStack, left) : 1;
      this.stacks.push({ id, count: n });
      left -= n;
    }
    return count - left;
  }

  remove(id: string, count = 1): boolean {
    if (this.count(id) < count) return false;
    let left = count;
    for (let i = this.stacks.length - 1; i >= 0 && left > 0; i--) {
      const s = this.stacks[i];
      if (s.id !== id) continue;
      const n = Math.min(s.count, left);
      s.count -= n;
      left -= n;
      if (s.count === 0) this.stacks.splice(i, 1);
    }
    if (!this.has(id)) {
      for (const slot of Object.keys(this.equipped) as EquipSlot[]) {
        if (this.equipped[slot] === id) delete this.equipped[slot];
      }
    }
    return true;
  }

  slotFor(def: ItemDef): EquipSlot | null {
    if (def.category === "weapon") return "weapon";
    if (def.category === "ring") return "ring";
    return null;
  }

  equip(id: string): boolean {
    if (!this.has(id)) return false;
    const slot = this.slotFor(itemDef(id));
    if (!slot) return false;
    this.equipped[slot] = id;
    return true;
  }

  unequip(slot: EquipSlot): void {
    // The slice has one weapon, so it can't be taken off and leave you bare-handed.
    if (slot === "weapon") return;
    delete this.equipped[slot];
  }

  isEquipped(id: string): boolean {
    return Object.values(this.equipped).includes(id);
  }

  /** Sum of a stat over everything equipped. */
  equippedStat(stat: "attack" | "staminaRegen" | "maxHp"): number {
    let sum = 0;
    for (const id of Object.values(this.equipped)) {
      if (id) sum += ITEMS[id]?.stats?.[stat] ?? 0;
    }
    return sum;
  }

  /** Items in display order: by category, then rarity (highest first), then name. */
  sorted(filter?: ItemCategory): ItemStack[] {
    return this.stacks
      .filter((s) => !filter || itemDef(s.id).category === filter)
      .slice()
      .sort((a, b) => {
        const da = itemDef(a.id);
        const db = itemDef(b.id);
        const c = CATEGORY_ORDER.indexOf(da.category) - CATEGORY_ORDER.indexOf(db.category);
        if (c) return c;
        const r = RARITY_ORDER.indexOf(db.rarity) - RARITY_ORDER.indexOf(da.rarity);
        if (r) return r;
        return da.name.localeCompare(db.name);
      });
  }

  toData(): InventoryData {
    return { stacks: this.stacks.map((s) => ({ ...s })), equipped: { ...this.equipped } };
  }

  load(data: InventoryData): void {
    this.stacks = [];
    for (const s of data.stacks) {
      if (ITEMS[s.id] && s.count > 0) this.add(s.id, s.count);
    }
    this.equipped = {};
    for (const [slot, id] of Object.entries(data.equipped) as [EquipSlot, string][]) {
      if (id && this.has(id)) this.equipped[slot] = id;
    }
  }
}
