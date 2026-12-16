import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  // GitHub Pages serves the app under /<repo>/; the deploy workflow sets BASE_PATH.
  base: process.env.BASE_PATH ?? '/',
  plugins: [
    react(),
    // Installable on Android/iPhone home screens and usable offline.
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'hero.jpg'],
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
