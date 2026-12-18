// Third-party notices for the hub's About / License dialog (src/admin/LicenseDialog.tsx).
//
// MIT / BSD / ISC / Apache / OFL ask for the copyright notice and the licence text to come with
// a binary distribution, and a link to a website does not do that, so the texts are embedded in
// the bundle (the hub's exe carries dist-admin). Same approach as Synth-80's
// webui/scripts/generate-licenses.ts, which replaced license-checker / license-checker-rseidelsohn
// (unmaintained, and they pull npm internals in for what is only reading files).
//
//   - Frontend: the npm production dependencies (web/package.json `dependencies` and everything
//     they need, resolved through node_modules as Node does). Both web bundles are in the hub:
//     dist/ (the phone page it serves) and dist-admin/ (its window).
//   - Backend: the Rust crates linked into the hub app (`cargo metadata` from jmremote-hub-tauri,
//     normal dependencies only; build scripts, dev dependencies and proc macros run at build
//     time and are not in the binary), per platform (Windows / macOS / Linux).
//
// Each entry carries the texts of its licence files (LICENSE, LICENSE-*, LICENSE.*, LICENCE,
// COPYING; all of them, since "A AND B" needs both) and NOTICE. Some crates are published without
// a licence file; for those the standard text of the licence their manifest declares is used
// (scripts/license-texts/, preferring MIT when the licence is a choice), after a copyright line
// from the manifest's authors, and the entry is marked `standardText`. Anything else without a
// text fails the run: no notice is shipped without its text. Identical texts are stored once
// (`texts`, keyed by a content hash).
//
// Output: src/admin/third-party-licenses.json (committed; deterministic, so it only changes with
// the dependencies). `bun run build:admin` regenerates it first.
//
// Usage: bun scripts/generate-licenses.ts [--check]   (--check: exit 2 if the file is stale)

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PackageNotice, Platform, ThirdPartyLicenses } from '../src/admin/licenseTypes';

export type { PackageNotice, Platform, ThirdPartyLicenses };

const WEB_DIR = resolve(import.meta.dirname, '..');
const HUB_MANIFEST = resolve(WEB_DIR, '..', 'hub', 'Cargo.toml');
const HUB_APP_PACKAGE = 'jmremote-hub-tauri';
export const OUTPUT = resolve(WEB_DIR, 'src', 'admin', 'third-party-licenses.json');

/** Targets whose dependency sets make up the hub app on each desktop platform. */
const PLATFORM_TRIPLES: Record<Platform, string> = {
  windows: 'x86_64-pc-windows-msvc',
  macos: 'aarch64-apple-darwin',
  linux: 'x86_64-unknown-linux-gnu',
};

// ---------------------------------------------------------------------------------------------
// Shared: licence files and metadata fields

export function normalizeLicenseText(text: string): string {
  return text.replace(/\r\n?/g, '\n').trim();
}

// LICENSE → LICENSE-* / LICENSE.* → LICENCE → LICENCE-* → MIT-LICENSE → COPYING (any case;
// .md / .txt cut). A README is not a licence text, so it is never taken.
const LICENSE_FILE_PRECEDENCE = [
  /^LICENSE$/,
  /^LICENSE[-_.][\w.-]+$/,
  /^LICENCE$/,
  /^LICENCE[-_.][\w.-]+$/,
  /^MIT-LICENSE$/,
  /^COPYING$/,
  /^COPYING[-_.][\w.-]+$/,
];

const stemOf = (name: string) => {
  const ext = extname(name).toLowerCase();
  // "LICENSE-APACHE-2.0" keeps its ".0"; only real file extensions are cut.
  return (
    ['.md', '.txt', '.markdown', '.rst'].includes(ext) ? basename(name, extname(name)) : name
  ).toUpperCase();
};

/** Every licence file among `names`, in precedence order. */
export function findLicenseFiles(names: readonly string[]): string[] {
  const sorted = [...names].sort();
  const found: string[] = [];
  for (const pattern of LICENSE_FILE_PRECEDENCE) {
    for (const name of sorted)
      if (pattern.test(stemOf(name)) && !found.includes(name)) found.push(name);
  }
  return found;
}

/** The licence texts of a package directory (licence files, then NOTICE), or [] if it has none. */
export function readLicenseTexts(dir: string, declaredFile?: string): string[] {
  const files = readdirSync(dir, { withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => f.name);
  const declared = declaredFile && existsSync(join(dir, declaredFile)) ? [declaredFile] : [];
  const licenseFiles = [...new Set([...declared, ...findLicenseFiles(files)])];
  if (licenseFiles.length === 0) return [];
  const read = (name: string) => normalizeLicenseText(readFileSync(join(dir, name), 'utf-8'));
  const texts = licenseFiles.map(read);
  // Apache-2.0 asks for the NOTICE file to come along too.
  for (const notice of files.filter((f) => /^notice/i.test(f)).sort()) texts.push(read(notice));
  return [...new Set(texts.filter((t) => t !== ''))];
}

const STANDARD_TEXTS_DIR = resolve(import.meta.dirname, 'license-texts');
/** Licences whose standard text starts with a copyright line of the holders. */
const NEEDS_COPYRIGHT_LINE = new Set(['MIT', 'BSD-3-Clause']);

/**
 * Standard texts for a declared SPDX expression: every licence of an AND, one of an OR
 * (MIT when offered, else the first with a stored text). Undefined when one is not stored.
 */
export function standardTexts(expression: string, holders: string): string[] | undefined {
  const pick = (alternatives: string[]) =>
    alternatives.includes('MIT')
      ? 'MIT'
      : alternatives.find((id) => existsSync(join(STANDARD_TEXTS_DIR, `${id}.txt`)));
  const ids = expression
    .replace(/[()]/g, ' ')
    .split(/\s+AND\s+/)
    .map((part) =>
      pick(
        part
          .split(/\s+OR\s+|\//)
          .map((id) => id.trim())
          .filter(Boolean),
      ),
    );
  if (ids.some((id) => id === undefined)) return undefined;
  return (ids as string[]).map((id) => {
    const body = normalizeLicenseText(readFileSync(join(STANDARD_TEXTS_DIR, `${id}.txt`), 'utf-8'));
    return NEEDS_COPYRIGHT_LINE.has(id) ? `Copyright (c) ${holders}\n\n${body}` : body;
  });
}

// package.json `license` (string or { type }) and the old `licenses` array.
export function licensesOf(pkg: { license?: unknown; licenses?: unknown }): string | undefined {
  const nameOf = (value: unknown): string | undefined => {
    if (typeof value === 'string') return value;
    if (value && typeof value === 'object') {
      const { type, name } = value as { type?: unknown; name?: unknown };
      if (typeof type === 'string') return type;
      if (typeof name === 'string') return name;
    }
    return undefined;
  };
  const data = pkg.license ?? pkg.licenses;
  if (Array.isArray(data)) {
    const names = data.map(nameOf).filter((n): n is string => n !== undefined);
    return names.length > 0 ? names.join(' OR ') : undefined;
  }
  return nameOf(data);
}

// "Name <email> (url)" or { name }.
export function publisherOf(author: unknown): string | undefined {
  if (typeof author === 'string') return /^([^(<]+)/.exec(author)?.[1].trim() || undefined;
  if (author && typeof author === 'object') {
    const { name } = author as { name?: unknown };
    return typeof name === 'string' ? name : undefined;
  }
  return undefined;
}

const SHORTHAND_HOSTS: Record<string, string> = {
  github: 'github.com',
  gitlab: 'gitlab.com',
  bitbucket: 'bitbucket.org',
};

// git+https / git:// / git@host: / "owner/repo" / "github:owner/repo" → a https URL to browse.
export function repositoryOf(repository: unknown): string | undefined {
  const raw =
    typeof repository === 'string'
      ? repository
      : repository && typeof repository === 'object'
        ? (repository as { url?: unknown }).url
        : undefined;
  if (typeof raw !== 'string' || raw === '') return undefined;
  const shorthand = /^(?:(github|gitlab|bitbucket):)?([\w.-]+\/[\w.-]+)$/.exec(raw);
  if (shorthand) return `https://${SHORTHAND_HOSTS[shorthand[1] ?? 'github']}/${shorthand[2]}`;
  return raw
    .replace(/^git\+/, '')
    .replace(/^ssh:\/\/(?:git@)?/, 'https://')
    .replace(/^git@([^:]+):/, 'https://$1/')
    .replace(/^git:\/\//, 'https://')
    .replace(/^http:\/\//, 'https://')
    .replace(/\.git$/, '');
}

/** Stores each text once and returns the keys. */
function textStore() {
  const texts: Record<string, string> = {};
  return {
    texts,
    add(list: string[]): string[] {
      return list.map((text) => {
        const key = createHash('sha256').update(text).digest('hex').slice(0, 16);
        texts[key] = text;
        return key;
      });
    },
  };
}

type AddTexts = (texts: string[]) => string[];

const byNameVersion = (a: PackageNotice, b: PackageNotice) =>
  a.name < b.name
    ? -1
    : a.name > b.name
      ? 1
      : a.version < b.version
        ? -1
        : a.version > b.version
          ? 1
          : 0;

// ---------------------------------------------------------------------------------------------
// Frontend: npm production dependencies

interface PackageJson {
  name?: string;
  version?: string;
  license?: unknown;
  licenses?: unknown;
  author?: unknown;
  repository?: unknown;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf-8')) as T;

/** Node's lookup: <from>/node_modules/<name>, then each parent's node_modules up to the project. */
function resolvePackageDir(projectDir: string, fromDir: string, name: string): string | undefined {
  let dir = fromDir;
  for (;;) {
    const candidate = join(dir, 'node_modules', name);
    if (existsSync(join(candidate, 'package.json'))) return candidate;
    if (resolve(dir) === resolve(projectDir)) return undefined;
    const parent = dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

export function collectFrontend(
  projectDir: string,
  add: AddTexts,
): { notices: PackageNotice[]; missing: string[] } {
  const root = readJson<PackageJson>(join(projectDir, 'package.json'));
  const seen = new Map<string, PackageNotice>();
  const missing: string[] = [];
  const visitedDirs = new Set<string>();
  const queue: { from: string; name: string; required: boolean }[] = Object.keys(
    root.dependencies ?? {},
  ).map((name) => ({ from: projectDir, name, required: true }));
  while (queue.length > 0) {
    const next = queue.shift();
    if (!next) break;
    const dir = resolvePackageDir(projectDir, next.from, next.name);
    if (!dir) {
      if (next.required) missing.push(`${next.name} (not installed; run bun install)`);
      continue;
    }
    if (visitedDirs.has(dir)) continue;
    visitedDirs.add(dir);
    const pkg = readJson<PackageJson>(join(dir, 'package.json'));
    const name = pkg.name ?? next.name;
    const version = pkg.version ?? '';
    const key = `${name}@${version}`;
    if (!seen.has(key)) {
      const texts = readLicenseTexts(dir);
      if (texts.length === 0) missing.push(key);
      else
        seen.set(key, {
          name,
          version,
          license: licensesOf(pkg) ?? 'UNKNOWN',
          publisher: publisherOf(pkg.author),
          repository: repositoryOf(pkg.repository),
          texts: add(texts),
        });
    }
    for (const dep of Object.keys(pkg.dependencies ?? {}))
      queue.push({ from: dir, name: dep, required: true });
    // Optional and peer dependencies count when they are installed (platform packages, react).
    for (const dep of [
      ...Object.keys(pkg.optionalDependencies ?? {}),
      ...Object.keys(pkg.peerDependencies ?? {}),
    ])
      queue.push({ from: dir, name: dep, required: false });
  }
  return { notices: [...seen.values()].sort(byNameVersion), missing };
}

// ---------------------------------------------------------------------------------------------
// Backend: Rust crates linked into the hub app

interface CargoPackage {
  id: string;
  name: string;
  version: string;
  license: string | null;
  license_file: string | null;
  repository: string | null;
  authors: string[];
  source: string | null;
  manifest_path: string;
  targets: { kind: string[] }[];
}

interface CargoMetadata {
  packages: CargoPackage[];
  resolve: {
    nodes: {
      id: string;
      deps: { pkg: string; dep_kinds: { kind: string | null; target: string | null }[] }[];
    }[];
  };
}

function cargoMetadata(triple: string): CargoMetadata {
  const out = execFileSync(
    'cargo',
    [
      'metadata',
      '--format-version',
      '1',
      '--locked',
      '--manifest-path',
      HUB_MANIFEST,
      '--filter-platform',
      triple,
    ],
    { encoding: 'utf-8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit'] },
  );
  return JSON.parse(out) as CargoMetadata;
}

/** The packages a platform's hub app links: normal dependencies, not through a proc macro. */
export function linkedCrates(meta: CargoMetadata, rootName: string): CargoPackage[] {
  const packages = new Map(meta.packages.map((p) => [p.id, p]));
  const nodes = new Map(meta.resolve.nodes.map((n) => [n.id, n]));
  const root = meta.packages.find((p) => p.name === rootName && p.source === null);
  if (!root) throw new Error(`${rootName} not found in cargo metadata`);
  const isProcMacro = (p: CargoPackage) => p.targets.some((t) => t.kind.includes('proc-macro'));
  const seen = new Set<string>([root.id]);
  const queue = [root.id];
  const linked: CargoPackage[] = [];
  while (queue.length > 0) {
    const id = queue.shift();
    if (!id) break;
    for (const dep of nodes.get(id)?.deps ?? []) {
      if (seen.has(dep.pkg) || !dep.dep_kinds.some((k) => k.kind === null)) continue;
      const pkg = packages.get(dep.pkg);
      if (!pkg || isProcMacro(pkg)) continue;
      seen.add(dep.pkg);
      queue.push(dep.pkg);
      // Workspace members (path dependencies) are JmRemote's own code.
      if (pkg.source !== null) linked.push(pkg);
    }
  }
  return linked;
}

export function collectBackend(add: AddTexts): { notices: PackageNotice[]; missing: string[] } {
  const byKey = new Map<string, { pkg: CargoPackage; platforms: Set<Platform> }>();
  for (const [platform, triple] of Object.entries(PLATFORM_TRIPLES) as [Platform, string][]) {
    for (const pkg of linkedCrates(cargoMetadata(triple), HUB_APP_PACKAGE)) {
      const key = `${pkg.name}@${pkg.version}`;
      const entry = byKey.get(key) ?? { pkg, platforms: new Set<Platform>() };
      entry.platforms.add(platform);
      byKey.set(key, entry);
    }
  }
  const order: Platform[] = ['windows', 'macos', 'linux'];
  const notices: PackageNotice[] = [];
  const missing: string[] = [];
  for (const [key, { pkg, platforms }] of byKey) {
    let texts = readLicenseTexts(dirname(pkg.manifest_path), pkg.license_file ?? undefined);
    let standardText: true | undefined;
    if (texts.length === 0 && pkg.license) {
      const holders =
        pkg.authors.map(publisherOf).filter(Boolean).join(', ') || `the ${pkg.name} authors`;
      texts = standardTexts(pkg.license, holders) ?? [];
      standardText = texts.length > 0 ? true : undefined;
    }
    if (texts.length === 0) {
      missing.push(`${key} (${pkg.license ?? 'no licence declared'})`);
      continue;
    }
    notices.push({
      name: pkg.name,
      version: pkg.version,
      license: pkg.license ?? 'UNKNOWN',
      publisher: pkg.authors[0] ? publisherOf(pkg.authors[0]) : undefined,
      repository:
        repositoryOf(pkg.repository ?? undefined) ?? `https://crates.io/crates/${pkg.name}`,
      texts: add(texts),
      standardText,
      platforms: order.filter((p) => platforms.has(p)),
    });
  }
  return { notices: notices.sort(byNameVersion), missing };
}

// ---------------------------------------------------------------------------------------------

export function generate(): ThirdPartyLicenses {
  const store = textStore();
  const frontend = collectFrontend(WEB_DIR, store.add);
  const backend = collectBackend(store.add);
  const missing = [...frontend.missing, ...backend.missing];
  if (missing.length > 0) throw new Error(`no licence text found for: ${missing.join(', ')}`);
  const texts = Object.fromEntries(
    Object.entries(store.texts).sort(([a], [b]) => (a < b ? -1 : 1)),
  );
  return { frontend: frontend.notices, backend: backend.notices, texts };
}

function main(): void {
  const check = process.argv.includes('--check');
  const json = `${JSON.stringify(generate(), null, 2)}\n`;
  const current = existsSync(OUTPUT) ? readFileSync(OUTPUT, 'utf-8') : '';
  const data = JSON.parse(json) as ThirdPartyLicenses;
  const summary = `${data.frontend.length} npm packages, ${data.backend.length} crates, ${Object.keys(data.texts).length} texts`;
  if (check) {
    if (current !== json) {
      console.error(
        `[licenses] ${OUTPUT} is out of date (${summary}); run bun scripts/generate-licenses.ts`,
      );
      process.exit(2);
    }
    console.log(`[licenses] up to date (${summary})`);
    return;
  }
  if (current !== json) writeFileSync(OUTPUT, json, 'utf-8');
  console.log(`[licenses] ${current === json ? 'unchanged' : 'written'}: ${summary}`);
}

// Only when run as a script (tests import the helpers without writing anything).
const invokedDirectly = (() => {
  const entry = process.argv[1];
  return entry
    ? resolve(entry).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()
    : false;
})();

if (invokedDirectly) {
  try {
    main();
  } catch (e) {
    console.error('[licenses] failed:', e instanceof Error ? e.message : e);
    process.exit(1);
  }
}
