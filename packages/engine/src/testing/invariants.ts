import type { Key, Row } from '../core/types';

export interface MirrorDiff {
  /** On the server, missing locally. */
  missing: Key[];
  /** Local, but not on the server (or no longer visible). */
  extra: Key[];
  /** Present on both, with a different version. */
  stale: Key[];
}

/**
 * Compares local rows with the server's items by id and a version field
 * (default `marker`). An empty diff means the local copy equals the server.
 */
export function diffMirror(
  local: Row[],
  server: Row[],
  opts: { key?: string; version?: string } = {},
): MirrorDiff {
  const key = opts.key ?? 'id';
  const version = opts.version ?? 'marker';
  const l = new Map(local.map((r) => [r[key] as Key, r]));
  const s = new Map(server.map((r) => [r[key] as Key, r]));
  const diff: MirrorDiff = { missing: [], extra: [], stale: [] };
  for (const [id, row] of s) {
    const mine = l.get(id);
    if (!mine) diff.missing.push(id);
    else if (mine[version] !== row[version]) diff.stale.push(id);
  }
  for (const id of l.keys()) if (!s.has(id)) diff.extra.push(id);
  return diff;
}

export function isClean(d: MirrorDiff): boolean {
  return d.missing.length === 0 && d.extra.length === 0 && d.stale.length === 0;
}

/**
 * FR-4 / reliability check for a backfill cursor over a static dataset: every
 * server item at or newer than the saved cursor position must be saved locally.
 * `before(item)` says whether an item sorts strictly before the cursor (older).
 */
export function cursorNotAhead(
  localIds: Set<Key>,
  serverItems: Row[],
  isOlderThanCursor: (item: Row) => boolean,
  key = 'id',
): Key[] {
  const missing: Key[] = [];
  for (const item of serverItems) {
    if (!isOlderThanCursor(item) && !localIds.has(item[key] as Key)) missing.push(item[key] as Key);
  }
  return missing;
}
