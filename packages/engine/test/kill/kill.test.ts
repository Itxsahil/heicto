import Database from 'better-sqlite3';
import { execSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cursorMetaKey, hashScope } from '../../src';
import { cursorNotAhead, decodeMockCursor, diffMirror, isClean, MockServer, seededRandom } from '../../src/testing';
import { makeItems } from '../helpers';

const RUNS = Number(process.env.KILL_RUNS ?? 200);
const N = 2000;
const PAGE = 20;
const pkg = join(__dirname, '..', '..');
const child = join(__dirname, 'child.mjs');
let dir: string;

beforeAll(() => {
  if (!existsSync(join(pkg, 'dist', 'testing', 'index.js')) || process.env.KILL_REBUILD) {
    execSync('pnpm build', { cwd: pkg, stdio: 'ignore' });
  }
  dir = mkdtempSync(join(tmpdir(), 'sync0-kill-'));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function runChild(dbPath: string, killAfterMs?: number): Promise<{ finished: boolean }> {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [child, dbPath, String(N), String(PAGE)], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (killAfterMs !== undefined) timer = setTimeout(() => p.kill('SIGKILL'), killAfterMs);
    p.on('error', reject);
    p.on('exit', (code, signal) => {
      if (timer) clearTimeout(timer);
      if (signal === 'SIGKILL') resolve({ finished: out.includes('done') });
      else if (code === 0) resolve({ finished: true });
      else reject(new Error(`child exited ${code}: ${err}`));
    });
  });
}

describe(`process kill (${RUNS} runs)`, () => {
  const server = new MockServer({ items: makeItems(N) });
  const all = server.snapshot();
  const backfillKey = cursorMetaKey({ collection: 'items', strategy: 'backfill', scopeHash: hashScope({}) });

  it('every saved cursor stays at or behind the newest saved item after SIGKILL', async () => {
    const rnd = seededRandom(7);
    const failures: string[] = [];
    let killedMidway = 0;
    for (let run = 0; run < RUNS; run++) {
      const dbPath = join(dir, `run${run}.db`);
      // Kill once or twice per run, then sometimes let it finish.
      const kills = 1 + Math.floor(rnd() * 2);
      for (let k = 0; k < kills; k++) {
        const { finished } = await runChild(dbPath, 30 + Math.floor(rnd() * 400));
        if (!existsSync(dbPath)) continue; // killed before the database was created
        // Open read-write, as a restarted app would: a kill before WAL is on can
        // leave a hot rollback journal that only a writable connection can roll back.
        const db = new Database(dbPath);
        try {
          const hasMeta = db.prepare("SELECT name FROM sqlite_master WHERE name = '_sync_meta'").get();
          const raw = hasMeta
            ? (db.prepare('SELECT value FROM _sync_meta WHERE key = ?').get(backfillKey) as { value: string } | undefined)
            : undefined;
          // A kill can land after the file exists but before the child created its table.
          const hasItems = db.prepare("SELECT name FROM sqlite_master WHERE name = 'items'").get();
          const rows = hasItems
            ? (db.prepare('SELECT id, title, marker FROM items').all() as Array<{ id: string; marker: number }>)
            : [];
          const ids = new Set(rows.map((r) => r.id));
          if (!finished && rows.length > 0 && rows.length < N) killedMidway++;
          if (raw) {
            const state = JSON.parse(raw.value) as { c: string | null; d?: boolean };
            if (state.c) {
              const c = decodeMockCursor(state.c);
              const missing = cursorNotAhead(ids, all, (item) => {
                const m = item.marker as number;
                return m < c.marker || (m === c.marker && (item.id as string) < c.id);
              });
              if (missing.length) failures.push(`run ${run}/${k}: cursor ahead, ${missing.length} missing`);
            }
            if (state.d && rows.length !== N) failures.push(`run ${run}/${k}: done but ${rows.length}/${N} rows`);
          } else if (rows.length > 0) {
            failures.push(`run ${run}/${k}: rows saved without a cursor`);
          }
        } finally {
          db.close();
        }
      }
      if (run % 10 === 0) {
        await runChild(dbPath);
        const db = new Database(dbPath, { readonly: true });
        const rows = db.prepare('SELECT id, marker FROM items').all() as Array<Record<string, unknown>>;
        db.close();
        if (!isClean(diffMirror(rows, all))) failures.push(`run ${run}: resume did not converge`);
      }
      rmSync(dbPath, { force: true });
      rmSync(`${dbPath}-wal`, { force: true });
      rmSync(`${dbPath}-shm`, { force: true });
    }
    expect(failures).toEqual([]);
    // The harness must actually land kills mid-sync.
    expect(killedMidway).toBeGreaterThan(RUNS / 4);
  }, 600_000);
});
