import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Build of the hub's management window (admin.html) for the Tauri app (hub/apps/hub-tauri).
// It goes to dist-admin/, separate from dist/ (the phone UI the hub serves on the LAN), so the
// management screen is never reachable from the network.
export default defineConfig({
  plugins: [react()],
  // public/ holds the phone page's Home Screen icons and manifest; the window needs none.
  publicDir: false,
  build: {
    outDir: 'dist-admin',
    emptyOutDir: true,
    rollupOptions: { input: 'admin.html' },
  },
});
