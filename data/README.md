# Map data

`places.geojson` lists the places shown on the map, one per line:

```json
{"type":"Feature","properties":{"id":"central-library","name":"Mahatma Gandhi Central Library","category":"academic","osm":"way/289730185"},"geometry":{"type":"Point","coordinates":[77.894801,29.865321]}}
```

| Field | Required | What it is |
| --- | --- | --- |
| `id` | yes | Lowercase words joined by hyphens, unique, e.g. `central-library`. Other apps will link to places by id, so don't rename one once it's merged. |
| `name` | yes | The full name, as written on the building or the institute website. |
| `category` | yes | One of the keys in [`src/categories.ts`](../src/categories.ts). |
| `aliases` | no | Campus nicknames such as `["MGCL"]`. Different places cannot share an alias, even if the spelling uses different case, spaces or dots. |
| `osm` | no | The matching OpenStreetMap feature: `node/…`, `way/…` or `relation/…`. |
| `opening_hours` | no | OpenStreetMap opening hours string, e.g. `Mo-Fr 09:00-17:00` or `24/7`. |
| `importance` | no | Optional label priority from `1` (most prominent, shown from zoom 14) to `3` (shown from zoom 15). When omitted, the category default is used. |
| `coordinates` | yes | `[longitude, latitude]`. Longitude comes **first** (about 77.89 on campus). |

When adding a new line, the order doesn't matter — `npm run check-data` tells you if anything is wrong, and `npm run fix-data` sorts places by `id` and puts the file in its standard layout.

## Where the data may come from

- **OpenStreetMap.** Find the place on [openstreetmap.org](https://www.openstreetmap.org), click it, and the URL shows its type and id (`/way/289730185`). Right-click the building and choose "Show address" to get its latitude and longitude.
- **Your own visit.** Stand at the place and read the coordinates off your phone's GPS.

**Never copy positions, names or outlines from Google Maps, Bing, Apple Maps or any other map.** Their licences don't allow it, and it would put the whole dataset at risk. If OpenStreetMap is missing something, you can add it there yourself: that's an open-source contribution too.

## What belongs on the map

Places any student or visitor can walk up to: departments, lecture halls, bhawans (the building, not rooms in it), eateries, shops, banks, ATMs, sports grounds, gates and landmarks.

Leave out security posts, restricted labs, server rooms, hostel room numbers and private homes, including faculty and staff residences.

## Photos

A place can have one photo, shown in its popup. Add it with:

```sh
npm run add-photo -- central-library ~/Downloads/library.jpg --by "Your name" --alt "Front entrance of the library"
```

This saves a copy of at most 100 KB in `public/photos/` with the location and other hidden data removed, and records it in `data/photos.json`. Commit only that copy, never the original. iPhone HEIC files need to be exported as JPEG first.

- Only use photos that you or another contributor took, shared under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Nothing from Google, Instagram or the institute's website.
- No recognisable faces or number plates.

## License

This data is derived from OpenStreetMap and is available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). © OpenStreetMap contributors. Anyone who reuses it must credit OpenStreetMap and share changes to the data under the same licence.
