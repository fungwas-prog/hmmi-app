import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    svelte(),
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
        description: 'Check-in, register, care and hymns for HMMI',
        lang: 'en',
        start_url: '/',
        display: 'standalone',
        background_color: '#ffffff',
        theme_color: '#1f3a5f',
        icons: [{ src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallback: '/index.html',
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  build: {
    target: 'es2022',
    sourcemap: true,
  },
});
