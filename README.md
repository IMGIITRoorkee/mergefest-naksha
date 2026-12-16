# Naksha

Naksha (नक्शा, "map") is an open, interactive map of IIT Roorkee, built on [OpenStreetMap](https://www.openstreetmap.org) and kept up to date by students.

Click a dot to see what a place is. Right now the map has 15 places: the Main Building, the library, LHC, a few bhawans, the hospital and so on. The rest of the campus is waiting for you.

## Where it's going

Freshers in their first week, parents on convocation day and anyone hunting for a department should be able to open one link and find their way. IMG's own apps will link to it too, so an event's venue opens straight on its spot on the map.

On the way there: search that knows what "MB" and "LHC" mean, Hindi names, walking directions, stair-free routes, dark mode and offline use. Each of these is an issue you can pick up.

## Run it locally

You need Node.js 22.18 or newer (24 recommended).

```sh
npm install
npm run dev
```

Then open the link it prints, usually http://localhost:5173.

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the map with live reload |
| `npm test` | Runs the tests |
| `npm run typecheck` | Checks the TypeScript |
| `npm run check-data` | Checks `data/places.geojson` |
| `npm run fix-data` | Rewrites `data/places.geojson` in its standard layout |
| `npm run build` | Builds the site into `dist/` |

## How it fits together

- `data/places.geojson` holds every place: an id, a name, a category, a point and, where there is one, the matching OpenStreetMap feature.
- `src/categories.ts` lists the categories and their colours.
- `src/places.ts` checks the data. CI runs it on every pull request.
- `src/main.ts` draws the map with [MapLibre GL JS](https://maplibre.org). The background map (roads, building outlines) is OpenStreetMap, served as vector tiles by [OpenFreeMap](https://openfreemap.org).

There's no backend and no database. The site is static files on GitHub Pages.

## Contributing

This repo is part of MergeFest by IMG, IIT Roorkee. Start with [CONTRIBUTING.md](CONTRIBUTING.md).

## Use the place data in your app

Other apps can fetch the places and categories from two fixed addresses:

- https://imgiitroorkee.github.io/mergefest-naksha/places.geojson: every place, as GeoJSON
- https://imgiitroorkee.github.io/mergefest-naksha/categories.json: each category's `key`, `label` and `color`

Both are made from `data/places.geojson` and `src/categories.ts` on every build, so they're always up to date with the map. The build fails if the place data is broken, so a broken file is never published.

```js
const base = 'https://imgiitroorkee.github.io/mergefest-naksha';
const [places, categories] = await Promise.all([
  fetch(`${base}/places.geojson`).then((r) => r.json()),
  fetch(`${base}/categories.json`).then((r) => r.json()),
]);
for (const place of places.features) {
  console.log(place.properties.name, place.properties.category);
}
```

The place data comes from OpenStreetMap and is under the [Open Database License](https://opendatacommons.org/licenses/odbl/). If you use it, show "© OpenStreetMap contributors" where you show the data, and if you share a changed copy of the data, share it under the ODbL too.

## License

The code is under the [MIT License](LICENSE).

The place data in `data/` comes from OpenStreetMap and is under the [Open Database License](https://opendatacommons.org/licenses/odbl/) (ODbL), © OpenStreetMap contributors. See [data/README.md](data/README.md).
