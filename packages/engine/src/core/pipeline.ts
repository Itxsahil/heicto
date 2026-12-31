import type { AnyCollection } from './collection';
import { cursorStore, type CursorKey, type CursorState } from './cursors';
import { AbortError } from './errors';
import type { Store } from './store';
import type { Context, Key } from './types';

export interface PageWrite {
  collection: AnyCollection;
  ctx: Context;
  items: unknown[];
  cursorKey: CursorKey;
  /** The cursor state this page was fetched from; the write is dropped if it moved meanwhile. */
  expected: CursorState | null;
  next: CursorState;
  /** Delta cursor to seed if none is stored yet (decision 2). */
  seed?: { key: CursorKey; cursor: string };
  /** Checked inside the transaction; returning false rolls the page back. */
  isCurrent: () => boolean;
}

export interface PageResult {
  saved: Key[];
  removed: Key[];
  /** False when the cursor moved under us and nothing was written. */
  applied: boolean;
}

function sameState(a: CursorState | null, b: CursorState | null): boolean {
  return (a?.cursor ?? null) === (b?.cursor ?? null) && Boolean(a?.done) === Boolean(b?.done);
}

/**
 * accept → transform → save, failed accept → remove, then the cursor, all in one
 * transaction (FR-4, FR-9, FR-10). Change events are the caller's job, after this resolves.
 */
export async function writePage(store: Store, w: PageWrite): Promise<PageResult> {
  const { collection, ctx } = w;
  // Last occurrence of an id in a page wins.
  const byKey = new Map<Key, unknown>();
  for (const item of w.items) byKey.set(collection.getKey(item), item);

  const savedIds: Key[] = [];
  const removed: Key[] = [];
  const rows: unknown[] = [];
  for (const [id, item] of byKey) {
    if (collection.accept && !collection.accept(item, ctx)) {
      removed.push(id);
    } else {
      savedIds.push(id);
      rows.push(collection.transform ? collection.transform(item, ctx) : item);
    }
  }

  return store.transaction(async (tx) => {
    if (!w.isCurrent()) throw new AbortError('Scope changed or engine stopped');
    const current = await cursorStore.get(tx, w.cursorKey);
    if (!sameState(current, w.expected)) {
      return { saved: [], removed: [], applied: false };
    }
    if (rows.length) await collection.save(tx, rows, ctx);
    if (removed.length) await collection.remove(tx, removed, ctx);
    await cursorStore.set(tx, w.cursorKey, w.next);
    if (w.seed && (await cursorStore.get(tx, w.seed.key)) === null) {
      await cursorStore.set(tx, w.seed.key, { cursor: w.seed.cursor });
    }
    if (!w.isCurrent()) throw new AbortError('Scope changed or engine stopped');
    return { saved: savedIds, removed, applied: true };
  });
}
