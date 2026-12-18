import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  // GitHub Pages serves the app under /<repo>/; the deploy workflow sets BASE_PATH.
  base: process.env.BASE_PATH ?? '/',
  // Shown on the Cloud page so you can tell which version a device is running.
  define: { __APP_VERSION__: JSON.stringify((process.env.GITHUB_SHA ?? 'dev').slice(0, 7)) },
  build: {
    rollupOptions: {
      output: {
        // Libraries in their own files: they rarely change, so an app update downloads only our code.
        manualChunks(id: string) {
          if (!id.includes('node_modules')) return undefined
          if (id.includes('@supabase')) return 'supabase'
          if (id.includes('dexie')) return 'dexie'
          if (/[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/.test(id)) return 'react'
          return undefined
        },
      },
    },
  },
  plugins: [
    react(),
    // Installable on Android/iPhone home screens and usable offline.
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false, // registered in src/appUpdate.ts, which also checks for updates regularly
      includeAssets: ['favicon.png', 'apple-touch-icon.png', 'hero.jpg'],
      // A new version takes over as soon as it is downloaded, even while other LeafLog tabs are
      // open (otherwise it waits until every tab is closed). Old saved copies are removed.
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        globPatterns: ['**/*.{js,css,html,woff2}'], // fonts too, so headings look the same offline
        // Only Latin letters are used: skip saving the Cyrillic, Vietnamese, maths and symbol fonts
        // (the browser still fetches one if a name ever needs it).
        globIgnores: ['**/*-{cyrillic,cyrillic-ext,greek,greek-ext,vietnamese,math,symbols}-*.woff2'],
      },
      manifest: {
        name: 'Leafy Grow',
        short_name: 'Leafy Grow',
        description: 'Batches, reservoirs, harvests and orders for a small hydroponic lettuce farm.',
        theme_color: '#2f7d32',
        background_color: '#f6f7f4',
        display: 'standalone',
        start_url: '.',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
})
