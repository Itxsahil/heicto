import type { EventBus, GameEvents } from "../core/events";
import type { ObjectiveDef, QuestDef } from "./quests";

export interface QuestProgress {
  questId: string;
  progress: Record<string, number>;
  completed: boolean;
}

export interface JournalEntry {
  id: string;
  title: string;
  text: string;
}

export interface QuestData {
  quests: QuestProgress[];
  journal: JournalEntry[];
}

/** Tracks quest objectives from game events, hands out rewards, and keeps the journal. */
export class QuestManager {
  readonly quests = new Map<string, QuestProgress>();
  journal: JournalEntry[] = [];
  private unsubscribers: (() => void)[] = [];

  constructor(
    private events: EventBus,
    readonly defs: QuestDef[],
    private grantReward: (quest: QuestDef) => void,
  ) {
    for (const q of defs) this.quests.set(q.id, { questId: q.id, progress: {}, completed: false });
    const watched = new Set(defs.flatMap((q) => q.objectives.map((o) => o.on)));
    for (const type of watched) {
      this.unsubscribers.push(events.on(type, (payload) => this.handle(type, payload)));
    }
  }

  dispose(): void {
    for (const u of this.unsubscribers) u();
  }

  def(id: string): QuestDef {
    const q = this.defs.find((d) => d.id === id);
    if (!q) throw new Error(`Unknown quest ${id}`);
    return q;
  }

  isDone(questId: string, objectiveId: string): boolean {
    const p = this.quests.get(questId);
    const o = this.def(questId).objectives.find((x) => x.id === objectiveId);
    return !!p && !!o && (p.progress[objectiveId] ?? 0) >= o.count;
  }

  /** The first unfinished required objective of the first unfinished main quest. */
  currentObjective(): { quest: QuestDef; objective: ObjectiveDef; progress: number } | null {
    for (const quest of this.defs) {
      const p = this.quests.get(quest.id);
      if (!p || p.completed) continue;
      for (const o of quest.objectives) {
        if (o.optional) continue;
        const n = p.progress[o.id] ?? 0;
        if (n < o.count) return { quest, objective: o, progress: n };
      }
    }
    return null;
  }

  private handle<K extends keyof GameEvents>(type: K, payload: GameEvents[K]): void {
    for (const quest of this.defs) {
      const p = this.quests.get(quest.id);
      if (!p || p.completed) continue;
      let changed = false;
      for (const o of quest.objectives) {
        if (o.on !== type) continue;
        if (o.match && !o.match(payload as never)) continue;
        const n = p.progress[o.id] ?? 0;
        if (n >= o.count) continue;
        p.progress[o.id] = n + 1;
        changed = true;
        this.events.emit("questUpdated", { questId: quest.id, objectiveId: o.id });
      }
      if (changed) this.checkComplete(quest, p);
    }
  }

  private checkComplete(quest: QuestDef, p: QuestProgress): void {
    const done = quest.objectives.every((o) => o.optional || (p.progress[o.id] ?? 0) >= o.count);
    if (!done) return;
    p.completed = true;
    this.addJournal({ id: `quest-${quest.id}`, title: `Completed: ${quest.title}`, text: quest.summary });
    this.grantReward(quest);
    this.events.emit("questCompleted", { questId: quest.id });
  }

  addJournal(entry: JournalEntry): void {
    if (this.journal.some((e) => e.id === entry.id)) return;
    this.journal.push(entry);
  }

  toData(): QuestData {
    return {
      quests: [...this.quests.values()].map((q) => ({ ...q, progress: { ...q.progress } })),
      journal: this.journal.map((e) => ({ ...e })),
    };
  }

  load(data: QuestData): void {
    for (const saved of data.quests) {
      if (!this.quests.has(saved.questId)) continue;
      this.quests.set(saved.questId, { questId: saved.questId, progress: { ...saved.progress }, completed: !!saved.completed });
    }
    this.journal = data.journal.map((e) => ({ ...e }));
  }
}
