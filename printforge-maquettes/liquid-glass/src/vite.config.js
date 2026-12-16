import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// base './' : la page se sert depuis n'importe quel dossier (artifact claude.ai, fichier local).
export default defineConfig({
  base: './',
  plugins: [tailwindcss(), react()],
  build: { chunkSizeWarningLimit: 3000 },
})
