import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { monoFontFamily, Panel, SectionLabel } from '../../design';
import { ControlScreen } from '../components/ControlScreen';
import { ParamFader } from '../components/ParamFader';
import { useActiveInstance, useParam, useParamIds } from '../hooks';
import { controlForParam } from './genericControls';

/**
 * Fallback for instances whose pluginType has no product view (ADR-09): one control per parameter
 * of the snapshot, in the plugin's order, built only from the descriptors. Every change goes
 * through the same core gesture path as the product views.
 */
export function GenericView() {
  const { info } = useActiveInstance();
  const paramIds = useParamIds();
  const subtitle = info ? info.nickname || info.trackName : '';

  return (
    <ControlScreen title={info?.pluginName || info?.pluginType || 'Plugin'}>
      <Panel
        label={subtitle ? `${subtitle} ・ パラメータ` : 'パラメータ'}
        sx={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          px: 1.5,
          pt: 1,
          pb: 1.5,
        }}
      >
        <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain' }}>
          {paramIds.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              操作できるパラメータがありません。
            </Typography>
          ) : (
            <Stack spacing={1.5}>
              {paramIds.map((id) => (
                <GenericParamControl key={id} paramId={id} />
              ))}
            </Stack>
          )}
        </Box>
      </Panel>
    </ControlScreen>
  );
}

function GenericParamControl({ paramId }: { paramId: string }) {
  const { param, commit } = useParam(paramId);
  const { missing } = useActiveInstance();
  if (!param) return null;
  const control = controlForParam(param);

  if (control.type === 'fader') return <ParamFader paramId={paramId} />;

  if (control.type === 'toggle') {
    return (
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
        <SectionLabel>{param.name}</SectionLabel>
        <Button
          variant={control.on ? 'contained' : 'outlined'}
          disabled={missing}
          onClick={() => commit(control.on ? 0 : 1)}
          sx={{ minWidth: 88, fontWeight: 700, touchAction: 'manipulation' }}
        >
          {param.displayText || (control.on ? 'ON' : 'OFF')}
        </Button>
      </Box>
    );
  }

  return (
    <Box>
      <Box
        sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', mb: 0.5 }}
      >
        <SectionLabel>{param.name}</SectionLabel>
        <Typography
          variant="caption"
          sx={{ fontFamily: monoFontFamily, color: 'text.primary', fontWeight: 600 }}
        >
          {param.displayText}
        </Typography>
      </Box>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
        {control.options.map((option, i) => (
          <Button
            // biome-ignore lint/suspicious/noArrayIndexKey: a parameter's labels are fixed and may repeat; the index is the choice.
            key={i}
            size="small"
            variant={i === control.selected ? 'contained' : 'outlined'}
            disabled={missing}
            onClick={() => commit(option.norm)}
            sx={{ flex: '1 1 0', minWidth: 64, fontWeight: 700, touchAction: 'manipulation' }}
          >
            {option.label}
          </Button>
        ))}
      </Box>
    </Box>
  );
}
