import { defineConfig } from 'vite';
import solidPlugin from '@solidjs/vite-plugin';

export default defineConfig({
  plugins: [solidPlugin()],
  base: './',
  resolve: {
    alias: {
      'solid-js/web': '@solidjs/web',
    },
  },
  worker: {
    format: 'es',
  },
  server: {
    port: 5176,
  },
  build: {
    target: 'esnext',
  },
});
