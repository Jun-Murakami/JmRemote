// The minimise, maximise and close buttons at the top right of the hub's window on Windows, where
// the window has no title bar of its own (hub/apps/hub-tauri/src/main.rs). Windows cannot draw its
// buttons over a web page, so these copy them: the system's own icon font, the sizes and colours
// of Windows 11. Closing only hides the window, as the title bar's button did.

import Box from '@mui/material/Box';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useEffect, useState } from 'react';

export const WINDOW_BUTTON_WIDTH = 46;
export const WINDOW_BUTTON_HEIGHT = 32;

/** Both fonts come with Windows (11 and 10) and have the same signs. */
const ICON_FONT = '"Segoe Fluent Icons", "Segoe MDL2 Assets"';
const ICONS = { minimize: '\uE921', maximize: '\uE922', restore: '\uE923', close: '\uE8BB' };

function useMaximized(): boolean {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    // Also changed without these buttons: a double click on the header, a snap, the keyboard.
    // Each of them resizes the page.
    let live = true;
    const read = () => {
      void getCurrentWindow()
        .isMaximized()
        .then((value) => live && setMaximized(value))
        .catch(() => {});
    };
    read();
    window.addEventListener('resize', read);
    return () => {
      live = false;
      window.removeEventListener('resize', read);
    };
  }, []);
  return maximized;
}

/** Whether the window is the active one: Windows dims the buttons of the others. */
function useActive(): boolean {
  const [active, setActive] = useState(() => document.hasFocus());
  useEffect(() => {
    const on = () => setActive(true);
    const off = () => setActive(false);
    window.addEventListener('focus', on);
    window.addEventListener('blur', off);
    return () => {
      window.removeEventListener('focus', on);
      window.removeEventListener('blur', off);
    };
  }, []);
  return active;
}

export function WindowButtons() {
  const maximized = useMaximized();
  const active = useActive();
  // Not the CSS :hover: that stays on a button whose click took the window away, and would still
  // light it when the window comes back.
  const [hover, setHover] = useState<string | null>(null);
  const buttons = [
    { id: 'minimize', label: 'Minimize', icon: ICONS.minimize, run: () => getCurrentWindow().minimize() },
    {
      id: 'maximize',
      label: maximized ? 'Restore' : 'Maximize',
      icon: maximized ? ICONS.restore : ICONS.maximize,
      run: () => getCurrentWindow().toggleMaximize(),
    },
    { id: 'close', label: 'Close', icon: ICONS.close, run: () => getCurrentWindow().close() },
  ];
  return (
    <Box
      sx={(theme) => ({
        position: 'fixed',
        top: 0,
        right: 0,
        // Above the dialogs and their backdrop, like the buttons of a title bar.
        zIndex: theme.zIndex.modal + 1,
        display: 'flex',
        appRegion: 'no-drag',
      })}
    >
      {buttons.map(({ id, label, icon, run }) => (
        <Box
          key={id}
          component="button"
          type="button"
          aria-label={label}
          // Not a stop for the Tab key, as in any title bar (Alt+Space and Alt+F4 do the same).
          tabIndex={-1}
          // Keeps the focus where it is, in an open dialog for one.
          onMouseDown={(e) => e.preventDefault()}
          onMouseMove={() => setHover(id)}
          onMouseLeave={() => setHover(null)}
          onClick={() => {
            setHover(null);
            void run();
          }}
          sx={{
            width: WINDOW_BUTTON_WIDTH,
            height: WINDOW_BUTTON_HEIGHT,
            p: 0,
            border: 0,
            bgcolor:
              hover !== id ? 'transparent' : id === 'close' ? '#c42b1c' : 'rgba(255, 255, 255, 0.08)',
            color: active || hover === id ? '#fff' : 'rgba(255, 255, 255, 0.36)',
            fontFamily: ICON_FONT,
            fontSize: 10,
            lineHeight: 1,
            userSelect: 'none',
            '&:active': {
              color: 'rgba(255, 255, 255, 0.7)',
              bgcolor: id === 'close' ? 'rgba(196, 43, 28, 0.9)' : 'rgba(255, 255, 255, 0.05)',
            },
          }}
        >
          {icon}
        </Box>
      ))}
    </Box>
  );
}
