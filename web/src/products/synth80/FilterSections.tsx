import Box from '@mui/material/Box';
import { Fragment } from 'react';
import type { LoadTarget } from './browserStore';
import { Icon } from './icons';
import {
  Caption,
  Caret,
  Chip,
  SearchInput,
  Segment,
  SideButton,
  TEXT_MUTED,
  TEXT_SOFT,
} from './parts';
import {
  KEY_MODE_GROUP_LABELS,
  KEY_MODE_GROUPS,
  type SourceSelection,
  sameSource,
} from './presetModel';
import type { BrowserController } from './useBrowser';

// The plugin browser's filter parts (search, LOAD TO, the source column, TAG and MODE chips). A
// phone shows them in the filter drawer; a tablet lays them out as the plugin does.

const LOAD_TARGETS: ReadonlyArray<{ value: LoadTarget; label: string }> = [
  { value: 'patch', label: 'PATCH' },
  { value: 'upper', label: 'UPPER' },
  { value: 'lower', label: 'LOWER' },
];

export function SearchField({ b }: { b: BrowserController }) {
  return (
    <Box sx={{ position: 'relative', flex: 1, minWidth: 0 }}>
      <Box
        sx={{
          position: 'absolute',
          left: 9,
          top: '50%',
          transform: 'translateY(-50%)',
          color: TEXT_MUTED,
          display: 'flex',
        }}
      >
        <Icon name="search" />
      </Box>
      <SearchInput
        type="search"
        enterKeyHint="search"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        aria-label="Search presets"
        value={b.ui.filter.query}
        onChange={(e) => b.setFilter({ query: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
      />
      {b.ui.filter.query !== '' && (
        <Box
          component="button"
          type="button"
          aria-label="Clear search"
          onClick={() => b.setFilter({ query: '' })}
          sx={{
            position: 'absolute',
            right: 2,
            top: '50%',
            transform: 'translateY(-50%)',
            width: 32,
            height: 32,
            border: 0,
            background: 'none',
            color: TEXT_MUTED,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <Icon name="close" size={16} />
        </Box>
      )}
    </Box>
  );
}

/**
 * LOAD TO: PATCH / UPPER / LOWER. `compact` (the tablet's top row) squeezes the labels to 2/3 of
 * their width and trims the side padding, so the row keeps room for the patch name.
 */
export function LoadToSegment({ b, compact = false }: { b: BrowserController; compact?: boolean }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexShrink: 0 }}>
      <Caption>LOAD TO</Caption>
      <Segment role="group" aria-label="Load to" data-compact={compact || undefined}>
        {LOAD_TARGETS.map((t) => (
          <button
            key={t.value}
            type="button"
            aria-pressed={b.ui.loadTarget === t.value}
            onClick={() => b.setLoadTarget(t.value)}
          >
            {compact ? <span className="squeeze">{t.label}</span> : t.label}
          </button>
        ))}
      </Segment>
    </Box>
  );
}

/** "TAG:" chips with the count each would give. */
export function TagChips({ b, wrap = true }: { b: BrowserController; wrap?: boolean }) {
  return (
    <Box sx={{ display: 'flex', flexWrap: wrap ? 'wrap' : 'nowrap', gap: 0.75 }}>
      {b.rules.tags.map((tag) => {
        const n = b.count({ tags: [tag], untagged: false });
        const on = b.ui.filter.tags.includes(tag);
        return (
          <Chip
            key={tag}
            type="button"
            aria-pressed={on}
            data-dim={!on && n === 0}
            onClick={() => b.toggleTagFilter(tag)}
          >
            {tag}
            <span className="count">{n}</span>
          </Chip>
        );
      })}
    </Box>
  );
}

export function ModeChips({ b }: { b: BrowserController }) {
  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
      {KEY_MODE_GROUPS.map((mode) => {
        const n = b.count({ keyModes: [mode] });
        const on = b.ui.filter.keyModes.includes(mode);
        return (
          <Chip
            key={mode}
            type="button"
            aria-pressed={on}
            data-dim={!on && n === 0}
            onClick={() => b.toggleKeyMode(mode)}
          >
            {KEY_MODE_GROUP_LABELS[mode]}
            <span className="count">{n}</span>
          </Chip>
        );
      })}
    </Box>
  );
}

/** The plugin's left column: All / Favorites / Recent, then each source with its folders. */
export function SourceList({ b, onPicked }: { b: BrowserController; onPicked?: () => void }) {
  const pick = (source: SourceSelection) => {
    b.pickSource(source);
    onPicked?.();
  };
  const item = (
    source: SourceSelection,
    label: React.ReactNode,
    depth = 0,
    icon?: React.ReactNode,
  ) => {
    const n = b.count({ source });
    const on = sameSource(b.ui.filter.source, source);
    return (
      <SideButton
        type="button"
        aria-pressed={on}
        data-dim={!on && n === 0}
        onClick={() => pick(source)}
        style={{ paddingLeft: 8 + depth * 14 }}
      >
        {icon}
        <span className="label">{label}</span>
        <span className="count">{n}</span>
      </SideButton>
    );
  };
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
      {item({ kind: 'all' }, 'All', 0, <Icon name="list" size={17} />)}
      {item(
        { kind: 'favorites' },
        'Favorites',
        0,
        <Box component="span" sx={{ color: '#ff5a00', display: 'flex' }}>
          <Icon name="star" size={17} />
        </Box>,
      )}
      {item({ kind: 'recent' }, 'Recent', 0, <Icon name="recent" size={17} />)}
      <Box sx={{ height: '1px', bgcolor: 'rgba(255,255,255,0.09)', my: 1 }} />
      {b.groups.map((group) => {
        const key = group.source.key;
        const open = b.ui.expanded.includes(key);
        return (
          <Fragment key={key}>
            <Box sx={{ display: 'flex', alignItems: 'center' }}>
              {group.folders.length > 0 ? (
                <Caret
                  type="button"
                  aria-expanded={open}
                  aria-label={`${open ? 'Hide' : 'Show'} folders of ${group.source.label}`}
                  onClick={() => b.toggleExpanded(key)}
                >
                  <Icon name="chevronRight" />
                </Caret>
              ) : (
                <Box sx={{ width: 28, flexShrink: 0 }} />
              )}
              {item(
                { kind: 'source', key, folder: null },
                <Box component="span" sx={{ fontWeight: 600, color: TEXT_SOFT }}>
                  {group.source.label}
                </Box>,
              )}
            </Box>
            {open &&
              group.folders.map((f) => (
                <Box key={f.folder} sx={{ display: 'flex', pl: '28px' }}>
                  {item({ kind: 'source', key, folder: f.folder }, f.label, f.depth)}
                </Box>
              ))}
          </Fragment>
        );
      })}
    </Box>
  );
}
