import { existsSync, readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import { categoriesJson, checkedPlaces } from './src/public-data.ts';

const PLACES_FILE = new URL('./data/places.geojson', import.meta.url);

// The files other apps can fetch, by name. Made fresh each time, so edits to the data show up.
function publicFiles(): Record<string, string> {
  return {
    'places.geojson': checkedPlaces(readFileSync(PLACES_FILE, 'utf8')),
    'categories.json': JSON.stringify(categoriesJson(), null, 2) + '\n',
  };
}

// Publishes places.geojson and categories.json at fixed addresses next to index.html.
function publicData(): Plugin {
  return {
    name: 'public-data',

    // npm run dev: answer /places.geojson and /categories.json directly.
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = new URL(req.url ?? '/', 'http://localhost').pathname.slice(1);
        let files: Record<string, string>;
        try {
          files = publicFiles();
        } catch (error) {
          return next(error);
        }
        const body = files[name];
        if (body === undefined) return next();
        res.setHeader('Content-Type', name.endsWith('.json') ? 'application/json' : 'application/geo+json');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.end(body);
      });
    },

    // npm run build (and PR previews): write both files into dist/. A throw here fails the build.
    generateBundle() {
      for (const [fileName, source] of Object.entries(publicFiles())) {
        this.emitFile({ type: 'asset', fileName, source });
      }
    },
  };
}

const publishedMap = 'https://imgiitroorkee.github.io/mergefest-naksha/map/';
const mapBase = process.env.VITE_MAP_BASE || (existsSync('public/map/fonts/OFL.txt') ? '' : publishedMap);

export default defineConfig({
  plugins: [publicData()],
  define: { 'import.meta.env.VITE_MAP_BASE': JSON.stringify(mapBase) },
  build: {
    // MapLibre alone is about 1 MB (300 KB gzipped); that's expected.
    chunkSizeWarningLimit: 1200,
    // The map, and the page that makes printable QR cards.
    rollupOptions: { input: ['index.html', 'cards.html'] },
  },
});
