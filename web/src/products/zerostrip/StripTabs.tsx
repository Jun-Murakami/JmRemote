import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { restrictToHorizontalAxis, restrictToParentElement } from '@dnd-kit/modifiers';
import {
  horizontalListSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import { Fragment, useState } from 'react';
import { isOn, useParam, useParamSelect } from '../../core';
import {
  EFFECTS,
  type EffectId,
  SLOT_COUNT,
  type Unit,
  unitEffect,
  unitName,
  unitParamPrefix,
} from './strip';

// The chain, drawn like the plugin's tab strip: each slot is a tab with its bypass lamp on the
// left, the effect's name, and ▼ for the effect menu; the shown slot is the blue one. A tap shows
// a slot, the lamp switches its bypass, and a long press (a mouse: a short drag) picks a tab up to
// move it, as on Synth-80 FX. All five are in one row: the names are short enough.

export const TAB_H = 38;
const DIVIDER = '1px solid rgba(0, 0, 0, 0.45)';
const SLOT_IDS = Array.from({ length: SLOT_COUNT }, (_, i) => `slot-${i}`);
const MENU: readonly { id: EffectId | null; name: string }[] = [
  ...EFFECTS,
  { id: null, name: 'Empty' },
];

const ARROW_W = 8;
/** The longest name beside a lamp ("Comp") in the tab's face, in em, with a little room. */
const LONGEST_NAME_EM = 2.75;

/**
 * The sizes in a row `width` wide. The lamp and ▼ get what the longest name leaves at a readable
 * size, 11 to 20 px; the name then fills the rest, up to 12.5 px. So no name is cut on any phone.
 */
export function tabSizes(width: number): { cell: number; font: number } {
  const tab = (width - ARROW_W * (SLOT_COUNT - 1)) / SLOT_COUNT - 2; // less the border
  const cell = Math.floor(Math.min(20, Math.max(11, (tab - 31) / 2)));
  return { cell, font: Math.min(12.5, (tab - cell * 2) / LONGEST_NAME_EM) };
}

function BypassLamp({ unit, selected, disabled, onSelect }: LampProps) {
  const bypass = useParam(`${unitParamPrefix(unit)}BYPASS`);
  const bypassed = isOn(bypass.param?.value ?? 0);
  const color = selected ? 'background.paper' : 'primary.main';
  return (
    <ButtonBase
      aria-label={`${bypassed ? 'Enable' : 'Bypass'} ${unitName(unit)}`}
      aria-pressed={!bypassed}
      disabled={disabled || !bypass.param}
      onClick={() => {
        bypass.commit(bypassed ? 0 : 1);
        onSelect();
      }}
      sx={{ width: '100%', height: '100%' }}
    >
      <Box
        sx={{
          width: 9,
          height: 9,
          borderRadius: '50%',
          border: '1px solid',
          borderColor: color,
          bgcolor: bypassed ? 'transparent' : color,
        }}
      />
    </ButtonBase>
  );
}

interface LampProps {
  unit: number;
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
}

interface SlotTabProps {
  slot: number;
  unit: Unit;
  selected: boolean;
  disabled: boolean;
  dragging: boolean;
  sizes: ReturnType<typeof tabSizes>;
  onSelect: () => void;
  onOpenMenu: (anchor: HTMLElement) => void;
}

function SlotTab(props: SlotTabProps) {
  const { slot, unit, selected, disabled, dragging, sizes, onSelect, onOpenMenu } = props;
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: SLOT_IDS[slot],
    disabled,
  });
  const bypassed = useParamSelect(unit === null ? '' : `${unitParamPrefix(unit)}BYPASS`, (p) =>
    isOn(p?.value ?? 0),
  );
  const name = unit === null ? 'Empty' : unitEffect(unit).name;
  const ink = selected ? 'background.paper' : 'text.primary';
  return (
    <Box
      ref={setNodeRef}
      style={{
        transform: CSS.Translate.toString(transform),
        transition: dragging ? transition : undefined,
      }}
      sx={{
        position: 'relative',
        zIndex: isDragging ? 2 : 1,
        flex: '1 1 0',
        minWidth: 0,
        height: TAB_H,
        display: 'flex',
        alignItems: 'stretch',
        borderRadius: 0.5,
        overflow: 'hidden',
        bgcolor: selected ? 'primary.main' : '#363636',
        border: '1px solid',
        borderColor: selected ? 'primary.main' : 'rgba(255, 255, 255, 0.16)',
        // As the plugin: a bypassed slot is faded (less when it is the shown one), a lifted tab more.
        opacity: isDragging ? 0.35 : bypassed ? (selected ? 0.7 : 0.5) : disabled ? 0.5 : 1,
      }}
    >
      {unit !== null && (
        <Box sx={{ width: sizes.cell, flexShrink: 0, borderRight: DIVIDER }}>
          <BypassLamp unit={unit} selected={selected} disabled={disabled} onSelect={onSelect} />
        </Box>
      )}
      <Box
        {...attributes}
        {...listeners}
        role="button"
        aria-label={`Slot ${slot + 1}: ${name}${bypassed ? ' (bypassed)' : ''}`}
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
          color: unit === null && !selected ? 'text.secondary' : ink,
          fontSize: `${sizes.font}px`,
          fontWeight: 600,
          lineHeight: 1,
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          touchAction: 'manipulation',
          cursor: disabled ? 'default' : isDragging ? 'grabbing' : 'grab',
          userSelect: 'none',
          WebkitUserSelect: 'none',
          WebkitTouchCallout: 'none',
          outline: 'none',
        }}
      >
        {name}
      </Box>
      <ButtonBase
        aria-label={`Choose the effect of slot ${slot + 1}`}
        aria-haspopup="menu"
        disabled={disabled}
        onClick={(e) => onOpenMenu(e.currentTarget)}
        sx={{ width: sizes.cell, flexShrink: 0, borderLeft: DIVIDER, color: ink }}
      >
        <Box
          component="svg"
          viewBox="0 0 24 24"
          aria-hidden="true"
          sx={{ width: 15, height: 15, flexShrink: 0, fill: 'currentColor' }}
        >
          <path d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6z" />
        </Box>
      </ButtonBase>
    </Box>
  );
}

export interface StripTabsProps {
  units: readonly Unit[];
  selected: number;
  disabled: boolean;
  /** The row's width in px. */
  width: number;
  onSelect: (slot: number) => void;
  onInsert: (slot: number, effect: EffectId | null) => void;
  onMove: (from: number, to: number) => void;
}

export function StripTabs(props: StripTabsProps) {
  const { units, selected, disabled, width, onSelect, onInsert, onMove } = props;
  const [dragging, setDragging] = useState(false);
  const [menu, setMenu] = useState<{ slot: number; anchor: HTMLElement } | null>(null);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const sizes = tabSizes(width);
  const menuUnit = menu ? units[menu.slot] : null;
  const menuEffect = menuUnit === null ? null : unitEffect(menuUnit).id;

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    setDragging(false);
    if (over) onMove(SLOT_IDS.indexOf(String(active.id)), SLOT_IDS.indexOf(String(over.id)));
  };

  return (
    <>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        modifiers={[restrictToHorizontalAxis, restrictToParentElement]}
        onDragStart={() => setDragging(true)}
        onDragCancel={() => setDragging(false)}
        onDragEnd={handleDragEnd}
      >
        <SortableContext items={SLOT_IDS} strategy={horizontalListSortingStrategy}>
          <Box sx={{ display: 'flex', alignItems: 'center', width }}>
            {units.map((unit, slot) => (
              <Fragment key={SLOT_IDS[slot]}>
                {slot > 0 && (
                  <Box
                    aria-hidden="true"
                    sx={{
                      width: ARROW_W,
                      flexShrink: 0,
                      textAlign: 'center',
                      fontSize: 9,
                      lineHeight: 1,
                      color: 'text.secondary',
                    }}
                  >
                    →
                  </Box>
                )}
                <SlotTab
                  slot={slot}
                  unit={unit}
                  selected={slot === selected}
                  disabled={disabled}
                  dragging={dragging}
                  sizes={sizes}
                  onSelect={() => onSelect(slot)}
                  onOpenMenu={(anchor) => setMenu({ slot, anchor })}
                />
              </Fragment>
            ))}
          </Box>
        </SortableContext>
      </DndContext>
      <Menu
        open={menu !== null}
        anchorEl={menu?.anchor}
        onClose={() => setMenu(null)}
        marginThreshold={4}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ paper: { sx: { minWidth: 120 } }, list: { sx: { py: 0.25 } } }}
      >
        {MENU.map((entry) => (
          <MenuItem
            key={entry.name}
            selected={entry.id === menuEffect}
            onClick={() => {
              if (menu) onInsert(menu.slot, entry.id);
              setMenu(null);
            }}
            sx={{ fontSize: 15, py: 0.9, minHeight: 0 }}
          >
            {entry.name}
          </MenuItem>
        ))}
      </Menu>
    </>
  );
}
