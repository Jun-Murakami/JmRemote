// The hub's third-party notices: the generator's rules (scripts/generate-licenses.ts) and the
// committed output it writes (src/admin/third-party-licenses.json).

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  findLicenseFiles,
  licensesOf,
  OUTPUT,
  publisherOf,
  repositoryOf,
  standardTexts,
} from '../../../scripts/generate-licenses';
import type { ThirdPartyLicenses } from '../licenseTypes';

describe('generate-licenses rules', () => {
  it('finds every licence file, LICENSE first, and never a README', () => {
    expect(
      findLicenseFiles([
        'README.md',
        'LICENSE-MIT',
        'LICENSE-APACHE',
        'Cargo.toml',
        'COPYING',
        'LICENSE.BSD-3-Clause',
        'license-apache-2.0',
      ]),
    ).toEqual(['LICENSE-APACHE', 'LICENSE-MIT', 'LICENSE.BSD-3-Clause', 'license-apache-2.0', 'COPYING']);
    expect(findLicenseFiles(['LICENSE.md', 'LICENSE-MIT'])).toEqual(['LICENSE.md', 'LICENSE-MIT']);
    expect(findLicenseFiles(['README.md', 'CHANGELOG.md'])).toEqual([]);
  });

  it('uses the standard text of the declared licence: MIT for a choice, all of an AND', () => {
    const choice = standardTexts('Zlib OR Apache-2.0 OR MIT', 'Mads Marquart');
    expect(choice).toHaveLength(1);
    expect(choice?.[0]).toMatch(/^Copyright \(c\) Mads Marquart\n\nPermission is hereby granted/);
    const both = standardTexts('BSD-3-Clause AND MIT', 'The Brotli Authors');
    expect(both).toHaveLength(2);
    expect(both?.[0]).toContain('Redistribution and use in source and binary forms');
    expect(standardTexts('MPL-2.0', 'x')?.[0]).toMatch(/^Mozilla Public License Version 2\.0/);
    expect(standardTexts('LGPL-3.0', 'x')).toBeUndefined();
  });

  it('reads npm metadata like the plugins do', () => {
    expect(licensesOf({ license: 'MIT' })).toBe('MIT');
    expect(licensesOf({ licenses: [{ type: 'MIT' }, { type: 'Apache-2.0' }] })).toBe('MIT OR Apache-2.0');
    expect(publisherOf('Jane Doe <jane@example.com> (https://example.com)')).toBe('Jane Doe');
    expect(repositoryOf('git+https://github.com/facebook/react.git')).toBe('https://github.com/facebook/react');
    expect(repositoryOf({ url: 'git@github.com:mui/material-ui.git' })).toBe('https://github.com/mui/material-ui');
    expect(repositoryOf('github:pmndrs/zustand')).toBe('https://github.com/pmndrs/zustand');
  });
});

describe('third-party-licenses.json', () => {
  const data = JSON.parse(readFileSync(OUTPUT, 'utf-8')) as ThirdPartyLicenses;
  const all = [...data.frontend, ...data.backend];

  it('gives every package at least one licence text that exists', () => {
    for (const n of all) {
      expect(n.texts.length, `${n.name}@${n.version}`).toBeGreaterThan(0);
      for (const key of n.texts) expect(data.texts[key], `${n.name}: ${key}`).toBeTruthy();
    }
  });

  it('lists the web bundles’ packages and the app’s crates, not JmRemote’s own', () => {
    const frontend = new Set(data.frontend.map((n) => n.name));
    for (const name of ['react', 'react-dom', '@mui/material', 'zustand', '@noble/ed25519', '@tauri-apps/api'])
      expect(frontend.has(name), name).toBe(true);
    expect(frontend.has('vitest')).toBe(false); // dev only
    const backend = new Set(data.backend.map((n) => n.name));
    for (const name of ['tauri', 'tokio', 'ed25519-dalek', 'tauri-plugin-opener'])
      expect(backend.has(name), name).toBe(true);
    expect([...backend].some((name) => name.startsWith('jmremote-'))).toBe(false);
    expect(backend.has('serde_derive')).toBe(false); // a proc macro: not in the binary
  });

  it('says on which platforms each crate is linked', () => {
    for (const n of data.backend) expect(n.platforms?.length, n.name).toBeGreaterThan(0);
    expect(data.backend.find((n) => n.name === 'webview2-com')?.platforms).toEqual(['windows']);
  });
});
