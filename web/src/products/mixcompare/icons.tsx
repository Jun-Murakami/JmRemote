// The six Material icons MixCompare's transport uses (@mui/icons-material in the plugin's webui),
// inlined so the phone app needs no icon package. Paths from Material Icons (Apache License 2.0).

import SvgIcon, { type SvgIconProps } from '@mui/material/SvgIcon';

export const PlayArrowIcon = (p: SvgIconProps) => (
  <SvgIcon {...p}>
    <path d="M8 5v14l11-7z" />
  </SvgIcon>
);

export const PauseIcon = (p: SvgIconProps) => (
  <SvgIcon {...p}>
    <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
  </SvgIcon>
);

export const SkipPreviousIcon = (p: SvgIconProps) => (
  <SvgIcon {...p}>
    <path d="M6 6h2v12H6zm3.5 6 8.5 6V6z" />
  </SvgIcon>
);

export const SkipNextIcon = (p: SvgIconProps) => (
  <SvgIcon {...p}>
    <path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z" />
  </SvgIcon>
);

export const RepeatIcon = (p: SvgIconProps) => (
  <SvgIcon {...p}>
    <path d="M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z" />
  </SvgIcon>
);

export const SyncIcon = (p: SvgIconProps) => (
  <SvgIcon {...p}>
    <path d="M12 4V1L8 5l4 4V6c3.31 0 6 2.69 6 6 0 1.01-.25 1.97-.7 2.8l1.46 1.46C19.54 15.03 20 13.57 20 12c0-4.42-3.58-8-8-8zm0 14c-3.31 0-6-2.69-6-6 0-1.01.25-1.97.7-2.8L5.24 7.74C4.46 8.97 4 10.43 4 12c0 4.42 3.58 8 8 8v3l4-4-4-4v3z" />
  </SvgIcon>
);
