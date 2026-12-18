import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Browser preview of the hub management window with sample data (no Tauri, no hub):
//   bun run dev:admin-preview  →  http://localhost:5180/admin.html
// The Tauri API is replaced by src/admin/preview/mockTauri.ts.
const mock = fileURLToPath(new URL('./src/admin/preview/mockTauri.ts', import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@tauri-apps/api/core': mock,
      '@tauri-apps/api/event': mock,
    },
  },
  server: { port: 5180, strictPort: true, open: false },
});
