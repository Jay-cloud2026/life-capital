import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  // Keep assets/workers valid under GitHub Pages' /life-capital/ project path.
  base: './',
  plugins: [react()],
  test: { include: ['src/**/*.test.ts', 'scripts/**/*.test.js'] },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          charts: ['recharts'],
        },
      },
    },
  },
})
