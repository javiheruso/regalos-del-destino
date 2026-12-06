import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// `base` is configurable so the same build can be deployed to a GitHub Pages
// project sub-path (for example `VITE_BASE=/regalos-del-destino/`) without
// changing the engine. Defaults to `/` for local development.
const base = process.env.VITE_BASE ?? '/';

export default defineConfig({
  base,
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/destiny.svg', 'icons/destiny-maskable.svg'],
      manifest: {
        name: 'Regalos del Destino',
        short_name: 'Regalos',
        description:
          'Concurso de fiestas que sortea acciones sobre regalos con voz de presentador.',
        lang: 'es',
        start_url: base,
        scope: base,
        display: 'standalone',
        background_color: '#151826',
        theme_color: '#151826',
        icons: [
          {
            src: 'icons/destiny.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any',
          },
          {
            src: 'icons/destiny-maskable.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: [
          '**/*.{js,css,html,svg,png,webp,jpg,jpeg,ico,json,woff,woff2,mp3}',
        ],
        // Real WebP/PNG media ships with the app. Keep the 5 MB per-file cap:
        // it covers every current asset (largest is ~1.9 MB) while still
        // guarding the precache against unexpectedly oversized files.
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        navigateFallback: `${base}index.html`,
      },
      devOptions: {
        enabled: false,
      },
    }),
  ],
  test: {
    globals: false,
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
    css: false,
    include: ['tests/**/*.{test,spec}.{ts,tsx}'],
    restoreMocks: true,
  },
});
