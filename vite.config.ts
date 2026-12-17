import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  // GitHub Pages serves the app under /<repo>/; the deploy workflow sets BASE_PATH.
  base: process.env.BASE_PATH ?? '/',
  // Shown on the Cloud page so you can tell which version a device is running.
  define: { __APP_VERSION__: JSON.stringify((process.env.GITHUB_SHA ?? 'dev').slice(0, 7)) },
  plugins: [
    react(),
    // Installable on Android/iPhone home screens and usable offline.
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false, // registered in src/appUpdate.ts, which also checks for updates regularly
      includeAssets: ['icon.svg', 'hero.jpg'],
      // A new version takes over as soon as it is downloaded, even while other LeafLog tabs are
      // open (otherwise it waits until every tab is closed). Old saved copies are removed.
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        globPatterns: ['**/*.{js,css,html,woff2}'], // fonts too, so headings look the same offline
      },
      manifest: {
        name: 'LeafLog — hydroponic lettuce',
        short_name: 'LeafLog',
        description: 'Batches, reservoirs, harvests and orders for a small hydroponic lettuce farm.',
        theme_color: '#2f7d32',
        background_color: '#f6f7f4',
        display: 'standalone',
        start_url: '.',
        icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
      },
    }),
  ],
})
