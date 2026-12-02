import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const ocrModels = Object.fromEntries(['kor', 'eng'].map(language => [
  `ocr-v1/${language}.traineddata.gz`, require.resolve(`@tesseract.js-data/${language}/4.0.0_best_int/${language}.traineddata.gz`),
]))

export default defineConfig({
  // Keep assets/workers valid under GitHub Pages' /life-capital/ project path.
  base: './',
  plugins: [react(), {
    name: 'local-ocr-models',
    generateBundle() {
      for (const [name, path] of Object.entries(ocrModels)) this.emitFile({ type: 'asset', fileName: name, source: readFileSync(path) })
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const name = request.url?.slice(1) ?? ''
        if (request.method !== 'GET' || !Object.hasOwn(ocrModels, name)) return next()
        response.setHeader('Content-Type', 'application/octet-stream')
        response.end(readFileSync(ocrModels[name]))
      })
    },
  }],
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
