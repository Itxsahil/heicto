import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
  });
}

const src = join(__dirname, '..', 'src');
const portable = [...files(join(src, 'core')), ...files(join(src, 'util'))];
const everywhere = files(src);
/** Source without comments, so docs may name what the code avoids. */
const code = (file: string) =>
  readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');

describe('portability rules', () => {
  it.each(portable)('%s has no platform imports', (file) => {
    const text = code(file);
    expect(text).not.toMatch(/from ['"](react-native|expo-[^'"]*|node:[^'"]*|fs|path|os|crypto|events)['"]/);
    expect(text).not.toMatch(/\brequire\(/);
  });
  it.each(everywhere)('%s avoids AbortSignal.any / AbortSignal.timeout and Node built-ins', (file) => {
    const text = code(file);
    expect(text).not.toMatch(/AbortSignal\.(any|timeout)/);
    expect(text).not.toMatch(/from ['"]node:/);
    expect(text).not.toMatch(/\bBuffer\b|\bprocess\./);
  });
});
