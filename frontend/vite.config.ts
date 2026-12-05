import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// /api/* is proxied to the FastAPI backend so the browser stays same-origin (no CORS needed)
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: { assetsInlineLimit: 0 }, // CSP is default-src 'self': no data: URIs for fonts
  server: {
    port: 5173,
    proxy: { '/api': { target: 'http://127.0.0.1:8000', rewrite: (p) => p.replace(/^\/api/, '') } },
  },
})
