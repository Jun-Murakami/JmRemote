import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  build: {
    // The oldest supported browsers (docs/01-architecture.md: iOS 16, macOS 13); Vite's own default is newer.
    target: ['chrome107', 'safari16'],
    outDir: 'dist',
    emptyOutDir: true,
  },
});
