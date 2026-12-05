import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'apple-touch-icon.png', 'bureau-manifest.webmanifest'],
      manifest: {
        id: '/client',
        name: 'Portail Client — Gestion de Stock',
        short_name: 'PortailClient',
        description:
          'Portail Client : catalogue produits, commandes en ligne, factures et suivi de compte.',
        theme_color: '#1e2736',
        background_color: '#16202e',
        display: 'standalone',
        start_url: '/client',
        scope: '/',
        icons: [
          {
            src: '/pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/pwa-maskable-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
        navigateFallbackDenylist: [
          /^\/api\//,
          /^\/auth\//,
          /^\/produits/,
          /^\/clients/,
          /^\/commandes/,
          /^\/factures/,
          /^\/ventes/,
          /^\/versements/,
          /^\/bureau/,
          /^\/admin/,
          /^\/health/,
        ],
        runtimeCaching: [
          {
            urlPattern: ({ request, url }) =>
              request.mode === 'navigate' &&
              (url.pathname.startsWith('/bureau') || url.pathname.startsWith('/admin')),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'bureau-pages',
              networkTimeoutSeconds: 3,
            },
          },
        ],
      },
      devOptions: {
        enabled: true,
        type: 'module',
      },
    }),
  ],
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        // Bibliothèques stables séparées du code applicatif : meilleur cache navigateur.
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'vendor-react';
          if (id.includes('lucide-react')) return 'vendor-icons';
          if (id.includes('leaflet')) return 'vendor-leaflet';
          if (id.includes('read-excel-file') || id.includes('write-excel-file')) return 'vendor-excel';
          return undefined;
        },
      },
    },
  },
});
