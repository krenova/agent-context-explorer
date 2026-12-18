import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// On GitHub Pages the site lives at https://<user>.github.io/<repo>/, so the
// deploy workflow sets BASE_PATH=/<repo>/. Locally it is "/".
export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  plugins: [react(), tailwindcss()],
})
