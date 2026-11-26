import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    outDir: 'docs',
    emptyOutDir: true,
    target: 'es2022',
  },
  server: {
    host: '::',
    port: 5174,
    allowedHosts: true,
  },
});
