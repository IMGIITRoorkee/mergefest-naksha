import { existsSync } from 'node:fs';
import { defineConfig } from 'vite';

const publishedMap = 'https://imgiitroorkee.github.io/mergefest-naksha/map/';
const mapBase = process.env.VITE_MAP_BASE || (existsSync('public/map/fonts/OFL.txt') ? '' : publishedMap);

export default defineConfig({
  define: { 'import.meta.env.VITE_MAP_BASE': JSON.stringify(mapBase) },
  build: {
    // MapLibre alone is about 1 MB (300 KB gzipped); that's expected.
    chunkSizeWarningLimit: 1200,
  },
});
