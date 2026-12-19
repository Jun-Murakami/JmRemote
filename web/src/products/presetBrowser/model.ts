// The preset browser model of Synth-80 and Synth81Z on the phone: the list rows, the filters and
// the counts, as in the plugins' webui/src/preset-browser (presetTags.ts / presetBrowserModel.ts,
// the same rules in both). The vocabulary and the rules that are the product's own (the tags, the
// folder / prefix aliases, the artist folder mark, Synth-80's Key Mode / Assign labels) come from
// the plugin in the state's presetMeta, so a new tag in a plugin needs no change here. Pure
// functions, no React.
//
// - A row's tags: the file's meta.tags when it has the key (an empty array = explicitly none);
//   otherwise one tag from the deepest folder that has an alias; otherwise from a known name prefix.
// - Filters: source × tags × Key Mode (Synth-80 only) × search words. Different rows AND together;
//   several tags / Key Modes in one row OR together. A chip's count is the count with only that
//   chip chosen in its row, under the other rows' conditions.

/** A library entry (Synth80PresetEntry / Synth81zPresetEntry). Key Mode / Assign are Synth-80's. */
export interface PresetEntry {
  name: string;
  path: string;
  tags?: string[];
  isFactory?: boolean;
  isBuiltin?: boolean;
  isReadOnly?: boolean;
  keyMode?: number;
  assignMode?: number;
}

/** The plugin's presetMeta (Synth80PresetMeta / Synth81zPresetMeta). */
export interface PresetMeta {
  tags: string[];
  folderAliases: Record<string, string>;
  prefixAliases: Record<string, string>;
  prefixPattern: string;
  artistFolderPrefix: string;
  keyModeLabels?: string[];
  assignModeLabels?: string[];
  recentLimit: number;
}

// ---- Meta -----------------------------------------------------------------------------------

export interface PresetRules {
  tags: readonly string[];
  tagOrder: ReadonlyMap<string, number>;
  folderAliases: ReadonlyMap<string, string>;
  prefixAliases: ReadonlyMap<string, string>;
  prefixPattern: RegExp | null;
  artistFolderPrefix: string;
  keyModeLabels: readonly string[];
  assignModeLabels: readonly string[];
  recentLimit: number;
}

/** The plugin's presetMeta as lookups. Aliases to tags outside the vocabulary are dropped. */
export function compileRules(meta: PresetMeta | undefined): PresetRules {
  const tags = (meta?.tags ?? []).filter(
    (t, i, all) => typeof t === 'string' && all.indexOf(t) === i,
  );
  const tagOrder = new Map(tags.map((tag, i) => [tag, i]));
  const aliases = (input: Record<string, string> | undefined, key: (k: string) => string) =>
    new Map(
      Object.entries(input ?? {})
        .filter(([, tag]) => tagOrder.has(tag))
        .map(([k, tag]) => [key(k), tag] as const),
    );
  let prefixPattern: RegExp | null = null;
  try {
    prefixPattern = meta?.prefixPattern ? new RegExp(meta.prefixPattern) : null;
  } catch {
    prefixPattern = null;
  }
  return {
    tags,
    tagOrder,
    folderAliases: aliases(meta?.folderAliases, (k) => k.toLowerCase()),
    prefixAliases: aliases(meta?.prefixAliases, (k) => k.toUpperCase()),
    prefixPattern,
    artistFolderPrefix: meta?.artistFolderPrefix ?? '',
    keyModeLabels: meta?.keyModeLabels ?? [],
    assignModeLabels: meta?.assignModeLabels ?? [],
    recentLimit: meta?.recentLimit ?? 30,
  };
}

// ---- Tags -------------------------------------------------------------------------------------

/** Known tags only, no duplicates, in the vocabulary's order. */
export function sortTags(tags: Iterable<unknown>, rules: PresetRules): string[] {
  const set = new Set<string>();
  for (const tag of tags) {
    if (typeof tag === 'string' && rules.tagOrder.has(tag)) set.add(tag);
  }
  return [...set].sort((a, b) => (rules.tagOrder.get(a) ?? 0) - (rules.tagOrder.get(b) ?? 0));
}

export function toggleTag(tags: readonly string[], tag: string, rules: PresetRules): string[] {
  return tags.includes(tag) ? tags.filter((t) => t !== tag) : sortTags([...tags, tag], rules);
}

/** The folders of a path ("- valsound/Bass/BS_Big01.80p" → ["- valsound", "Bass"]). */
export function folderSegments(path: string): string[] {
  return path.split(/[\\/]/).filter(Boolean).slice(0, -1);
}

export function isArtistFolder(name: string, rules: PresetRules): boolean {
  return rules.artistFolderPrefix !== '' && name.startsWith(rules.artistFolderPrefix);
}

/** "- Creator A" → "Creator A" for display. */
export function stripArtist(name: string, rules: PresetRules): string {
  return isArtistFolder(name, rules) ? name.slice(rules.artistFolderPrefix.length) : name;
}

function tagFromFolders(path: string, rules: PresetRules): string | null {
  const folders = folderSegments(path);
  for (let i = folders.length - 1; i >= 0; i--) {
    const tag = rules.folderAliases.get(stripArtist(folders[i], rules).trim().toLowerCase());
    if (tag) return tag;
  }
  return null;
}

export interface NamePrefix {
  prefix: string;
  rest: string;
  tag: string | null;
}

/** "BS_Big01" → "BS_" + "Big01" (Bass); unknown prefixes stay part of the name. */
export function splitNamePrefix(name: string, rules: PresetRules): NamePrefix {
  const match = rules.prefixPattern?.exec(name);
  if (match && match[1] !== undefined) {
    const tag = rules.prefixAliases.get(match[1].toUpperCase());
    if (tag) {
      const prefix = match[1] + (match[2] ?? '');
      return { prefix, rest: name.slice(prefix.length), tag };
    }
  }
  return { prefix: '', rest: name, tag: null };
}

export type TagOrigin = 'meta' | 'folder' | 'prefix' | 'none';

export function resolveTags(
  entry: Pick<PresetEntry, 'path' | 'name' | 'tags' | 'isBuiltin'>,
  rules: PresetRules,
): { tags: string[]; origin: TagOrigin } {
  if (entry.isBuiltin) return { tags: [], origin: 'none' };
  if (Array.isArray(entry.tags)) return { tags: sortTags(entry.tags, rules), origin: 'meta' };
  const folderTag = tagFromFolders(entry.path, rules);
  if (folderTag) return { tags: [folderTag], origin: 'folder' };
  const prefixTag = splitNamePrefix(entry.name, rules).tag;
  if (prefixTag) return { tags: [prefixTag], origin: 'prefix' };
  return { tags: [], origin: 'none' };
}

// ---- Key Mode -------------------------------------------------------------------------------

/** Filter chips: Split-1 and Split-2 are one. */
export type KeyModeGroup = 'whole' | 'dual' | 'split';
export const KEY_MODE_GROUPS: readonly KeyModeGroup[] = ['whole', 'dual', 'split'];
export const KEY_MODE_GROUP_LABELS: Readonly<Record<KeyModeGroup, string>> = {
  whole: 'Whole',
  dual: 'Dual',
  split: 'Split',
};

export function keyModeGroupOf(keyMode: number | undefined): KeyModeGroup | null {
  if (keyMode === 0) return 'whole';
  if (keyMode === 3) return 'dual';
  if (keyMode === 1 || keyMode === 2) return 'split';
  return null;
}

function labelAt(labels: readonly string[], index: number | undefined): string | null {
  if (index === undefined || !Number.isInteger(index)) return null;
  return labels[index] ?? null;
}

// ---- Sources ----------------------------------------------------------------------------------

export type SourceKind = 'factory' | 'artist' | 'user';

export interface SourceInfo {
  kind: SourceKind;
  /** 'factory' / 'user' / 'artist:<folder>'. */
  key: string;
  label: string;
  /** The source's root folder (an artist's "- X"; '' otherwise). */
  rootFolder: string;
}

const FACTORY_SOURCE: SourceInfo = {
  kind: 'factory',
  key: 'factory',
  label: 'Factory',
  rootFolder: '',
};
const USER_SOURCE: SourceInfo = { kind: 'user', key: 'user', label: 'User', rootFolder: '' };

export function sourceOf(
  entry: Pick<PresetEntry, 'path' | 'isBuiltin' | 'isFactory'>,
  rules: PresetRules,
): SourceInfo {
  if (entry.isBuiltin) return FACTORY_SOURCE;
  if (!entry.isFactory) return USER_SOURCE;
  const top = folderSegments(entry.path)[0] ?? '';
  if (top && isArtistFolder(top, rules)) {
    return {
      kind: 'artist',
      key: `artist:${top}`,
      label: stripArtist(top, rules),
      rootFolder: top,
    };
  }
  return FACTORY_SOURCE;
}

// ---- Rows -------------------------------------------------------------------------------------

export interface BrowserItem {
  entry: PresetEntry;
  path: string;
  name: string;
  /** A recognised prefix ("BS_"), shown faint; the name itself is unchanged. */
  prefix: string;
  rest: string;
  tags: string[];
  tagOrigin: TagOrigin;
  source: SourceInfo;
  /** The folder inside the source ("- valsound/Bass/x.80p" → "Bass"). */
  folder: string;
  keyModeGroup: KeyModeGroup | null;
  keyModeLabel: string | null;
  assignLabel: string | null;
  isBuiltin: boolean;
  /** Whole: Lower is the same tone as Upper (no "L" to load). */
  isWhole: boolean;
  /** Lowercase name, folders, source, tags and Key Mode for the search. */
  haystack: string;
}

function sourceRank(source: SourceInfo): number {
  return source.kind === 'factory' ? 0 : source.kind === 'artist' ? 1 : 2;
}

function compareItems(a: BrowserItem, b: BrowserItem): number {
  const rank = sourceRank(a.source) - sourceRank(b.source);
  if (rank !== 0) return rank;
  if (a.source.kind === 'artist' && a.source.key !== b.source.key) {
    return a.source.label.localeCompare(b.source.label);
  }
  if (a.isBuiltin !== b.isBuiltin) return a.isBuiltin ? 1 : -1;
  const byName = a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  if (byName !== 0) return byName;
  return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
}

export function buildBrowserItem(entry: PresetEntry, rules: PresetRules): BrowserItem {
  const source = sourceOf(entry, rules);
  const folders = folderSegments(entry.path);
  const folder = (source.rootFolder ? folders.slice(1) : folders).join('/');
  const { prefix, rest } = splitNamePrefix(entry.name, rules);
  const { tags, origin } = resolveTags(entry, rules);
  const keyModeGroup = keyModeGroupOf(entry.keyMode);
  const keyModeLabel = labelAt(rules.keyModeLabels, entry.keyMode);
  const isBuiltin = entry.isBuiltin === true;
  const haystack = [
    entry.name,
    folders.map((f) => stripArtist(f, rules)).join(' '),
    source.label,
    ...tags,
    keyModeLabel ?? '',
    keyModeGroup ? KEY_MODE_GROUP_LABELS[keyModeGroup] : '',
  ]
    .join(' ')
    .toLowerCase();
  return {
    entry,
    path: entry.path,
    name: entry.name,
    prefix: isBuiltin ? '' : prefix,
    rest: isBuiltin ? entry.name : rest,
    tags,
    tagOrigin: origin,
    source,
    folder,
    keyModeGroup,
    keyModeLabel,
    assignLabel: labelAt(rules.assignModeLabels, entry.assignMode),
    isBuiltin,
    isWhole: entry.keyMode === 0,
    haystack,
  };
}

/** The whole library in list order (source, then name). */
export function buildBrowserItems(
  entries: readonly PresetEntry[],
  rules: PresetRules,
): BrowserItem[] {
  return entries.map((e) => buildBrowserItem(e, rules)).sort(compareItems);
}

// ---- Filters ----------------------------------------------------------------------------------

export type SourceSelection =
  | { kind: 'all' }
  | { kind: 'favorites' }
  | { kind: 'recent' }
  /** folder = a folder inside the source (and below it); null = the whole source. */
  | { kind: 'source'; key: string; folder: string | null };

export interface BrowserFilter {
  source: SourceSelection;
  query: string;
  /** Any of these tags (OR); empty = no tag filter. */
  tags: string[];
  /** Untagged rows only (tag edit; replaces `tags`). */
  untagged: boolean;
  /** Any of these Key Modes (OR); empty = none. */
  keyModes: KeyModeGroup[];
}

export const EMPTY_FILTER: BrowserFilter = {
  source: { kind: 'all' },
  query: '',
  tags: [],
  untagged: false,
  keyModes: [],
};

export interface FilterContext {
  favorites: ReadonlySet<string>;
  /** Newest first. */
  recent: readonly string[];
}

export function searchTerms(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter(Boolean);
}

function inFolder(item: BrowserItem, folder: string): boolean {
  return item.folder === folder || item.folder.startsWith(`${folder}/`);
}

export function matchesSource(
  item: BrowserItem,
  source: SourceSelection,
  ctx: FilterContext,
): boolean {
  switch (source.kind) {
    case 'all':
      return true;
    case 'favorites':
      return ctx.favorites.has(item.path);
    case 'recent':
      return ctx.recent.includes(item.path);
    case 'source':
      return (
        item.source.key === source.key && (source.folder === null || inFolder(item, source.folder))
      );
  }
}

function matchesFilter(
  item: BrowserItem,
  filter: BrowserFilter,
  ctx: FilterContext,
  terms: string[],
): boolean {
  if (!matchesSource(item, filter.source, ctx)) return false;
  if (filter.keyModes.length > 0) {
    if (!item.keyModeGroup || !filter.keyModes.includes(item.keyModeGroup)) return false;
  }
  if (filter.untagged) {
    if (item.isBuiltin || item.tags.length > 0) return false;
  } else if (filter.tags.length > 0) {
    if (!filter.tags.some((tag) => item.tags.includes(tag))) return false;
  }
  for (const term of terms) {
    if (!item.haystack.includes(term)) return false;
  }
  return true;
}

/**
 * The filtered rows. `sticky` (the row whose tags were just edited) stays until another row is
 * picked. "Recent" is newest first; everything else keeps the list order.
 */
export function filterItems(
  items: readonly BrowserItem[],
  filter: BrowserFilter,
  ctx: FilterContext,
  sticky: string | null = null,
): BrowserItem[] {
  const terms = searchTerms(filter.query);
  const out = items.filter(
    (item) => item.path === sticky || matchesFilter(item, filter, ctx, terms),
  );
  if (filter.source.kind === 'recent') {
    const order = new Map(ctx.recent.map((path, i) => [path, i]));
    out.sort(
      (a, b) =>
        (order.get(a.path) ?? Number.MAX_SAFE_INTEGER) -
        (order.get(b.path) ?? Number.MAX_SAFE_INTEGER),
    );
  }
  return out;
}

/** The count with part of the filter replaced (chip and source counts). */
export function countWith(
  items: readonly BrowserItem[],
  filter: BrowserFilter,
  ctx: FilterContext,
  patch: Partial<BrowserFilter>,
): number {
  const next = { ...filter, ...patch };
  const terms = searchTerms(next.query);
  let n = 0;
  for (const item of items) {
    if (matchesFilter(item, next, ctx, terms)) n++;
  }
  return n;
}

export function isFilterActive(filter: BrowserFilter): boolean {
  return (
    filter.source.kind !== 'all' ||
    filter.tags.length > 0 ||
    filter.untagged ||
    filter.keyModes.length > 0 ||
    filter.query.trim() !== ''
  );
}

/** Number of narrowing choices besides the search (the drawer button's badge). */
export function activeFilterCount(filter: BrowserFilter): number {
  return (
    (filter.source.kind !== 'all' ? 1 : 0) +
    (filter.untagged ? 1 : filter.tags.length) +
    filter.keyModes.length
  );
}

export function sameSource(a: SourceSelection, b: SourceSelection): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'source' && b.kind === 'source') return a.key === b.key && a.folder === b.folder;
  return true;
}

export function sourceSelectionLabel(
  source: SourceSelection,
  items: readonly BrowserItem[],
  rules: PresetRules,
): string {
  switch (source.kind) {
    case 'all':
      return '';
    case 'favorites':
      return '★';
    case 'recent':
      return 'Recent';
    case 'source': {
      const found = items.find((item) => item.source.key === source.key);
      const base = found?.source.label ?? source.key;
      if (source.folder === null) return base;
      const leaf = source.folder.split('/').pop() ?? source.folder;
      return stripArtist(leaf, rules);
    }
  }
}

/** The scope's name ("Bass · Dual", "Bass / Lead", "★", "“bell”"), as the plugin's folder badge. */
export function scopeLabel(
  filter: BrowserFilter,
  items: readonly BrowserItem[],
  rules: PresetRules,
): string {
  const parts: string[] = [];
  const source = sourceSelectionLabel(filter.source, items, rules);
  if (source) parts.push(source);
  if (filter.untagged) parts.push('Untagged');
  else if (filter.tags.length > 0) parts.push(filter.tags.join(' / '));
  if (filter.keyModes.length > 0)
    parts.push(filter.keyModes.map((m) => KEY_MODE_GROUP_LABELS[m]).join(' / '));
  const query = filter.query.trim();
  if (query) parts.push(`“${query}”`);
  return parts.join(' · ');
}

// ---- Source column ----------------------------------------------------------------------------

export interface SourceFolderNode {
  folder: string;
  label: string;
  depth: number;
}

export interface SourceGroup {
  source: SourceInfo;
  folders: SourceFolderNode[];
}

/** Sources with their folders (name order). */
export function buildSourceGroups(
  items: readonly BrowserItem[],
  rules: PresetRules,
): SourceGroup[] {
  const groups = new Map<string, { source: SourceInfo; folders: Set<string> }>();
  for (const item of items) {
    let group = groups.get(item.source.key);
    if (!group) {
      group = { source: item.source, folders: new Set() };
      groups.set(item.source.key, group);
    }
    if (!item.folder) continue;
    const segs = item.folder.split('/');
    for (let i = 1; i <= segs.length; i++) group.folders.add(segs.slice(0, i).join('/'));
  }
  return [...groups.values()]
    .sort((a, b) => {
      const rank = sourceRank(a.source) - sourceRank(b.source);
      return rank !== 0 ? rank : a.source.label.localeCompare(b.source.label);
    })
    .map(({ source, folders }) => ({
      source,
      folders: [...folders]
        .sort((a, b) => a.localeCompare(b))
        .map((folder) => {
          const segs = folder.split('/');
          return {
            folder,
            label: stripArtist(segs[segs.length - 1], rules),
            depth: segs.length - 1,
          };
        }),
    }));
}

// ---- Same names -------------------------------------------------------------------------------

/**
 * Where a row comes from, for rows whose name (case-insensitive) appears more than once: the
 * folders from the end back until the group is told apart (with the source name when needed).
 */
export function duplicateNameHints(
  items: readonly BrowserItem[],
  rules: PresetRules,
): Map<string, string> {
  const byName = new Map<string, BrowserItem[]>();
  for (const item of items) {
    if (item.isBuiltin) continue;
    const key = item.name.toLocaleLowerCase();
    const group = byName.get(key);
    if (group) group.push(item);
    else byName.set(key, [item]);
  }
  const hints = new Map<string, string>();
  for (const group of byName.values()) {
    if (group.length < 2) continue;
    const trails = group.map((item) => [
      item.source.label,
      ...(item.folder ? item.folder.split('/').map((f) => stripArtist(f, rules)) : []),
    ]);
    const tail = (trail: readonly string[], depth: number) =>
      trail.slice(Math.max(0, trail.length - depth)).join('/');
    const maxDepth = Math.max(...trails.map((trail) => trail.length));
    let depth = 1;
    while (depth < maxDepth) {
      const labels = trails.map((trail) => tail(trail, depth));
      if (new Set(labels).size === labels.length) break;
      depth++;
    }
    group.forEach((item, i) => {
      hints.set(item.path, tail(trails[i], depth));
    });
  }
  return hints;
}

/** Where a row lives ("Factory/Bass"), for its long-press details. */
export function placeOf(item: BrowserItem): string {
  return item.folder ? `${item.source.label}/${item.folder}` : item.source.label;
}

export function keyModeMark(item: BrowserItem): string | null {
  if (item.keyModeGroup === 'dual') return 'D';
  if (item.keyModeGroup === 'split') return 'S';
  return null;
}

/** Tags can't be changed on the builtin Init or read-only presets. */
export function canEditTags(
  entry: Pick<PresetEntry, 'isBuiltin' | 'isReadOnly'> | undefined,
): boolean {
  return !!entry && !entry.isBuiltin && !entry.isReadOnly;
}
