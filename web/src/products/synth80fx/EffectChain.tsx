import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  type Modifier,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { restrictToParentElement } from '@dnd-kit/modifiers';
import {
  rectSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import { useEffect, useState } from 'react';
import type { Synth80FxEffectType } from '../../protocol/types';
import {
  LCD_FILL,
  LCD_INK,
  LCD_INK_FAINT,
  LCD_INK_LIGHT,
  MENU_BORDER,
  MENU_SURFACE,
  MENU_TEXT,
} from './lcd';
import { SLOT_COUNT } from './meta';

// The effect chain on the LCD, drawn like the plugin's tab strip (EffectsRack.tsx): each slot is a
// tab with its bypass LED on the left, the effect name, and ▼ for the effect menu; the active slot
// is the dark-blue one. Tabs are joined left to right; when the five do not fit in one row, or the
// screen is in portrait (a phone or a tablet: `maxPerRow` 3), the chain folds onto a second row and
// the line runs back to the left between the rows, like a multi-effect unit. A tap selects a slot, the LED switches its bypass, and a long
// press (a mouse: a short drag) picks a tab up to move it.

export interface ChainSlot {
  slot: number;
  name: string;
  typeId: number;
  bypassed: boolean;
}

interface EffectChainProps {
  slots: readonly ChainSlot[];
  types: readonly Synth80FxEffectType[];
  selected: number;
  disabled: boolean;
  onSelect: (slot: number) => void;
  onToggleBypass: (slot: number) => void;
  onSelectType: (slot: number, type: Synth80FxEffectType) => void;
  onMove: (src: number, target: number) => void;
  /** At most this many tabs a row (the view passes 3 in portrait, for two rows). */
  maxPerRow?: number;
}

const TAB_H = 36;
const TAB_MIN_W = 96;
const COL_GAP = 16;
const ROW_GAP = 22;
/** Room left and right of the tabs for the line's ends and its fold. */
const SIDE = 10;
const LINE = LCD_INK;
const DIVIDER = '1px solid rgba(0,0,0,0.35)';

const slotKey = (slot: number) => `slot-${slot}`;

function useWidth(): [(el: HTMLElement | null) => void, number, HTMLElement | null] {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [width, setWidth] = useState(0);
  // One justified effect: observes the element's width (external system).
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      setWidth(Math.floor(entries[0]?.contentRect.width ?? 0));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, width, el];
}

/**
 * dnd-kit moves the dragged tab by the pointer's travel in screen pixels. When the chain sits in a
 * scaled box (the Synth-80 editor shrunk to fit a tablet), the tab's own pixels are smaller or
 * larger by that scale, so the travel is converted back.
 */
function unscaled(box: HTMLElement | null): Modifier {
  return ({ transform }) => {
    const k = box && box.offsetWidth > 0 ? box.getBoundingClientRect().width / box.offsetWidth : 1;
    return k > 0 && k !== 1 ? { ...transform, x: transform.x / k, y: transform.y / k } : transform;
  };
}

/** Slots per row: all five when they fit, otherwise as many as fit (at least two). */
export function slotsPerRow(width: number): number {
  const usable = width - SIDE * 2;
  const fit = Math.floor((usable + COL_GAP) / (TAB_MIN_W + COL_GAP));
  return Math.min(SLOT_COUNT, Math.max(2, fit));
}

/** The signal line: in from the left, → between the tabs, folding back between rows, out right. */
function SignalLine({ width, perRow }: { width: number; perRow: number }) {
  const rows = Math.ceil(SLOT_COUNT / perRow);
  const colW = (width - SIDE * 2 - COL_GAP * (perRow - 1)) / perRow;
  const left = (i: number) => SIDE + (i % perRow) * (colW + COL_GAP);
  const midY = (row: number) => row * (TAB_H + ROW_GAP) + TAB_H / 2;
  const height = rows * TAB_H + (rows - 1) * ROW_GAP;
  const segments: string[] = [`M 0 ${midY(0)} H ${left(0)}`];
  const arrows: { x: number; y: number }[] = [];
  const r = 5;
  for (let i = 1; i < SLOT_COUNT; i++) {
    const row = Math.floor(i / perRow);
    const prevRow = Math.floor((i - 1) / perRow);
    const prevRight = left(i - 1) + colW;
    if (row === prevRow) {
      segments.push(`M ${prevRight} ${midY(row)} H ${left(i)}`);
    } else {
      // Out to the right edge, down into the gap, back along it, down, into the next row.
      const y0 = midY(prevRow);
      const gapY = y0 + TAB_H / 2 + ROW_GAP / 2;
      const xr = width - SIDE / 2;
      const xl = SIDE / 2;
      segments.push(
        `M ${prevRight} ${y0} H ${xr - r} Q ${xr} ${y0} ${xr} ${y0 + r} V ${gapY - r} Q ${xr} ${gapY} ${xr - r} ${gapY}` +
          ` H ${xl + r} Q ${xl} ${gapY} ${xl} ${gapY + r} V ${midY(row) - r} Q ${xl} ${midY(row)} ${xl + r} ${midY(row)} H ${left(i)}`,
      );
    }
    arrows.push({ x: left(i), y: midY(row) });
  }
  const last = SLOT_COUNT - 1;
  segments.push(`M ${left(last) + colW} ${midY(Math.floor(last / perRow))} H ${width}`);
  return (
    <Box
      component="svg"
      aria-hidden="true"
      width={width}
      height={height}
      sx={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'visible' }}
    >
      <path d={segments.join(' ')} stroke={LINE} strokeWidth={1.5} fill="none" />
      {arrows.map((a) => (
        <path
          key={`${a.x}-${a.y}`}
          d={`M ${a.x - 7} ${a.y - 4} L ${a.x - 2} ${a.y} L ${a.x - 7} ${a.y + 4}`}
          stroke={LINE}
          strokeWidth={1.5}
          fill="none"
        />
      ))}
    </Box>
  );
}

function ChevronDown() {
  return (
    <Box
      component="svg"
      viewBox="0 0 24 24"
      aria-hidden="true"
      sx={{ width: 18, height: 18, fill: 'currentColor' }}
    >
      <path d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6z" />
    </Box>
  );
}

function SlotTab({
  item,
  selected,
  disabled,
  dragging,
  onSelect,
  onToggleBypass,
  onOpenMenu,
}: {
  item: ChainSlot;
  selected: boolean;
  disabled: boolean;
  dragging: boolean;
  onSelect: () => void;
  onToggleBypass: () => void;
  onOpenMenu: (anchor: HTMLElement) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: slotKey(item.slot),
    disabled,
  });
  const off = item.typeId === 0;
  const textColor = selected ? LCD_INK_LIGHT : off ? LCD_INK_FAINT : LCD_INK;
  return (
    <Box
      ref={setNodeRef}
      sx={{
        position: 'relative',
        zIndex: isDragging ? 2 : 1,
        height: TAB_H,
        minWidth: 0,
        display: 'flex',
        alignItems: 'stretch',
        borderRadius: '4px',
        overflow: 'hidden',
        bgcolor: selected ? LCD_FILL : 'rgba(0,0,0,0.18)',
        border: '1px solid rgba(0,0,0,0.35)',
        // As the plugin: a bypassed slot is faded (less when it is the active one), a lifted tab more.
        opacity: isDragging ? 0.35 : item.bypassed ? (selected ? 0.7 : 0.5) : disabled ? 0.5 : 1,
        transform: CSS.Translate.toString(transform),
        transition: dragging ? transition : undefined,
      }}
    >
      <ButtonBase
        aria-label={`${item.bypassed ? 'Enable' : 'Bypass'} slot ${item.slot + 1}`}
        aria-pressed={!item.bypassed}
        disabled={disabled}
        onClick={onToggleBypass}
        sx={{ width: 26, flexShrink: 0, borderRight: DIVIDER }}
      >
        <Box
          sx={{
            width: 9,
            height: 9,
            borderRadius: '50%',
            border: `1px solid ${selected ? LCD_INK_LIGHT : LCD_INK}`,
            bgcolor: item.bypassed ? 'transparent' : selected ? LCD_INK_LIGHT : LCD_INK,
          }}
        />
      </ButtonBase>
      <Box
        {...attributes}
        {...listeners}
        role="button"
        aria-label={`Slot ${item.slot + 1}: ${item.name}${item.bypassed ? ' (bypassed)' : ''}`}
        aria-pressed={selected}
        onClick={() => {
          if (!disabled) onSelect();
        }}
        sx={{
          flex: 1,
          minWidth: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          px: 0.5,
          color: textColor,
          fontSize: '11.5px',
          fontWeight: 700,
          letterSpacing: '0.04em',
          lineHeight: 1.05,
          textAlign: 'center',
          overflow: 'hidden',
          // Up to two lines: Synth-80 has long names ("Digital Chorus", "Arpeggiator").
          '& > span': {
            display: '-webkit-box',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
            overflowWrap: 'anywhere',
          },
          touchAction: 'manipulation',
          cursor: disabled ? 'default' : isDragging ? 'grabbing' : 'grab',
          userSelect: 'none',
          WebkitUserSelect: 'none',
          outline: 'none',
        }}
      >
        <span>{item.name}</span>
      </Box>
      <ButtonBase
        aria-label={`Slot ${item.slot + 1} effect menu`}
        aria-haspopup="menu"
        disabled={disabled}
        onClick={(e) => onOpenMenu(e.currentTarget)}
        sx={{
          width: 24,
          flexShrink: 0,
          borderLeft: DIVIDER,
          color: selected ? LCD_INK_LIGHT : LCD_INK,
        }}
      >
        <ChevronDown />
      </ButtonBase>
    </Box>
  );
}

export function EffectChain({
  slots,
  types,
  selected,
  disabled,
  onSelect,
  onToggleBypass,
  onSelectType,
  onMove,
  maxPerRow = SLOT_COUNT,
}: EffectChainProps) {
  const [measure, width, box] = useWidth();
  const [dragging, setDragging] = useState(false);
  const [menu, setMenu] = useState<{ slot: number; anchor: HTMLElement } | null>(null);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const perRow = Math.min(maxPerRow, width > 0 ? slotsPerRow(width) : SLOT_COUNT);
  const ids = slots.map((s) => slotKey(s.slot));
  const menuTypeId = menu ? slots[menu.slot]?.typeId : undefined;

  const handleDragEnd = (e: DragEndEvent) => {
    setDragging(false);
    if (!e.over || e.active.id === e.over.id) return;
    const src = ids.indexOf(String(e.active.id));
    const target = ids.indexOf(String(e.over.id));
    if (src >= 0 && target >= 0) onMove(src, target);
  };

  return (
    <Box ref={measure} sx={{ position: 'relative', width: '100%' }}>
      {width > 0 && <SignalLine width={width} perRow={perRow} />}
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        modifiers={[restrictToParentElement, unscaled(box)]}
        onDragStart={() => setDragging(true)}
        onDragCancel={() => setDragging(false)}
        onDragEnd={handleDragEnd}
      >
        <SortableContext items={ids} strategy={rectSortingStrategy}>
          <Box
            sx={{
              position: 'relative',
              display: 'grid',
              gridTemplateColumns: `repeat(${perRow}, minmax(0, 1fr))`,
              columnGap: `${COL_GAP}px`,
              rowGap: `${ROW_GAP}px`,
              px: `${SIDE}px`,
            }}
          >
            {slots.map((item) => (
              <SlotTab
                key={item.slot}
                item={item}
                selected={item.slot === selected}
                disabled={disabled}
                dragging={dragging}
                onSelect={() => onSelect(item.slot)}
                onToggleBypass={() => onToggleBypass(item.slot)}
                onOpenMenu={(anchor) => setMenu({ slot: item.slot, anchor })}
              />
            ))}
          </Box>
        </SortableContext>
      </DndContext>
      <Menu
        open={menu !== null}
        anchorEl={menu?.anchor}
        onClose={() => setMenu(null)}
        marginThreshold={4}
        slotProps={{
          paper: {
            sx: {
              bgcolor: MENU_SURFACE,
              color: MENU_TEXT,
              border: `1px solid ${MENU_BORDER}`,
              minWidth: 160,
              maxHeight: 'calc(100dvh - 16px)',
            },
          },
          list: { sx: { py: 0.25 } },
        }}
      >
        {types.map((t) => (
          <MenuItem
            key={t.id}
            selected={t.id === menuTypeId}
            onClick={() => {
              if (menu) onSelectType(menu.slot, t);
              setMenu(null);
            }}
            sx={{
              fontSize: 14,
              py: 0.75,
              minHeight: 0,
              color: MENU_TEXT,
              '&:hover': { bgcolor: 'rgba(0, 0, 0, 0.08)' },
              '&.Mui-selected': { bgcolor: 'rgba(79, 195, 247, 0.32)' },
              '&.Mui-selected:hover': { bgcolor: 'rgba(79, 195, 247, 0.42)' },
            }}
          >
            {t.name}
          </MenuItem>
        ))}
      </Menu>
    </Box>
  );
}
