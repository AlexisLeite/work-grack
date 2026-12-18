import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // En desarrollo: `npm start` en una terminal y `npm run dev` en otra.
  server: { proxy: { '/api': 'http://localhost:4173' } },
});
