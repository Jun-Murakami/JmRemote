import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import { isOn, useActiveInstance, useParam } from '../../core';
import switchHost from './assets/switch_a.png';
import switchPlaylist from './assets/switch_b.png';

/**
 * The HOST (DAW) / PLAYLIST switch of MixCompare's plugin window (SourceSelector.tsx): the same
 * two images, one tap toggles. SOURCE_SELECT is a two-choice parameter (0 = Host, 1 = Playlist).
 */
export function SourceSwitch() {
  const { missing } = useActiveInstance();
  const source = useParam('SOURCE_SELECT');
  const isPlaylist = isOn(source.param?.value ?? 0);
  const image = isPlaylist ? switchPlaylist : switchHost;

  return (
    <Box sx={{ display: 'flex', justifyContent: 'center' }}>
      <ButtonBase
        focusRipple
        disabled={missing || source.param === undefined}
        aria-label={
          isPlaylist
            ? 'Source: PLAYLIST. Tap for HOST (DAW)'
            : 'Source: HOST (DAW). Tap for PLAYLIST'
        }
        onClick={() => source.commit(isPlaylist ? 0 : 1)}
        sx={{
          display: 'block',
          width: '100%',
          maxWidth: 365,
          lineHeight: 0,
          borderRadius: 1,
          overflow: 'hidden',
          color: 'primary.main',
          touchAction: 'manipulation',
          '& img': { display: 'block', width: '100%', height: 'auto' },
          '&.Mui-disabled img': { opacity: 0.5 },
          // Ripple clipped to the switch's shape, as in the plugin.
          '& .MuiTouchRipple-root': {
            WebkitMaskImage: `url(${image})`,
            maskImage: `url(${image})`,
            WebkitMaskRepeat: 'no-repeat',
            maskRepeat: 'no-repeat',
            WebkitMaskSize: '100% 100%',
            maskSize: '100% 100%',
          },
        }}
      >
        <img src={image} alt={isPlaylist ? 'PLAYLIST' : 'HOST (DAW)'} draggable={false} />
      </ButtonBase>
    </Box>
  );
}
