import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Browser preview of the hub management window with sample data (no Tauri, no hub):
//   bun run dev:admin-preview  →  http://localhost:5180/admin.html
// The Tauri API is replaced by src/admin/preview/mockTauri.ts.
const mock = fileURLToPath(new URL('./src/admin/preview/mockTauri.ts', import.meta.url));

// The hub's version for the window's About dialog: [workspace.package] version in hub/Cargo.toml.
function hubVersion(): string {
  const toml = readFileSync(fileURLToPath(new URL('../hub/Cargo.toml', import.meta.url)), 'utf-8');
  return /\[workspace\.package\][^[]*?\bversion\s*=\s*"([^"]+)"/.exec(toml)?.[1] ?? '0.0.0';
}

export default defineConfig({
  plugins: [react()],
  define: { __HUB_VERSION__: JSON.stringify(hubVersion()) },
  resolve: {
    alias: {
      '@tauri-apps/api/core': mock,
      '@tauri-apps/api/event': mock,
    },
  },
  server: { port: 5180, strictPort: true, open: false },
});
