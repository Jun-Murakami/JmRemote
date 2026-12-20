// MIXER page (PERFORMANCE): the plugin's 8-part mixer (Synth81Z webui PerformanceMixer.tsx), a row
// per part: # | M S | Voice (◀ name ▶) | Voices | Key Lo | Key Hi | Detune | Shift | Pan | Volume.
// A phone in portrait splits each row in two lines after the part's number (M S Voice Volume /
// Voices .. Pan).
//
// The hardware's own columns (LFO / Rcv Ch / µTune) are hidden; the ＞ at the top of the header
// shows them beyond the screen's width (the mixer keeps its width, the page scrolls sideways to
// them) and ＜ hides them again.
//
// Values are the plugin's raw values (Synth81zState.mixer); edits go back as synth81z.editPart with
// the Performance's generation, thinned out while dragging, and the sent value is shown until the
// plugin's state has it (as the plugin's own mixer does).
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import { type ReactNode, useMemo, useState } from 'react';
import { useActiveInstance, useInstanceStateValue, useInvokeCommand } from '../../../core';
import type { JsonObject, Synth81ZMixer } from '../../../protocol/types';
import { useElementSize } from '../editor/hooks';
import { VOICE_STRIP } from '../editor/labels';
import { readSynth81zState } from '../state';
import {
  AMBER,
  DragNumber,
  GROUP_BORDER,
  HFader,
  MenuSelect,
  READOUT_BG,
  READOUT_BORDER,
  RED,
  TEXT,
  TEXT_SOFT,
  Toggle,
  useOptimistic,
  useThrottledSend,
  WARN,
} from './controls';
import {
  DETUNE_CENTER,
  LFO_OPTIONS,
  LFO_OWN,
  lfoValue,
  maxNotesLimit,
  NOTE_SHIFT_CENTER,
  noteName,
  type PartField,
  panLabel,
  readMixer,
  receiveChannelLabel,
  signedLabel,
} from './model';

/** The mixer's state (null while no Performance is live). Re-renders only when it changes. */
export function useMixerState(): Synth81ZMixer | null {
  const raw = useInstanceStateValue('mixer');
  return useMemo(() => readMixer(raw), [raw]);
}

/** Wide enough for a part on one line. */
const ONE_LINE_MIN_W = 680;
/** The hardware columns: LFO, Rcv Ch, µTune (and the gaps and the divider). */
const HW_COLS = '74px 58px 52px';
const HW_W = 74 + 58 + 52 + 2 * 4 + 13;
const ONE_LINE_COLS =
  '22px 64px minmax(120px, 2fr) 50px 46px 46px 44px 44px minmax(96px, 1fr) minmax(110px, 1.4fr)';
/**
 * Two lines a part (no column headings: each value has its label on its left). The part's number
 * with M and S under it on the left of both lines; line 1: Voice, Pan, Vol; line 2: Voices (with
 * the polyphony after it), Lo, Hi, Det, Sft.
 */
const TWO_LINE_COLS = '28px minmax(0, 1fr)';
const LINE1_COLS = 'minmax(96px, 1.25fr) minmax(86px, 1fr) minmax(86px, 1fr)';
const LINE2_COLS =
  'minmax(0, 1.4fr) minmax(0, 1fr) minmax(0, 1fr) minmax(0, 0.85fr) minmax(0, 0.95fr)';
/** The hardware columns of two-line rows: LFO on line 1, Ch and µT on line 2. */
const HW_W_TWO = 160;

/** A value with its label on its left (two-line rows). */
function Labelled({
  label,
  children,
  after,
}: {
  label: string;
  children: ReactNode;
  after?: ReactNode;
}) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: '3px', minWidth: 0 }}>
      <Box component="span" sx={{ fontSize: 10.5, color: TEXT_SOFT, flexShrink: 0 }}>
        {label}
      </Box>
      <Box sx={{ flex: 1, minWidth: 0 }}>{children}</Box>
      {after}
    </Box>
  );
}

// ---- one part -------------------------------------------------------------------------------------

/** A part's value: shown as sent until the plugin's state has it, sent thinned out. */
function usePartValue(
  mixer: Synth81ZMixer,
  part: number,
  field: PartField,
  host: number,
  toRaw: (v: number) => number = (v) => v,
): [number, (value: number, final: boolean) => void] {
  const invoke = useInvokeCommand();
  const [shown, setShown] = useOptimistic(host);
  const send = useThrottledSend((value) =>
    invoke({
      command: 'synth81z.editPart',
      args: { generation: mixer.generation, part, field, value: toRaw(value) },
    }),
  );
  return [
    shown,
    (value, final) => {
      setShown(value);
      send(value, final);
    },
  ];
}

/** Edit in Single replaces the SINGLE voice: the phone asks first (as the plugin does). */
function EditInSingleDialog({
  part,
  voice,
  single,
  onCancel,
  onConfirm,
}: {
  part: number;
  voice: string;
  single: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog open onClose={onCancel} aria-labelledby="edit-in-single-title">
      <DialogTitle id="edit-in-single-title" sx={{ fontSize: 16 }}>
        Edit in SINGLE
      </DialogTitle>
      <DialogContent sx={{ fontSize: 14, color: TEXT_SOFT }}>
        {`Part ${part + 1}'s voice "${voice || 'Init'}" goes to SINGLE in place of "${single || 'the SINGLE voice'}". Unsaved edits to the SINGLE voice are lost; the Performance is kept.`}
      </DialogContent>
      <DialogActions>
        <Button onClick={onCancel}>Cancel</Button>
        <Button onClick={onConfirm} color="warning" variant="contained">
          Edit in SINGLE
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function VoiceCell({
  mixer,
  part,
  disabled,
  compact = false,
  onOpenBrowser,
}: {
  mixer: Synth81ZMixer;
  part: number;
  disabled: boolean;
  /** Two-line rows: narrower ◀ ▶ (more of the name shows). */
  compact?: boolean;
  /** Opens the Voice browser to pick this part's voice. */
  onOpenBrowser: (part: number) => void;
}) {
  const invoke = useInvokeCommand();
  const p = mixer.parts[part];
  const single = readSynth81zState({ current: useInstanceStateValue('current') } as JsonObject)
    .voice.current.name;
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [confirm, setConfirm] = useState(false);
  // ◀ ▶ step through the voice's library folder: none for a voice that did not come from it.
  const canStep = !disabled && p.path !== null;
  const step = (direction: -1 | 1) =>
    invoke({
      command: 'synth81z.stepPartVoice',
      args: { generation: mixer.generation, part, direction },
    });
  const arrow = (direction: -1 | 1) => (
    <ButtonBase
      disableRipple
      disabled={!canStep}
      onClick={() => step(direction)}
      aria-label={`Part ${part + 1}: ${direction < 0 ? 'previous' : 'next'} voice`}
      sx={{
        width: compact ? 18 : 26,
        height: 30,
        flexShrink: 0,
        color: TEXT_SOFT,
        fontSize: 11,
        borderRadius: '3px',
        '&.Mui-disabled': { opacity: 0.35 },
      }}
    >
      {direction < 0 ? '◀' : '▶'}
    </ButtonBase>
  );
  const close = () => setAnchor(null);
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', minWidth: 0 }}>
      {arrow(-1)}
      <ButtonBase
        disableRipple
        disabled={disabled}
        aria-label={`Part ${part + 1} voice ${p.name || 'Init'}: choose`}
        aria-haspopup="menu"
        onClick={(e) => setAnchor(e.currentTarget)}
        sx={{
          flex: 1,
          minWidth: 0,
          height: 30,
          px: 0.75,
          justifyContent: 'flex-start',
          borderRadius: '3px',
          border: `1px solid ${READOUT_BORDER}`,
          bgcolor: READOUT_BG,
          color: TEXT,
          fontSize: 12.5,
          whiteSpace: 'nowrap',
          overflow: 'hidden',
        }}
      >
        <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {p.name || '—'}
        </Box>
        {p.edited && (
          <Box component="span" sx={{ color: AMBER, ml: 0.25 }}>
            *
          </Box>
        )}
      </ButtonBase>
      {arrow(1)}
      <Menu
        anchorEl={anchor}
        open={anchor !== null}
        onClose={close}
        slotProps={{ paper: { sx: { bgcolor: '#2a2a2a' } } }}
      >
        <MenuItem
          sx={{ fontSize: 14, minHeight: 44 }}
          onClick={() => {
            close();
            onOpenBrowser(part);
          }}
        >
          Open Browser
        </MenuItem>
        <MenuItem
          sx={{ fontSize: 14, minHeight: 44 }}
          onClick={() => {
            close();
            invoke({
              command: 'synth81z.capturePartVoice',
              args: { generation: mixer.generation, part },
            });
          }}
        >
          {`From Single (${single || 'Init'})`}
        </MenuItem>
        <MenuItem
          sx={{ fontSize: 14, minHeight: 44 }}
          onClick={() => {
            close();
            setConfirm(true);
          }}
        >
          Edit in Single
        </MenuItem>
      </Menu>
      {confirm && (
        <EditInSingleDialog
          part={part}
          voice={p.name}
          single={single}
          onCancel={() => setConfirm(false)}
          onConfirm={() => {
            setConfirm(false);
            invoke({ command: 'synth81z.editPartVoiceInSingle', args: { part } });
          }}
        />
      )}
    </Box>
  );
}

function PartRow({
  mixer,
  part,
  oneLine,
  hw,
  baseW,
  disabled,
  onOpenBrowser,
}: {
  mixer: Synth81ZMixer;
  part: number;
  oneLine: boolean;
  hw: boolean;
  baseW: number;
  disabled: boolean;
  onOpenBrowser: (part: number) => void;
}) {
  const invoke = useInvokeCommand();
  const p = mixer.parts[part];
  const [maxNotes, setMaxNotes] = usePartValue(mixer, part, 'maxNotes', p.maxNotes);
  const [lowNote, setLowNote] = usePartValue(mixer, part, 'lowNote', p.lowNote);
  const [highNote, setHighNote] = usePartValue(mixer, part, 'highNote', p.highNote);
  const [detune, setDetune] = usePartValue(mixer, part, 'detune', p.detune);
  const [shift, setShift] = usePartValue(mixer, part, 'noteShift', p.noteShift);
  const [pan, setPan] = usePartValue(mixer, part, 'pan', p.pan, (v) => v + 100);
  const [volume, setVolume] = usePartValue(mixer, part, 'volume', p.volume);
  const [channel, setChannel] = usePartValue(mixer, part, 'receiveChannel', p.receiveChannel);
  const [mute, setMute] = usePartValue(mixer, part, 'mute', p.mute ? 1 : 0);
  const [micro, setMicro] = usePartValue(mixer, part, 'microTune', p.microTune ? 1 : 0);
  const soloed = mixer.solo === part;
  const active = maxNotes > 0;
  const dim = { opacity: active ? 1 : 0.5, transition: 'opacity 150ms ease' };
  const label = (text: string) => `Part ${part + 1} ${text}`;

  const selectLfo = (value: number) => {
    // Own ignores the hardware's choice: choosing one of those turns Own off first.
    const send = (field: PartField, v: number) =>
      invoke({
        command: 'synth81z.editPart',
        args: { generation: mixer.generation, part, field, value: v },
      });
    if (value === LFO_OWN) {
      send('lfoOwn', 1);
      return;
    }
    if (p.lfoOwn) send('lfoOwn', 0);
    if (value !== p.lfoSelect) send('lfoSelect', value);
  };

  const index = (
    <Box sx={{ color: VOICE_STRIP, fontWeight: 700, fontSize: 13, textAlign: 'center' }}>
      {part + 1}
    </Box>
  );
  const muteSolo = (
    <Box sx={{ display: 'flex', gap: '3px' }}>
      <Toggle
        on={mute === 1}
        label="M"
        color={AMBER}
        ariaLabel={label('mute')}
        disabled={disabled}
        onClick={() => setMute(mute === 1 ? 0 : 1, true)}
      />
      <Toggle
        on={soloed}
        label="S"
        color={RED}
        ariaLabel={label('solo')}
        disabled={disabled}
        onClick={() => invoke({ command: 'synth81z.setSolo', args: { part: soloed ? -1 : part } })}
      />
    </Box>
  );
  const voices = (
    <DragNumber
      value={maxNotes}
      min={0}
      max={maxNotesLimit(mixer, part)}
      format={String}
      onChange={setMaxNotes}
      ariaLabel={label('voices')}
      disabled={disabled}
      error={mixer.overCapacity && maxNotes > 0}
      pxPerStep={12}
    />
  );
  const keyLo = (
    <Box sx={dim}>
      <DragNumber
        value={lowNote}
        min={0}
        max={127}
        format={noteName}
        onChange={setLowNote}
        resetValue={0}
        ariaLabel={label('key low')}
        disabled={disabled}
      />
    </Box>
  );
  const keyHi = (
    <Box sx={dim}>
      <DragNumber
        value={highNote}
        min={0}
        max={127}
        format={noteName}
        onChange={setHighNote}
        resetValue={127}
        ariaLabel={label('key high')}
        disabled={disabled}
      />
    </Box>
  );
  const det = (
    <Box sx={dim}>
      <DragNumber
        value={detune}
        min={0}
        max={14}
        format={(v) => signedLabel(v - DETUNE_CENTER)}
        onChange={setDetune}
        resetValue={DETUNE_CENTER}
        ariaLabel={label('detune')}
        disabled={disabled}
        pxPerStep={12}
      />
    </Box>
  );
  const sh = (
    <Box sx={dim}>
      <DragNumber
        value={shift}
        min={0}
        max={48}
        format={(v) => signedLabel(v - NOTE_SHIFT_CENTER)}
        onChange={setShift}
        resetValue={NOTE_SHIFT_CENTER}
        ariaLabel={label('shift')}
        disabled={disabled}
        pxPerStep={8}
      />
    </Box>
  );
  const panFader = (
    <Box sx={{ ...dim, minWidth: 0 }}>
      <HFader
        value={pan}
        min={-100}
        max={100}
        bipolar
        format={panLabel}
        onChange={setPan}
        resetValue={0}
        ariaLabel={label('pan')}
        disabled={disabled}
        readoutWidth={oneLine ? 38 : 30}
      />
    </Box>
  );
  const volumeFader = (
    <Box sx={{ ...dim, minWidth: 0 }}>
      <HFader
        value={volume}
        min={0}
        max={99}
        format={String}
        onChange={setVolume}
        resetValue={99}
        ariaLabel={label('volume')}
        disabled={disabled}
        readoutWidth={oneLine ? 32 : 24}
      />
    </Box>
  );
  const voice = (
    <VoiceCell
      mixer={mixer}
      part={part}
      disabled={disabled}
      compact={!oneLine}
      onOpenBrowser={onOpenBrowser}
    />
  );

  const base = oneLine ? (
    <Box
      sx={{ display: 'grid', gridTemplateColumns: ONE_LINE_COLS, gap: '4px', alignItems: 'center' }}
    >
      {index}
      {muteSolo}
      {voice}
      {voices}
      {keyLo}
      {keyHi}
      {det}
      {sh}
      {panFader}
      {volumeFader}
    </Box>
  ) : (
    <Box
      sx={{ display: 'grid', gridTemplateColumns: TWO_LINE_COLS, gap: '4px', alignItems: 'center' }}
    >
      {/* The part's number, M and S under it, on the left of both lines. */}
      <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: '3px' }}>
        {index}
        <Toggle
          on={mute === 1}
          label="M"
          color={AMBER}
          width="100%"
          height={24}
          ariaLabel={label('mute')}
          disabled={disabled}
          onClick={() => setMute(mute === 1 ? 0 : 1, true)}
        />
        <Toggle
          on={soloed}
          label="S"
          color={RED}
          width="100%"
          height={24}
          ariaLabel={label('solo')}
          disabled={disabled}
          onClick={() =>
            invoke({ command: 'synth81z.setSolo', args: { part: soloed ? -1 : part } })
          }
        />
      </Box>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 }}>
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: LINE1_COLS,
            gap: '6px',
            alignItems: 'center',
          }}
        >
          {voice}
          <Labelled label="Pan">{panFader}</Labelled>
          <Labelled label="Vol">{volumeFader}</Labelled>
        </Box>
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: LINE2_COLS,
            gap: '6px',
            alignItems: 'center',
          }}
        >
          <Labelled
            label="Voices"
            after={
              <Box
                component="span"
                sx={{
                  fontSize: 10.5,
                  flexShrink: 0,
                  color: mixer.overCapacity ? WARN : TEXT_SOFT,
                  fontWeight: mixer.overCapacity ? 700 : 400,
                }}
              >
                {`/${mixer.polyphony}`}
              </Box>
            }
          >
            {voices}
          </Labelled>
          <Labelled label="Lo">{keyLo}</Labelled>
          <Labelled label="Hi">{keyHi}</Labelled>
          <Labelled label="Det">{det}</Labelled>
          <Labelled label="Sft">{sh}</Labelled>
        </Box>
      </Box>
    </Box>
  );
  const hwW = oneLine ? HW_W : HW_W_TWO;
  const lfo = (
    <MenuSelect
      value={lfoValue(p)}
      options={LFO_OPTIONS}
      onSelect={selectLfo}
      ariaLabel={label('LFO')}
      disabled={disabled}
      width="100%"
    />
  );
  const rcv = (
    <DragNumber
      value={channel}
      min={0}
      max={16}
      format={receiveChannelLabel}
      onChange={setChannel}
      ariaLabel={label('receive channel')}
      disabled={disabled}
      pxPerStep={10}
    />
  );
  const microTune = (
    <Toggle
      on={micro === 1}
      label={micro === 1 ? 'On' : 'Off'}
      color="#d0d8dd"
      width="100%"
      ariaLabel={label('micro tune')}
      disabled={disabled}
      onClick={() => setMicro(micro === 1 ? 0 : 1, true)}
    />
  );

  return (
    <Box
      role="group"
      aria-label={`Part ${part + 1}`}
      sx={{
        display: 'grid',
        gridTemplateColumns: hw ? `${baseW}px ${hwW}px` : 'minmax(0, 1fr)',
        alignItems: 'center',
        flex: '1 0 auto',
        py: oneLine ? '3px' : '5px',
        borderBottom: `1px solid ${GROUP_BORDER}`,
      }}
    >
      <Box sx={{ minWidth: 0, px: '6px' }}>{base}</Box>
      {hw && oneLine && (
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: HW_COLS,
            gap: '4px',
            alignItems: 'center',
            pl: '8px',
            pr: '4px',
            borderLeft: `1px solid ${GROUP_BORDER}`,
            alignSelf: 'stretch',
          }}
        >
          {lfo}
          {rcv}
          {microTune}
        </Box>
      )}
      {hw && !oneLine && (
        // Two-line rows: LFO on line 1, Ch and µT on line 2, labelled as the rest of the row.
        <Box
          sx={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            gap: '4px',
            pl: '8px',
            pr: '4px',
            borderLeft: `1px solid ${GROUP_BORDER}`,
            alignSelf: 'stretch',
          }}
        >
          <Labelled label="LFO">{lfo}</Labelled>
          <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
            <Labelled label="Ch">{rcv}</Labelled>
            <Labelled label="µT">{microTune}</Labelled>
          </Box>
        </Box>
      )}
    </Box>
  );
}

// ---- the header -----------------------------------------------------------------------------------

function Heading({ children, warn = false }: { children: ReactNode; warn?: boolean }) {
  return (
    <Box
      sx={{
        fontSize: 11,
        lineHeight: 1.1,
        color: warn ? WARN : TEXT,
        textAlign: 'center',
        whiteSpace: 'nowrap',
        fontWeight: warn ? 700 : 400,
      }}
    >
      {children}
    </Box>
  );
}

function HeaderRow({
  mixer,
  oneLine,
  hw,
  baseW,
  onHw,
}: {
  mixer: Synth81ZMixer;
  oneLine: boolean;
  hw: boolean;
  baseW: number;
  onHw: () => void;
}) {
  const used = mixer.parts.reduce((n, p) => n + p.maxNotes, 0);
  // The Max Notes in use against the polyphony, under the heading (orange when over).
  const voices = (
    <Heading warn={mixer.overCapacity}>
      Voices
      <Box
        component="span"
        sx={{ display: 'block', fontSize: 10, color: mixer.overCapacity ? WARN : TEXT_SOFT }}
      >
        {`${used}/${mixer.polyphony}`}
      </Box>
    </Heading>
  );
  const toggle = (
    <ButtonBase
      onClick={onHw}
      aria-pressed={hw}
      aria-label={hw ? 'Hide LFO, Rcv Ch and micro tune' : 'Show LFO, Rcv Ch and micro tune'}
      sx={{
        height: 24,
        px: 1,
        gap: 0.75,
        borderRadius: '12px',
        border: `1px solid ${hw ? VOICE_STRIP : READOUT_BORDER}`,
        color: hw ? VOICE_STRIP : TEXT_SOFT,
        fontSize: 10.5,
        fontWeight: 700,
        letterSpacing: '0.06em',
      }}
    >
      LFO · RCV CH · µTUNE
      <Box component="span" sx={{ fontSize: 13 }}>
        {hw ? '＜' : '＞'}
      </Box>
    </ButtonBase>
  );
  const labels = oneLine ? (
    <Box
      sx={{ display: 'grid', gridTemplateColumns: ONE_LINE_COLS, gap: '4px', alignItems: 'end' }}
    >
      <Heading>#</Heading>
      <Heading>M / S</Heading>
      <Heading>Voice</Heading>
      {voices}
      <Heading>Key Lo</Heading>
      <Heading>Key Hi</Heading>
      <Heading>Detune</Heading>
      <Heading>Shift</Heading>
      <Heading>Pan</Heading>
      <Heading>Volume</Heading>
    </Box>
  ) : null;
  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: hw ? `${baseW}px ${oneLine ? HW_W : HW_W_TWO}px` : 'minmax(0, 1fr)',
        alignItems: 'end',
        pb: '6px',
        borderBottom: `1px solid ${GROUP_BORDER}`,
        position: 'sticky',
        top: 0,
        zIndex: 1,
        bgcolor: '#202020',
      }}
    >
      <Box sx={{ minWidth: 0, px: '6px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
        {/* The top of the header: the hardware columns' ＞ / ＜ (alone when the rows are two lines). */}
        <Box sx={{ display: 'flex', justifyContent: 'flex-end', pt: '6px' }}>{toggle}</Box>
        {labels}
      </Box>
      {/* Two-line rows label the hardware values in the row: no headings over them. */}
      {hw && !oneLine && (
        <Box sx={{ borderLeft: `1px solid ${GROUP_BORDER}`, alignSelf: 'stretch' }} />
      )}
      {hw && oneLine && (
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: HW_COLS,
            gap: '4px',
            pl: '8px',
            pr: '4px',
            borderLeft: `1px solid ${GROUP_BORDER}`,
            alignSelf: 'stretch',
            alignItems: 'end',
          }}
        >
          <Heading>LFO</Heading>
          <Heading>Rcv Ch</Heading>
          <Heading>µTune</Heading>
        </Box>
      )}
    </Box>
  );
}

// ---- the page -------------------------------------------------------------------------------------

export function MixerPage({
  mixer,
  onOpenBrowser,
}: {
  mixer: Synth81ZMixer;
  /** A part's "Open Browser": the Voice browser picks its voice. */
  onOpenBrowser: (part: number) => void;
}) {
  const { missing } = useActiveInstance();
  const [hw, setHw] = useState(false);
  const [measure, size] = useElementSize();
  const [scroller, setScroller] = useState<HTMLElement | null>(null);
  const oneLine = size.w >= ONE_LINE_MIN_W;
  const baseW = size.w;
  const toggleHw = () => {
    const next = !hw;
    setHw(next);
    // Showing them: bring the new columns into view (the mixer keeps its width).
    if (next && scroller) {
      const left = oneLine ? HW_W : HW_W_TWO;
      window.requestAnimationFrame(() => scroller.scrollTo({ left, behavior: 'smooth' }));
    }
  };
  return (
    <Box
      sx={{
        flex: 1,
        minHeight: 0,
        display: 'flex',
        borderRadius: 1,
        border: `1px solid ${GROUP_BORDER}`,
        bgcolor: '#202020',
        overflow: 'hidden',
      }}
    >
      <Box
        ref={(el: HTMLElement | null) => {
          measure(el);
          setScroller(el);
        }}
        sx={{
          flex: 1,
          minWidth: 0,
          overflowX: hw ? 'auto' : 'hidden',
          overflowY: 'auto',
          overscrollBehavior: 'contain',
        }}
      >
        {size.w > 0 && (
          // The rows share the height left over (a tablet), as the plugin's mixer's do.
          <Box
            sx={{
              width: hw ? baseW + (oneLine ? HW_W : HW_W_TWO) : '100%',
              minHeight: '100%',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            <HeaderRow mixer={mixer} oneLine={oneLine} hw={hw} baseW={baseW} onHw={toggleHw} />
            {mixer.parts.map((_, part) => (
              <PartRow
                // biome-ignore lint/suspicious/noArrayIndexKey: the 8 parts are fixed
                key={part}
                mixer={mixer}
                part={part}
                oneLine={oneLine}
                hw={hw}
                baseW={baseW}
                disabled={missing}
                onOpenBrowser={onOpenBrowser}
              />
            ))}
          </Box>
        )}
      </Box>
    </Box>
  );
}
