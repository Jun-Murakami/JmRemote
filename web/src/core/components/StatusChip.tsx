import Chip from '@mui/material/Chip';

/** Connection state badge: amber in Demo Mode, green when talking to a hub. */
export function StatusChip({ label, demo }: { label: string; demo: boolean }) {
  return (
    <Chip
      size="small"
      label={label}
      sx={{
        bgcolor: demo ? 'secondary.main' : 'success.dark',
        color: demo ? 'secondary.contrastText' : 'common.white',
        fontWeight: 700,
        height: 22,
      }}
    />
  );
}
