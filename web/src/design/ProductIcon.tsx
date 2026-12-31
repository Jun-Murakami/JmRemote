// The icon of each product, by the plug-in's `pluginType`. Used by the phone's plugin list and by
// the hub window's Plugins panel. The images come from assets/Icons (assets/make-product-icons.swift).

import Box from '@mui/material/Box';
import mixcompare from './productIcons/mixcompare.png';
import synth80 from './productIcons/synth80.png';
import synth80fx from './productIcons/synth80fx.png';
import synth81z from './productIcons/synth81z.png';
import testtone from './productIcons/testtone.png';
import tinyvu from './productIcons/tinyvu.png';
import zerocomp from './productIcons/zerocomp.png';
import zeroeq from './productIcons/zeroeq.png';
import zerogate from './productIcons/zerogate.png';
import zerolimit from './productIcons/zerolimit.png';
import zerostrip from './productIcons/zerostrip.png';

export const productIcons: ReadonlyMap<string, string> = new Map([
  ['mixcompare', mixcompare],
  ['synth80', synth80],
  ['synth80fx', synth80fx],
  ['synth81z', synth81z],
  ['testtone', testtone],
  ['tinyvu', tinyvu],
  ['zerocomp', zerocomp],
  ['zeroeq', zeroeq],
  ['zerogate', zerogate],
  ['zerolimit', zerolimit],
  ['zerostrip', zerostrip],
]);

/**
 * The product's icon, next to its name (so it has no text of its own). A plug-in without an icon
 * gets an empty box of the same size: the names in the list stay in line.
 */
export function ProductIcon({ pluginType, size }: { pluginType: string; size: number }) {
  const src = productIcons.get(pluginType);
  const sx = { width: size, height: size, flexShrink: 0 };
  if (!src) return <Box aria-hidden sx={sx} />;
  // Not draggable: the row itself is what the mouse picks up, not the browser's image drag.
  // Decoded with the row: otherwise the list slides back in with the icons missing at first.
  return (
    <Box
      component="img"
      src={src}
      alt=""
      decoding="sync"
      draggable={false}
      sx={{ ...sx, display: 'block' }}
    />
  );
}
