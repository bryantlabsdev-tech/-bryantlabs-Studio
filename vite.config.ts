import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

export default defineConfig({
  /** Relative assets when packaged in Electron (file://); keep "/" for browser dev */
  base: process.env.ELECTRON === '1' ? './' : '/',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return
          if (id.includes('monaco-editor')) return 'vendor-monaco'
          if (id.includes('@monaco-editor/react')) return 'vendor-monaco-react'
          if (id.includes('@xterm')) return 'vendor-xterm'
          if (id.includes('react-router-dom')) return 'vendor-router'
          if (
            id.includes('/react/') ||
            id.includes('/react-dom/') ||
            id.includes('/scheduler/')
          ) {
            return 'vendor-react'
          }
          if (id.includes('zustand') || id.includes('dexie')) return 'vendor-state-db'
        },
      },
    },
  },
})
