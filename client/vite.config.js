import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: process.env.VITE_API_URL?.replace(/\/api\/v1\/?$/, '') || 'http://localhost:5000',
        changeOrigin: true,
      },
    },
  },
  build: {
    // Keep the initial bundle small: vendor libraries are split out of the
    // app code and cached separately, and every page is lazy-loaded from
    // App.jsx (React.lazy), so the first load only fetches the entry chunk
    // + the vendor chunks + the one page actually visited.
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks: {
          // React + router — needed on every route.
          'vendor-react': ['react', 'react-dom', 'react-router-dom'],
          // Charts (recharts) — only used by dashboard/analytics pages.
          'vendor-charts': ['recharts'],
          // Data fetching / forms / icons — shared app-level deps.
          'vendor-query': ['@tanstack/react-query'],
          'vendor-forms': ['react-hook-form', '@hookform/resolvers', 'zod'],
          'vendor-ui': ['lucide-react', 'clsx', 'tailwind-merge'],
        },
      },
    },
  },
})
