import Box from '@mui/material/Box';
import { useRef } from 'react';
import type { BrowserController } from './controller';
import { Icon } from './icons';
import { type BrowserItem, keyModeMark } from './model';
import { GroupHeading, LINE, Row, TEXT_FAINT, TEXT_MUTED, TOUCH_NAME_INSET } from './parts';

// The preset list. A phone: one column, sources as sticky headings, 44 px rows. A tablet: the
// plugin's layout, columns filled top to bottom and added to the right (scrolls sideways).
// Tap loads; the star toggles ★ (with LOAD TO Upper / Lower: U / L load that tone); a long press
// opens the row's sheet (★, tags, where it lives).

const LONG_PRESS_MS = 500;
const MOVE_SLOP_PX = 8;

interface Group {
  key: string;
  title: string;
  items: BrowserItem[];
}

function groupsOf(b: BrowserController): Group[] {
  const groups: Group[] = [];
  if (b.ui.filter.source.kind === 'recent') {
    if (b.list.length > 0) groups.push({ key: 'recent', title: 'Recent', items: [...b.list] });
    return groups;
  }
  for (const item of b.list) {
    const last = groups[groups.length - 1];
    if (last && last.key === item.source.key) last.items.push(item);
    else groups.push({ key: item.source.key, title: item.source.label, items: [item] });
  }
  return groups;
}

/** Tap vs long press on a row, without fighting the list's scroll. */
function usePressHandlers(onTap: () => void, onLongPress: () => void) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const start = useRef({ x: 0, y: 0, long: false, moved: false });
  const clear = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  };
  return {
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      start.current = { x: e.clientX, y: e.clientY, long: false, moved: false };
      clear();
      timer.current = setTimeout(() => {
        start.current.long = true;
        onLongPress();
      }, LONG_PRESS_MS);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (timer.current === null) return;
      if (Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > MOVE_SLOP_PX) {
        start.current.moved = true;
        clear();
      }
    },
    onPointerUp: clear,
    onPointerCancel: () => {
      start.current.moved = true;
      clear();
    },
    onClick: () => {
      if (start.current.long || start.current.moved) return;
      onTap();
    },
    onContextMenu: (e: React.MouseEvent) => {
      // Right click (or the long-press menu of a desktop browser) opens the row's sheet.
      e.preventDefault();
      if (!start.current.long) onLongPress();
    },
  };
}

function PresetRow({
  b,
  item,
  touch,
  onOpenSheet,
  scrollIntoViewOnce,
}: {
  b: BrowserController;
  item: BrowserItem;
  touch: boolean;
  onOpenSheet: (item: BrowserItem) => void;
  scrollIntoViewOnce: (el: HTMLElement | null, path: string) => void;
}) {
  const press = usePressHandlers(
    () => b.load(item),
    () => onOpenSheet(item),
  );
  const fav = b.ctx.favorites.has(item.path);
  const hint = b.hints.get(item.path);
  const mark = keyModeMark(item);
  const current = item.path === b.state.current.path;
  return (
    <Row
      ref={(el) => scrollIntoViewOnce(el, item.path)}
      role="option"
      data-size={touch ? 'touch' : undefined}
      aria-selected={item.path === b.ui.selected}
      data-current={current}
      aria-label={item.name}
      {...press}
    >
      <span className="name">
        {item.prefix && <span className="prefix">{item.prefix}</span>}
        {item.rest}
        {hint && <span className="where">{hint}</span>}
      </span>
      {mark && <span className="mode">{mark}</span>}
      {b.ui.loadTarget === 'patch' ? (
        <button
          type="button"
          className="star"
          aria-pressed={fav}
          aria-label={fav ? 'Remove from Favorites' : 'Add to Favorites'}
          disabled={b.disabled}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            b.toggleFavorite(item.path);
          }}
        >
          <Icon name={fav ? 'star' : 'starBorder'} />
        </button>
      ) : (
        <>
          <button
            type="button"
            className="tone"
            aria-label="Load this patch's Upper tone"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              b.loadTone(item, 'upper');
            }}
          >
            U
          </button>
          {/* Whole: Lower is the same tone as Upper (as the plugin's tone menu). */}
          {!item.isWhole && (
            <button
              type="button"
              className="tone"
              aria-label="Load this patch's Lower tone"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                b.loadTone(item, 'lower');
              }}
            >
              L
            </button>
          )}
        </>
      )}
    </Row>
  );
}

function EmptyList({ b }: { b: BrowserController }) {
  return (
    <Box sx={{ p: 3, textAlign: 'center', color: TEXT_MUTED, fontSize: 13 }}>
      {b.items.length === 0 ? (
        b.state.accessError ? (
          'The plugin cannot read its preset folder.'
        ) : (
          'Waiting for the preset list from the plugin…'
        )
      ) : (
        <>
          No {b.noun.many} match these filters.
          <Box
            component="button"
            type="button"
            onClick={b.resetFilter}
            sx={{
              display: 'block',
              mx: 'auto',
              mt: 1.5,
              border: '1px solid rgba(255,255,255,0.22)',
              borderRadius: '6px',
              bgcolor: 'transparent',
              color: 'inherit',
              px: 1.5,
              py: 0.75,
              fontFamily: 'inherit',
              fontSize: 13,
              cursor: 'pointer',
            }}
          >
            Clear filters
          </Box>
        </>
      )}
    </Box>
  );
}

/** Scrolls the loaded preset into view the first time its row appears. */
function useRevealCurrent(b: BrowserController) {
  const done = useRef(false);
  return (el: HTMLElement | null, path: string) => {
    if (done.current || !el || path !== b.state.current.path) return;
    done.current = true;
    el.scrollIntoView({ block: 'center', inline: 'center' });
  };
}

export function PhonePresetList({
  b,
  onOpenSheet,
}: {
  b: BrowserController;
  onOpenSheet: (item: BrowserItem) => void;
}) {
  const reveal = useRevealCurrent(b);
  if (b.list.length === 0) return <EmptyList b={b} />;
  return (
    <Box
      role="listbox"
      aria-label="Presets"
      sx={{ flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain' }}
    >
      {groupsOf(b).map((group) => (
        <Box key={group.key} component="section">
          {/* The heading's background spans the list (rows scroll under it). Its title and its
              rule start where the touch rows' names do (10 px in), and the rule stops as far
              from the right edge. */}
          <GroupHeading
            sx={{
              position: 'sticky',
              top: 0,
              zIndex: 1,
              bgcolor: '#22272a',
              pl: `${TOUCH_NAME_INSET}px`,
              borderBottom: 0,
              '&::after': {
                content: '""',
                position: 'absolute',
                left: TOUCH_NAME_INSET,
                right: TOUCH_NAME_INSET,
                bottom: 0,
                height: '1px',
                bgcolor: LINE,
              },
            }}
          >
            <span className="title">{group.title}</span>
            <span className="count">{group.items.length}</span>
          </GroupHeading>
          {group.items.map((item) => (
            <PresetRow
              key={item.path}
              b={b}
              item={item}
              touch
              onOpenSheet={onOpenSheet}
              scrollIntoViewOnce={reveal}
            />
          ))}
        </Box>
      ))}
    </Box>
  );
}

/** Column layout as the plugin: fixed row height, columns of COLUMN_WIDTH that grow to fit. */
const ROW_UNIT = 11;
const COLUMN_WIDTH = 200;

export function TabletPresetList({
  b,
  onOpenSheet,
}: {
  b: BrowserController;
  onOpenSheet: (item: BrowserItem) => void;
}) {
  const reveal = useRevealCurrent(b);
  if (b.list.length === 0) return <EmptyList b={b} />;
  const groups = groupsOf(b);
  return (
    <Box
      role="listbox"
      aria-label="Presets"
      sx={{
        flex: 1,
        minHeight: 0,
        minWidth: 0,
        overflowX: 'auto',
        overflowY: 'hidden',
        px: 1.5,
        py: 1,
      }}
    >
      <Box
        sx={{
          display: 'grid',
          gridAutoFlow: 'column',
          gridTemplateRows: `repeat(auto-fill, ${ROW_UNIT}px)`,
          gridAutoColumns: `minmax(${COLUMN_WIDTH}px, max-content)`,
          columnGap: '18px',
          width: 'max-content',
          height: '100%',
        }}
      >
        {groups.map((group, gi) =>
          group.items.map((item, i) =>
            i === 0 ? (
              // The heading and the group's first row stay together at a column's bottom.
              <Box
                key={item.path}
                sx={{
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'flex-end',
                  gridRow: `span ${gi === 0 ? 5 : 6}`,
                }}
              >
                <GroupHeading sx={{ pt: gi === 0 ? '4px' : '14px', mb: '5px' }}>
                  <span className="title">{group.title}</span>
                  <span className="count">{group.items.length}</span>
                </GroupHeading>
                <PresetRow
                  b={b}
                  item={item}
                  touch={false}
                  onOpenSheet={onOpenSheet}
                  scrollIntoViewOnce={reveal}
                />
              </Box>
            ) : (
              <Box key={item.path} sx={{ gridRow: 'span 2' }}>
                <PresetRow
                  b={b}
                  item={item}
                  touch={false}
                  onOpenSheet={onOpenSheet}
                  scrollIntoViewOnce={reveal}
                />
              </Box>
            ),
          ),
        )}
      </Box>
    </Box>
  );
}

/** The bottom line: the picked row's place (with Synth-80's Key Mode and Assign) and the count. */
export function StatusLine({ b }: { b: BrowserController }) {
  const item =
    (b.ui.selected && b.byPath.get(b.ui.selected)) ||
    (b.state.current.path && b.byPath.get(b.state.current.path)) ||
    null;
  const meta = item
    ? [
        item.source.label + (item.folder ? ` / ${item.folder}` : ''),
        item.keyModeLabel,
        item.assignLabel,
      ]
        .filter(Boolean)
        .join(' · ')
    : '';
  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1,
        px: 1.25,
        minHeight: 30,
        borderTop: `1px solid ${LINE}`,
        bgcolor: '#1c2023',
        fontSize: 12,
        color: TEXT_MUTED,
      }}
    >
      <Box
        sx={{
          flex: 1,
          minWidth: 0,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {item && (
          <>
            <Box component="span" sx={{ color: '#e0e0e0' }}>
              {item.name}
            </Box>
            {meta && <Box component="span" sx={{ color: TEXT_FAINT }}>{`  ${meta}`}</Box>}
          </>
        )}
      </Box>
      <Box
        component="span"
        sx={{ fontFamily: '"Red Hat Mono", monospace', fontSize: 11.5, flexShrink: 0 }}
      >
        {b.list.length} / {b.items.length}
      </Box>
    </Box>
  );
}
