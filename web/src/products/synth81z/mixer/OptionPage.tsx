// OPTION page (PERFORMANCE): the plugin's HARDWARE PARAMETERS (Synth81Z webui
// PerformanceHardwarePanel.tsx): µ TUNE (table, key), ASSIGN, MIDI routing and EFFECT with the
// chosen effect's parameters (Delay: time, pitch, feedback, level; Pan: direction, select, range).
// The table editors (user tunings, chord table, program change table) stay in the plugin.
//
// Edits go back as synth81z.editCommon with the Performance's generation (effect parameters as
// effectData bytes), thinned out while dragging and shown as sent until the plugin has them.
import Box from '@mui/material/Box';
import type { ReactNode } from 'react';
import { useActiveInstance, useInvokeCommand } from '../../../core';
import type { Synth81ZMixer } from '../../../protocol/types';
import { VOICE_STRIP } from '../editor/labels';
import {
  DragNumber,
  GROUP_BORDER,
  MenuSelect,
  Segmented,
  TEXT,
  TEXT_SOFT,
  Toggle,
  useOptimistic,
  useThrottledSend,
} from './controls';
import {
  ASSIGN_MODE_LABELS,
  type CommonField,
  DELAY_PITCH_CENTER,
  delayTimeLabel,
  EFFECT_BYTE,
  EFFECT_SELECT_LABELS,
  MICRO_TUNE_TABLE_LABELS,
  MIDI_ROUTING_LABELS,
  microTuneTableUsesKey,
  NOTE_NAMES,
  PAN_DIRECTION_LABELS,
  PAN_SELECT_LABELS,
  signedLabel,
} from './model';

const options = (labels: readonly string[]) => labels.map((label, value) => ({ value, label }));

/** One common value: shown as sent until the plugin has it, sent thinned out. */
function useCommonValue(
  mixer: Synth81ZMixer,
  field: CommonField,
  host: number,
  index?: number,
): [number, (value: number, final: boolean) => void] {
  const invoke = useInvokeCommand();
  const [shown, setShown] = useOptimistic(host);
  const send = useThrottledSend((value) =>
    invoke({
      command: 'synth81z.editCommon',
      args:
        index === undefined
          ? { generation: mixer.generation, field, value }
          : { generation: mixer.generation, field, index, value },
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

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Box
      component="section"
      aria-label={title}
      sx={{
        border: `1px solid ${GROUP_BORDER}`,
        borderRadius: '6px',
        p: 1.25,
        pt: 1,
        display: 'flex',
        flexDirection: 'column',
        gap: 1,
      }}
    >
      <Box
        sx={{
          fontSize: 10.5,
          fontWeight: 700,
          letterSpacing: '0.12em',
          color: VOICE_STRIP,
        }}
      >
        {title}
      </Box>
      {children}
    </Box>
  );
}

function Field({ label, children, note }: { label: string; children: ReactNode; note?: string }) {
  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: '64px minmax(0, 1fr)',
        alignItems: 'center',
        gap: 1,
      }}
    >
      <Box sx={{ fontSize: 12, color: TEXT_SOFT }}>{label}</Box>
      <Box sx={{ minWidth: 0 }}>
        {children}
        {note && <Box sx={{ fontSize: 11, color: TEXT_SOFT, mt: 0.5 }}>{note}</Box>}
      </Box>
    </Box>
  );
}

export function OptionPage({ mixer }: { mixer: Synth81ZMixer }) {
  const { missing } = useActiveInstance();
  const c = mixer.common;
  const byte = (i: number) => c.effectData[i] ?? 0;
  const [table, setTable] = useCommonValue(mixer, 'microTuneTable', c.microTuneTable);
  const [key, setKey] = useCommonValue(mixer, 'microTuneKey', c.microTuneKey);
  const [assign, setAssign] = useCommonValue(mixer, 'assignMode', c.assignMode);
  const [routing, setRouting] = useCommonValue(mixer, 'multiTimbral', mixer.multiTimbral ? 1 : 0);
  const [effect, setEffect] = useCommonValue(mixer, 'effectSelect', c.effectSelect);
  const [delayTime, setDelayTime] = useCommonValue(
    mixer,
    'effectData',
    byte(EFFECT_BYTE.delayTime),
    EFFECT_BYTE.delayTime,
  );
  const [delayPitch, setDelayPitch] = useCommonValue(
    mixer,
    'effectData',
    byte(EFFECT_BYTE.delayPitch),
    EFFECT_BYTE.delayPitch,
  );
  const [delayFb, setDelayFb] = useCommonValue(
    mixer,
    'effectData',
    byte(EFFECT_BYTE.delayFeedback),
    EFFECT_BYTE.delayFeedback,
  );
  const [delayLevel, setDelayLevel] = useCommonValue(
    mixer,
    'effectData',
    byte(EFFECT_BYTE.delayLevel),
    EFFECT_BYTE.delayLevel,
  );
  const [panSelect, setPanSelect] = useCommonValue(
    mixer,
    'effectData',
    byte(EFFECT_BYTE.panSelect),
    EFFECT_BYTE.panSelect,
  );
  const [panDir, setPanDir] = useCommonValue(
    mixer,
    'effectData',
    byte(EFFECT_BYTE.panDirection),
    EFFECT_BYTE.panDirection,
  );
  const [panRange, setPanRange] = useCommonValue(
    mixer,
    'effectData',
    byte(EFFECT_BYTE.panRange),
    EFFECT_BYTE.panRange,
  );
  const invoke = useInvokeCommand();
  const disabled = missing;

  return (
    <Box
      sx={{
        flex: 1,
        minHeight: 0,
        overflowY: 'auto',
        overscrollBehavior: 'contain',
        borderRadius: 1,
        border: `1px solid ${GROUP_BORDER}`,
        bgcolor: '#202020',
        color: TEXT,
        p: 1.25,
      }}
    >
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
          gap: 1.25,
          alignItems: 'start',
        }}
      >
        <Group title="µ TUNE">
          <Field label="Table">
            <MenuSelect
              value={table}
              options={options(MICRO_TUNE_TABLE_LABELS)}
              onSelect={(v) => setTable(v, true)}
              ariaLabel="Micro tune table"
              width={'100%'}
              disabled={disabled}
            />
          </Field>
          <Field
            label="Key"
            note={microTuneTableUsesKey(table) ? undefined : 'Used by tables 2–5 only.'}
          >
            <MenuSelect
              value={key}
              options={options(NOTE_NAMES)}
              onSelect={(v) => setKey(v, true)}
              ariaLabel="Micro tune key"
              width={96}
              disabled={disabled || !microTuneTableUsesKey(table)}
            />
          </Field>
          <Box sx={{ fontSize: 11, color: TEXT_SOFT }}>
            The user tables (Oct / Full) are edited in the plugin.
          </Box>
        </Group>

        <Group title="ASSIGN / MIDI">
          <Field label="Assign">
            <Segmented
              value={assign}
              labels={ASSIGN_MODE_LABELS}
              onSelect={(v) => setAssign(v, true)}
              ariaLabel="Assign mode"
              disabled={disabled}
            />
          </Field>
          <Field label="MIDI">
            <Segmented
              value={routing}
              labels={MIDI_ROUTING_LABELS}
              onSelect={(v) => setRouting(v, true)}
              ariaLabel="MIDI routing"
              disabled={disabled}
            />
          </Field>
        </Group>

        <Group title="EFFECT">
          <Field label="Effect">
            <Box sx={{ display: 'flex', gap: 0.75 }}>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Segmented
                  value={effect}
                  labels={EFFECT_SELECT_LABELS}
                  onSelect={(v) => setEffect(v, true)}
                  ariaLabel="Effect select"
                  disabled={disabled}
                />
              </Box>
              <Toggle
                on={false}
                label="↻"
                color={VOICE_STRIP}
                width={36}
                ariaLabel="Retrigger the effect"
                disabled={disabled || effect === 0}
                onClick={() =>
                  invoke({
                    command: 'synth81z.editCommon',
                    args: { generation: mixer.generation, field: 'effectSelect', value: effect },
                  })
                }
              />
            </Box>
          </Field>
          {effect === 1 && (
            <>
              <Field label="Time">
                <DragNumber
                  value={delayTime}
                  min={0}
                  max={127}
                  format={delayTimeLabel}
                  onChange={setDelayTime}
                  ariaLabel="Delay time"
                  disabled={disabled}
                />
              </Field>
              <Field label="Pitch">
                <DragNumber
                  value={delayPitch}
                  min={0}
                  max={48}
                  format={(v) => signedLabel(v - DELAY_PITCH_CENTER)}
                  onChange={setDelayPitch}
                  resetValue={DELAY_PITCH_CENTER}
                  ariaLabel="Delay pitch"
                  disabled={disabled}
                  pxPerStep={8}
                />
              </Field>
              <Field label="Feedback">
                <DragNumber
                  value={delayFb}
                  min={0}
                  max={7}
                  format={String}
                  onChange={setDelayFb}
                  ariaLabel="Delay feedback"
                  disabled={disabled}
                  pxPerStep={14}
                />
              </Field>
              <Field label="Level">
                <DragNumber
                  value={delayLevel}
                  min={0}
                  max={99}
                  format={String}
                  onChange={setDelayLevel}
                  ariaLabel="Delay level"
                  disabled={disabled}
                />
              </Field>
            </>
          )}
          {effect === 2 && (
            <>
              <Field label="Direction">
                <Segmented
                  value={panDir}
                  labels={PAN_DIRECTION_LABELS}
                  onSelect={(v) => setPanDir(v, true)}
                  ariaLabel="Pan direction"
                  disabled={disabled}
                />
              </Field>
              <Field label="Select">
                <MenuSelect
                  value={panSelect}
                  options={options(PAN_SELECT_LABELS)}
                  onSelect={(v) => setPanSelect(v, true)}
                  ariaLabel="Pan select"
                  width={'100%'}
                  disabled={disabled}
                />
              </Field>
              <Field label="Range">
                <DragNumber
                  value={panRange}
                  min={0}
                  max={99}
                  format={String}
                  onChange={setPanRange}
                  ariaLabel="Pan range"
                  disabled={disabled}
                />
              </Field>
            </>
          )}
          {effect === 3 && (
            <Box sx={{ fontSize: 11, color: TEXT_SOFT }}>
              The chord table is edited in the plugin.
            </Box>
          )}
        </Group>

        <Group title="PC TABLE">
          <Box sx={{ fontSize: 11, color: TEXT_SOFT }}>
            The program change table is edited in the plugin.
          </Box>
        </Group>
      </Box>
    </Box>
  );
}
