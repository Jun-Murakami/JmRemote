// Entry of the hub's PC-side management window (loaded by the Tauri app, never served on the LAN).
import '@fontsource/jost/500.css';
import '@fontsource/jost/700.css';
import '@fontsource/red-hat-mono/600.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AdminApp } from './AdminApp';
import { startAdminSync } from './adminStore';
import './admin.css';

void startAdminSync();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AdminApp />
  </StrictMode>,
);
