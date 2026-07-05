/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath, URL } from 'node:url';

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 3000,
    strictPort: false, // fall back to 3001 if 3000 is busy, per the reference app
  },
  test: {
    // happy-dom provides window, navigator.clipboard, ImageBitmap, etc. without
    // a full browser — enough surface for the service + hook tests
    // (ARCHITECTURE.md §12.2 mock framework).
    environment: 'happy-dom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    css: false, // Tailwind v4 tokens aren't needed in headless assertions
  },
});
