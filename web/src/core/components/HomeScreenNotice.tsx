import Alert from '@mui/material/Alert';
import Typography from '@mui/material/Typography';
import { isStaleHomeScreenIcon, useDisplayInfo } from '../homeScreen';

/**
 * Tells the user when the Home Screen icon was added with an older page (it then runs under the
 * status bar, where iOS blurs the top of the screen). Nothing in a browser tab.
 */
export function StaleHomeScreenNotice() {
  const info = useDisplayInfo();
  if (!isStaleHomeScreenIcon(info)) return null;
  return (
    <Alert severity="info" sx={{ width: '100%', textAlign: 'left' }}>
      This Home Screen icon was added from an older version of this page, so the top of the screen
      looks blurred. Open this page in Safari, reload it, then delete the icon and add it to the
      Home Screen again.
    </Alert>
  );
}

/** One line for checking a Home Screen install: how the page is shown and the top inset. */
export function DisplayDiagnostics() {
  const info = useDisplayInfo();
  if (!info.standalone) return null;
  return (
    <Typography variant="caption" color="text.disabled" sx={{ fontSize: '0.68rem' }}>
      Home Screen app · top inset {info.topInset}px
    </Typography>
  );
}
