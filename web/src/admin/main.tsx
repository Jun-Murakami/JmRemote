// Entry of the hub's PC-side management window (loaded by the Tauri app, never served on the LAN).
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../design/zero.css';
import { AdminApp } from './AdminApp';
import { startAdminSync } from './adminStore';

void startAdminSync();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AdminApp />
  </StrictMode>,
);
