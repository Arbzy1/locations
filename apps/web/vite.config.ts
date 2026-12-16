import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/** Stamps sw.js with this build's main file, so browsers see a new worker on every version. */
function stampServiceWorker(): Plugin {
  return {
    name: 'stamp-service-worker',
    apply: 'build',
    writeBundle(options, bundle) {
      const entry = Object.values(bundle).find((f) => f.type === 'chunk' && f.isEntry)
      const path = join(options.dir!, 'sw.js')
      const source = readFileSync(path, 'utf8')
      if (!entry || !source.includes('__BUILD__')) throw new Error('Could not stamp sw.js with the build name')
      writeFileSync(path, source.replace('__BUILD__', entry.fileName.split('/').pop()!))
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), stampServiceWorker()],
  optimizeDeps: {
    exclude: ['maplibre-gl'],
    include: [
      'react',
      'react-dom',
      'react-router-dom',
      '@tanstack/react-query',
      'motion/react',
      'lucide-react',
      'better-auth/react',
      'sonner',
    ],
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          // React gets its own chunk. Rolldown pulls a named group's dependencies into
          // that group, so without this react-dom landed in whichever chunk claimed it.
          if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react'
          if (id.includes('node_modules/maplibre-gl')) return 'maplibre'
          if (id.includes('node_modules/motion')) return 'motion'
          // No forced recharts chunk: it would also capture clsx (used by cn() in the
          // shell), so every page preloaded the chart library. Recharts is only imported
          // by lazy Insights views, so normal splitting keeps it off the entry.
          // Enforced in CI by `npm run check:bundle` (`scripts/bundle-budget.mjs`).
        },
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    warmup: {
      clientFiles: [
        './src/main.tsx',
        './src/App.tsx',
        './src/AuthedApp.tsx',
        './src/components/explorer/HotspotsView.tsx',
        './src/components/explorer/Map.tsx',
      ],
    },
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
      },
    },
  },
})
