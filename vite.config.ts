import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { categoriesJson, checkedPlaces, eventFiles } from './src/public-data.ts';

const PLACES_FILE = new URL('./data/places.geojson', import.meta.url);
const EVENTS_FILE = new URL('./data/events.json', import.meta.url);

// Links in the event files are read outside the site, so they need its full address.
const publishedSite = 'https://imgiitroorkee.github.io/mergefest-naksha/';

const CONTENT_TYPES: Record<string, string> = {
  geojson: 'application/geo+json',
  json: 'application/json',
  ics: 'text/calendar; charset=utf-8',
};

// The files other apps can fetch, by name. Made fresh each time, so edits to the data show up.
function publicFiles(): Record<string, string> {
  const places = readFileSync(PLACES_FILE, 'utf8');
  return {
    'places.geojson': checkedPlaces(places),
    'categories.json': JSON.stringify(categoriesJson(), null, 2) + '\n',
    ...eventFiles(readFileSync(EVENTS_FILE, 'utf8'), places, publishedSite, new Date()),
  };
}

// Publishes the files above at fixed addresses next to index.html.
function publicData(): Plugin {
  return {
    name: 'public-data',

    // npm run dev: answer /places.geojson, /events.ics and the others directly.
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
        res.setHeader('Content-Type', CONTENT_TYPES[name.slice(name.lastIndexOf('.') + 1)]!);
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.end(body);
      });
    },

    // npm run build (and PR previews): write the files into dist/. A throw here fails the build.
    generateBundle() {
      for (const [fileName, source] of Object.entries(publicFiles())) {
        this.emitFile({ type: 'asset', fileName, source });
      }
    },
  };
}

const publishedMap = `${publishedSite}map/`;
const mapBase = process.env.VITE_MAP_BASE || (existsSync('public/map/fonts/OFL.txt') ? '' : publishedMap);

export default defineConfig({
  plugins: [publicData()],
  define: { 'import.meta.env.VITE_MAP_BASE': JSON.stringify(mapBase) },
  build: {
    // The map, and the page that explains how to get to it.
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        gettingHere: fileURLToPath(new URL('./getting-here.html', import.meta.url)),
      },
    },
    // MapLibre alone is about 1 MB (300 KB gzipped); that's expected.
    chunkSizeWarningLimit: 1200,
  },
});
