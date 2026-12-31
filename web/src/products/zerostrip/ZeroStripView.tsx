import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import { useEffect, useMemo, useState } from 'react';
import {
  ControlScreen,
  InstancePart,
  isOn,
  useActiveInstance,
  useInvokeCommand,
  useParamSelect,
} from '../../core';
import { ZeroCompPanel } from '../zerocomp/ZeroCompView';
import { ZeroEqPanel } from '../zeroeq/ZeroEqView';
import { ZeroGatePanel } from '../zerogate/ZeroGateView';
import { ZeroLimitPanel } from '../zerolimit/ZeroLimitView';
import { OUTPUT_H, OutputSection } from './OutputSection';
import { StripTabs, TAB_H } from './StripTabs';
import {
  type EffectId,
  slotLevelPrefix,
  spectrumIndexOf,
  unitEffect,
  unitParamPrefix,
} from './strip';
import { useStrip } from './useStrip';

// ZeroStrip on the phone, as the plugin window: a card on top with the chain's tabs, the output
// gain and the VU meters, and under it the shown effect with the same view the phone has for the
// plugin of its own. Portrait: the output section goes under the tabs.

/** From this width on, the tabs and the output section share a row. */
const WIDE = 600;
const PAD = 8;
const GAP = 8;
const SECTION_GAP = 16;

function useWidth(): [(el: HTMLElement | null) => void, number] {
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
  return [setEl, width];
}

/** Room for the knob, the dials and the reference beside the tabs. */
const outputWidth = (width: number) => Math.min(310, Math.round(width * 0.4));

function EffectView({ effect, slot, above }: { effect: EffectId; slot: number; above: number }) {
  const invoke = useInvokeCommand();
  switch (effect) {
    case 'gate':
      return <ZeroGatePanel extraChrome={above} />;
    case 'comp':
      return <ZeroCompPanel extraChrome={above} />;
    case 'eq':
      return (
        <ZeroEqPanel
          takeTurns
          onResetAll={() => invoke({ command: 'zerostrip.resetEq', args: { slot } })}
        />
      );
    case 'limit':
      return <ZeroLimitPanel extraChrome={above} />;
  }
}

/** What is in the shown slot. Mounted anew for another unit (`key`): nothing carries over. */
function ShownUnit(props: { unit: number; slot: number; spectrumIndex: number; above: number }) {
  const { unit, slot, spectrumIndex, above } = props;
  const paramPrefix = unitParamPrefix(unit);
  const bypassed = useParamSelect(`${paramPrefix}BYPASS`, (p) => isOn(p?.value ?? 0));
  const part = useMemo(
    () => ({ paramPrefix, levelPrefix: slotLevelPrefix(slot), spectrumIndex }),
    [paramPrefix, slot, spectrumIndex],
  );
  return (
    <Box
      sx={{
        flex: 1,
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
        // As the plugin: a bypassed effect is faded, but can still be read and set.
        opacity: bypassed ? 0.45 : 1,
        transition: 'opacity 120ms ease',
      }}
    >
      <InstancePart value={part}>
        <EffectView effect={unitEffect(unit).id} slot={slot} above={above} />
      </InstancePart>
    </Box>
  );
}

function EmptySlot({ slot }: { slot: number }) {
  return (
    <Paper
      elevation={2}
      sx={{
        flex: 1,
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 0.5,
      }}
    >
      <Typography sx={{ color: 'text.secondary' }}>Slot {slot + 1} is empty</Typography>
      <Typography sx={{ color: 'text.secondary', fontSize: '0.8rem' }}>
        Choose an effect from the ▼ on its tab
      </Typography>
    </Paper>
  );
}

export function ZeroStripView() {
  const { missing } = useActiveInstance();
  const { units, selected, select, insert, move } = useStrip();
  const [measure, width] = useWidth();
  const wide = width >= WIDE;
  const stripH = wide ? OUTPUT_H : TAB_H + GAP + OUTPUT_H;
  const outputW = wide ? outputWidth(width) : width;
  const unit = units[selected];
  return (
    <ControlScreen title="ZeroStrip">
      <Box
        sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: `${GAP}px` }}
      >
        <Paper elevation={2} sx={{ p: `${PAD}px`, flexShrink: 0 }}>
          <Box
            ref={measure}
            sx={{
              height: stripH,
              display: 'flex',
              flexDirection: wide ? 'row' : 'column',
              alignItems: wide ? 'center' : 'flex-start',
              justifyContent: 'space-between',
            }}
          >
            {width > 0 && (
              <>
                <StripTabs
                  units={units}
                  selected={selected}
                  disabled={missing}
                  width={wide ? width - outputW - SECTION_GAP : width}
                  onSelect={select}
                  onInsert={insert}
                  onMove={move}
                />
                <OutputSection width={outputW} />
              </>
            )}
          </Box>
        </Paper>
        {unit === null ? (
          <EmptySlot slot={selected} />
        ) : (
          <ShownUnit
            key={unit}
            unit={unit}
            slot={selected}
            spectrumIndex={spectrumIndexOf(units, selected)}
            above={stripH + PAD * 2 + GAP}
          />
        )}
      </Box>
    </ControlScreen>
  );
}
