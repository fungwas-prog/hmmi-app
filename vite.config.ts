import { readdirSync, rmSync } from 'node:fs';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// The Android app reads aloud with the phone's own voices, so it leaves out the
// downloadable voices (public/voice/, about 160 MB) that the web app offers.
// ONNX Runtime's own copy of its .wasm is unused (the voice worker loads /voice/ort/).
const noVoicesInApp = (): Plugin => ({
  name: 'hmmi-no-voices-in-app',
  apply: 'build',
  closeBundle() {
    for (const f of readdirSync('dist/assets')) if (/^ort-wasm.*\.wasm$/.test(f)) rmSync(`dist/assets/${f}`);
    if (process.env.CAPACITOR_BUILD === 'true') rmSync('dist/voice', { recursive: true, force: true });
  },
});

export default defineConfig({
  plugins: [
    svelte(),
    noVoicesInApp(),
    VitePWA({
      // The app asks before switching to a new version ("New version, tap to refresh"),
      // instead of silently serving the old copy (Version 55, finding 8).
      registerType: 'prompt',
      injectRegister: null,
      // The Android app ships its files inside the install, so it needs no service worker.
      disable: process.env.CAPACITOR_BUILD === 'true',
      manifest: {
        name: 'HMMI Activity Book',
        short_name: 'HMMI',
        description: "Attendance, members, finance, hymns and Bible for Heavenly Messengers Ministries Int'l.",
        lang: 'en',
        start_url: '/',
        display: 'standalone',
        background_color: '#F5F7FB',
        theme_color: '#1A56A8',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icons/maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // The 512 px icons are only for installing; keep them out of the offline download.
        globPatterns: [
          '**/*.{js,css,html,svg,woff2}',
          'icons/{favicon-32,icon-192,apple-touch-icon}.png',
          'logo-256.png',
        ],
        // Downloadable voices are fetched only when someone asks for one (Bible → Reading voice).
        globIgnores: ['voice/**'],
        runtimeCaching: [
          {
            // Once downloaded (into this cache, by src/lib/voice/piper.ts), voices work offline.
            urlPattern: ({ url }) => url.pathname.startsWith('/voice/'),
            handler: 'CacheFirst',
            options: { cacheName: 'hmmi-voice-v1' },
          },
        ],
        navigateFallback: '/index.html',
        // (Files fetched on their own, never the app's page: voices and the how-to videos.)
        navigateFallbackDenylist: [/^\/voice\//, /^\/help\//],
        cleanupOutdatedCaches: true,
        // Push notifications (public/push-sw.js).
        importScripts: ['push-sw.js'],
      },
    }),
  ],
  build: {
    target: 'es2022',
    sourcemap: true,
  },
});
