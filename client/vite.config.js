import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      // All /api requests go to the Express server, so the browser
      // never deals with CORS and the client never hardcodes the API origin.
      '/api': 'http://localhost:3001',
    },
  },
})
