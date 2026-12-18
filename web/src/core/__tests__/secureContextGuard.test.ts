// The phone UI is served over plain http on the LAN, so Secure-Context-only APIs do not exist
// there (docs/05 §1). The ban is the Biome GritQL plugin lint/no-secure-context-apis.grit, run by
// `bun run lint`. This test makes sure the plugin still fires (after a Biome upgrade a renamed
// syntax node would silently match nothing) and that biome.json applies it to the phone UI.

import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WEB_ROOT } from '../../../scripts/protocolTypegen';

const PLUGIN = resolve(WEB_ROOT, 'lint', 'no-secure-context-apis.grit');
const BIOME = resolve(WEB_ROOT, 'node_modules', '@biomejs', 'biome', 'bin', 'biome');

/** Line n of the probe is PROBE[n - 1]. */
const PROBE = [
  '// crypto.randomUUID and navigator.clipboard in comments and strings are fine',
  "export const text = 'navigator.serviceWorker';",
  'export const ok = [crypto.getRandomValues(new Uint8Array(4)), navigator.userAgent];',
  'export const notAnApi = { subtleness: 1 }.subtleness;',
  'export const a = crypto.randomUUID();',
  'export const b = window.crypto.subtle;',
  "export const c = navigator.clipboard?.writeText('x');",
  "export const d = navigator['wakeLock'];",
  'export const e = globalThis.navigator.serviceWorker;',
  'const { randomUUID } = crypto;',
  'const { subtle: s } = crypto;',
  'export const f = [randomUUID, s];',
];
const FLAGGED_LINES = [5, 6, 7, 8, 9, 10, 11];

interface JsonReport {
  diagnostics: { category: string; location: { start: { line: number } } }[];
}

describe('Secure-Context API guard', () => {
  it('flags member access and destructuring of the banned APIs, and nothing else', () => {
    const dir = mkdtempSync(join(tmpdir(), 'jmremote-biome-'));
    try {
      const config = {
        root: true,
        plugins: [PLUGIN.replace(/\\/g, '/')],
        formatter: { enabled: false },
        assist: { enabled: false },
        linter: { rules: { preset: 'none' } },
      };
      writeFileSync(join(dir, 'biome.json'), JSON.stringify(config));
      writeFileSync(join(dir, 'probe.ts'), `${PROBE.join('\n')}\n`);
      const run = spawnSync(process.execPath, [BIOME, 'lint', '--reporter=json', 'probe.ts'], {
        cwd: dir,
        encoding: 'utf8',
      });
      expect(run.error).toBeUndefined();
      const report = JSON.parse(run.stdout) as JsonReport;
      const lines = report.diagnostics
        .filter((d) => d.category === 'plugin')
        .map((d) => d.location.start.line)
        .sort((x, y) => x - y);
      expect(lines).toEqual(FLAGGED_LINES);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);

  it('is applied to the phone UI sources (src/ except the secure-context admin and design)', () => {
    const config = JSON.parse(readFileSync(resolve(WEB_ROOT, 'biome.json'), 'utf8')) as {
      files: { includes: string[] };
      plugins: { path: string; includes: string[] }[];
    };
    expect(config.plugins).toContainEqual({
      path: './lint/no-secure-context-apis.grit',
      includes: ['src/**'],
    });
    const srcPatterns = config.files.includes.filter((p) => p.replace(/^!/, '').startsWith('src'));
    expect(srcPatterns).toEqual(['src/**', '!src/admin', '!src/design', '!src/protocol/generated']);
  });
});
