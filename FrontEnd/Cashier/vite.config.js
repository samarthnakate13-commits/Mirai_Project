import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig({
  base: './',
  plugins: [
    react(),
    tailwindcss()
  ],
  server: {
    port: 5173,
    proxy: {
      '/agents': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
      '/billing': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
      '/finance': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
      '/users': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
      '/products': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
      '/auth': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
      '/customers': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
      '/expenses': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    }
  }
})

