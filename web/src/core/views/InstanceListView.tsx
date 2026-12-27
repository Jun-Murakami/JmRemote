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
import { restrictToVerticalAxis } from '@dnd-kit/modifiers';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import FilterCenterFocusIcon from '@mui/icons-material/FilterCenterFocus';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import IconButton from '@mui/material/IconButton';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { DragHandleIcon, ProductHeader, ProductIcon } from '../../design';
import type { PublicInstanceInfo } from '../../protocol/generated/messages';
import { BypassButton } from '../components/BypassButton';
import { StaleHomeScreenNotice } from '../components/HomeScreenNotice';
import { StatusChip } from '../components/StatusChip';
import { headerGap, headerHeight, screenPadding } from '../components/screenPadding';
import type { DemoInstance } from '../demo/types';
import { instanceLabel } from '../instanceLabel';
import { moveId } from '../instanceOrder';
import { rememberListScroll, restoreListScroll } from '../listScroll';
import { switchScreen } from '../screenTransition';
import { useRemoteStore } from '../store/remoteStore';

interface InstanceListViewProps {
  /** Simulated instances for the Demo Mode button (assembled by the app from the products). */
  demoInstances: readonly DemoInstance[];
}

export function InstanceListView({ demoInstances }: InstanceListViewProps) {
  const demo = useRemoteStore((s) => s.demo);
  const instances = useRemoteStore((s) => s.instances);
  const selectInstance = useRemoteStore((s) => s.selectInstance);
  const invokeCommand = useRemoteStore((s) => s.invokeCommand);
  const enterDemoMode = useRemoteStore((s) => s.enterDemoMode);
  const exitDemoMode = useRemoteStore((s) => s.exitDemoMode);
  const reorderInstances = useRemoteStore((s) => s.reorderInstances);
  const notice = useRemoteStore((s) => s.listNotice);
  const dismissNotice = useRemoteStore((s) => s.dismissListNotice);
  const ids = instances.map((i) => i.instanceId);
  const open = (instanceId: string, presets: boolean) =>
    switchScreen(
      'forward',
      () => selectInstance(instanceId, { presets }),
      () => useRemoteStore.getState().snapshot !== null,
    );

  // The whole card (except its buttons) is the drag handle. Touch: hold briefly, so a swipe
  // still scrolls the list; mouse: move a few pixels. Keyboard: focus the ≡ handle, Space.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = ids.indexOf(String(active.id));
    const to = ids.indexOf(String(over.id));
    reorderInstances(moveId(ids, from, to));
  };

  return (
    <Box
      className="screen"
      sx={{
        height: '100dvh',
        display: 'flex',
        flexDirection: 'column',
        ...screenPadding,
      }}
    >
      <Box sx={{ mb: headerGap, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        <Box sx={{ minHeight: headerHeight, display: 'flex', alignItems: 'center' }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <ProductHeader
              name="JmRemote — Plugins"
              right={
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                  <StatusChip label={demo ? 'DEMO' : 'CONNECTED'} demo={demo} />
                  {demo && (
                    <Button size="small" variant="outlined" onClick={exitDemoMode}>
                      Exit
                    </Button>
                  )}
                </Stack>
              }
            />
          </Box>
        </Box>
        <StaleHomeScreenNotice />
      </Box>

      <Box
        ref={restoreListScroll}
        onScroll={(e) => rememberListScroll(e.currentTarget)}
        sx={{ flex: 1, overflowY: 'auto' }}
      >
        {instances.length === 0 ? (
          <>
            <Paper elevation={2} sx={{ p: 3, textAlign: 'center', borderRadius: 2 }}>
              <Typography variant="body2" color="textSecondary">
                No plugins connected.
              </Typography>
            </Paper>
            {/* Under the card and grey: less important than the line in the card. */}
            <Typography
              variant="body2"
              color="textSecondary"
              sx={{ mt: 2, px: 1, textAlign: 'center', lineHeight: 1.6 }}
            >
              Open a supported plugin in your DAW and turn its Remote button on (it turns on by
              itself while JmRemote Hub is running).
            </Typography>
            {/* The connection stands already, so this Demo Mode lasts until Exit. */}
            <Box sx={{ mt: 3, textAlign: 'center' }}>
              <Button
                variant="outlined"
                color="inherit"
                onClick={() => enterDemoMode(demoInstances, { untilExit: true })}
                sx={{ color: 'text.secondary', touchAction: 'manipulation' }}
              >
                Try Demo Mode
              </Button>
            </Box>
          </>
        ) : (
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            modifiers={[restrictToVerticalAxis]}
            onDragEnd={handleDragEnd}
          >
            <SortableContext items={ids} strategy={verticalListSortingStrategy}>
              <Stack spacing={1.5}>
                {instances.map((inst) => (
                  <InstanceCard
                    key={inst.instanceId}
                    inst={inst}
                    onIdentify={() =>
                      invokeCommand({ command: 'ui.identify', args: {} }, inst.instanceId)
                    }
                    onOpen={() => open(inst.instanceId, false)}
                    onOpenPresets={() => open(inst.instanceId, true)}
                  />
                ))}
              </Stack>
            </SortableContext>
          </DndContext>
        )}
      </Box>

      {/* The phone came back here by itself (plugin closed, or Demo Mode ended) and says why. */}
      <Snackbar
        open={notice !== null}
        autoHideDuration={6000}
        onClose={(_, reason) => {
          if (reason !== 'clickaway') dismissNotice();
        }}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        sx={{ bottom: 'max(16px, env(safe-area-inset-bottom))' }}
      >
        <Alert
          severity="info"
          variant="filled"
          onClose={dismissNotice}
          sx={{ width: '100%', alignItems: 'center' }}
        >
          {notice?.kind === 'closed' && (
            <>
              <strong>{notice.pluginName}</strong>{' '}
              {notice.placeholder ? notice.track : `(${notice.track})`} was closed in the DAW.
            </>
          )}
          {notice?.kind === 'connected' && 'Connected to JmRemote Hub. Demo Mode has ended.'}
        </Alert>
      </Snackbar>
    </Box>
  );
}

/** Stops a press on the card's buttons from starting a drag. */
const keepFromDrag = {
  onMouseDown: (e: { stopPropagation: () => void }) => e.stopPropagation(),
  onTouchStart: (e: { stopPropagation: () => void }) => e.stopPropagation(),
};

/** Narrower than most phones (360 px is common): the plugin names need every pixel. */
const NARROW = '@media (max-width: 374px)';
/** An iPhone with Display Zoom (320 px), a folded phone. The icon makes room for the name. */
const VERY_NARROW = '@media (max-width: 359px)';

function InstanceCard({
  inst,
  onIdentify,
  onOpen,
  onOpenPresets,
}: {
  inst: PublicInstanceInfo;
  onIdentify: () => void;
  onOpen: () => void;
  /** The preset name was tapped: straight to the synth's preset browser. */
  onOpenPresets: () => void;
}) {
  const label = instanceLabel(inst);
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: inst.instanceId });

  return (
    <Paper
      ref={setNodeRef}
      {...listeners}
      elevation={isDragging ? 8 : 2}
      sx={{
        py: 1,
        pl: 1.5,
        pr: 1,
        borderRadius: 2,
        // DAW track colour as a stripe on the left (kept transparent without one, so every card
        // lines up).
        borderLeft: '4px solid',
        borderLeftColor: label.trackColor ?? 'transparent',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: 1.5,
        [NARROW]: { gap: 1, pl: 1 },
        position: 'relative',
        zIndex: isDragging ? 1 : 'auto',
        transform: CSS.Translate.toString(transform),
        transition,
        cursor: isDragging ? 'grabbing' : 'grab',
        // A swipe still scrolls; a hold picks the card up (TouchSensor delay).
        touchAction: 'manipulation',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        WebkitTouchCallout: 'none',
        outline: isDragging ? '1px solid' : 'none',
        outlineColor: 'primary.main',
      }}
    >
      <Box sx={{ flexShrink: 0, [VERY_NARROW]: { display: 'none' } }}>
        <ProductIcon pluginType={inst.pluginType} size={34} />
      </Box>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        {/* A long preset name is cut off; the plugin name beside it is not. */}
        <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, [NARROW]: { gap: 0.5 } }}>
          <Typography
            variant="subtitle1"
            noWrap
            sx={{ fontWeight: 700, flexShrink: label.presetName ? 0 : 1, maxWidth: '100%' }}
          >
            {label.pluginName}
          </Typography>
          {label.presetName && (
            <ButtonBase
              disableRipple
              onClick={onOpenPresets}
              title="Browse presets"
              {...keepFromDrag}
              sx={{
                minWidth: 0,
                color: 'text.primary',
                touchAction: 'manipulation',
                // Boxed like the preset browser's buttons: it can be tapped.
                px: 0.75,
                [NARROW]: { px: 0.5 },
                border: '1px solid rgba(255, 255, 255, 0.22)',
                borderRadius: 0.5,
                '&:hover, &:active': { color: 'primary.main', borderColor: 'primary.main' },
                '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main' },
                // The text is small: the tap area reaches past it, over the line below as well.
                '&::after': {
                  content: '""',
                  position: 'absolute',
                  top: -12,
                  bottom: -12,
                  left: -8,
                  right: -8,
                  minWidth: 44,
                },
              }}
            >
              <Typography variant="caption" noWrap sx={{ lineHeight: 1.5 }}>
                {label.presetName}
              </Typography>
            </ButtonBase>
          )}
        </Box>
        <Typography variant="caption" color="textSecondary" noWrap component="div">
          <Box component="span" sx={label.placeholder ? { fontStyle: 'italic' } : undefined}>
            {label.track}
          </Box>
          {label.format && ` · ${label.format}`}
        </Typography>
      </Box>
      {/* Bypass comes first: a synth has none, and the other two stay in line down the list. */}
      <Stack direction="row" sx={{ alignItems: 'center', mr: -0.75 }} {...keepFromDrag}>
        {/* The icon buttons are a little narrower than usual, to leave room for the names. */}
        <BypassButton
          inst={inst}
          label={`Bypass ${label.pluginName}`}
          sx={{ color: 'primary.main', width: 36, height: 40 }}
        />
        <IconButton
          color="primary"
          onClick={onIdentify}
          aria-label={`Identify ${label.pluginName}`}
          title="Identify"
          sx={{ p: 0, width: 36, height: 40, touchAction: 'manipulation' }}
        >
          <FilterCenterFocusIcon />
        </IconButton>
        <Button
          size="small"
          variant="contained"
          onClick={onOpen}
          // As tall as the icon buttons beside it, and only as wide as the word needs.
          sx={{
            alignSelf: 'stretch',
            ml: 0.5,
            minWidth: 0,
            px: 1,
            fontWeight: 700,
            touchAction: 'manipulation',
          }}
        >
          Open
        </Button>
      </Stack>
      <Box
        ref={setActivatorNodeRef}
        {...attributes}
        aria-label={`Reorder ${label.pluginName}`}
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: 28,
          height: 40,
          flexShrink: 0,
          color: 'text.secondary',
          borderRadius: 1,
          '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main' },
        }}
      >
        <DragHandleIcon />
      </Box>
    </Paper>
  );
}
