import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Build of the hub's management window (admin.html) for the Tauri app (hub/apps/hub-tauri).
// It goes to dist-admin/, separate from dist/ (the phone UI the hub serves on the LAN), so the
// management screen is never reachable from the network.
// The hub's version for the window's About dialog: [workspace.package] version in hub/Cargo.toml.
function hubVersion(): string {
  const toml = readFileSync(fileURLToPath(new URL('../hub/Cargo.toml', import.meta.url)), 'utf-8');
  return /\[workspace\.package\][^[]*?\bversion\s*=\s*"([^"]+)"/.exec(toml)?.[1] ?? '0.0.0';
}

export default defineConfig({
  plugins: [react()],
  define: { __HUB_VERSION__: JSON.stringify(hubVersion()) },
  // public/ holds the phone page's Home Screen icons and manifest; the window needs none.
  publicDir: false,
  build: {
    // The window runs on the system's WebKit: Safari 13 on macOS 10.15, the oldest one supported
    // (docs/01-architecture.md). Newer syntax would leave the window blank there.
    target: ['chrome107', 'safari13'],
    outDir: 'dist-admin',
    emptyOutDir: true,
    rolldownOptions: { input: 'admin.html' },
  },
});
