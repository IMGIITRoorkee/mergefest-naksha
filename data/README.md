# Map data

`places.geojson` lists the places shown on the map, one per line:

    {"type":"Feature","properties":{"id":"central-library","name":"Mahatma Gandhi Central Library","category":"academic","osm":"way/289730185"},"geometry":{"type":"Point","coordinates":[77.894801,29.865321]}}

| Field | Required | What it is |
| --- | --- | --- |
| `id` | yes | Lowercase words joined by hyphens, unique, e.g. `central-library`. Other apps will link to places by id, so don't rename one once it's merged. |
| `name` | yes | The full name, as written on the building or the institute website. |
| `category` | yes | One of the keys in [`src/categories.ts`](../src/categories.ts). |
| `osm` | no | The matching OpenStreetMap feature: `node/…`, `way/…` or `relation/…`. |
| `importance` | no | Label priority from `1` (highest) to `3` (lowest). Controls which labels stay visible when zooming out. |
| `coordinates` | yes | `[longitude, latitude]`. Longitude comes **first** (about 77.89 on campus). |

`npm run check-data` tells you if anything is wrong, and `npm run fix-data` puts the file in its standard layout.

### Label importance rule

Every place has an importance tier (`1`, `2`, or `3`) that decides which label wins when space is tight and how long it stays visible when zooming out:

1. **Tier 1 (major landmarks & primary hubs):** `academic`, `landmark`, and `health` places (visible from zoom `14`).
2. **Tier 2 (residential & campus activity):** `bhawan`, `student-life`, and `sports` places (visible from zoom `14.5`).
3. **Tier 3 (local services):** `services` places such as banks and post offices (visible from zoom `15`, including the initial campus view).

Set `"importance": 1`, `2`, or `3` on an individual place to override its category default; ties within the same tier break alphabetically by name.

## Where the data may come from

- **OpenStreetMap.** Find the place on [openstreetmap.org](https://www.openstreetmap.org), click it, and the URL shows its type and id (`/way/289730185`). Right-click the building and choose "Show address" to get its latitude and longitude.
- **Your own visit.** Stand at the place and read the coordinates off your phone's GPS.

**Never copy positions, names or outlines from Google Maps, Bing, Apple Maps or any other map.** Their licences don't allow it, and it would put the whole dataset at risk. If OpenStreetMap is missing something, you can add it there yourself: that's an open-source contribution too.

## What belongs on the map

Places any student or visitor can walk up to: departments, lecture halls, bhawans (the building, not rooms in it), eateries, shops, banks, ATMs, sports grounds, gates and landmarks.

Leave out security posts, restricted labs, server rooms, hostel room numbers and private homes, including faculty and staff residences.

## License

This data is derived from OpenStreetMap and is available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). © OpenStreetMap contributors. Anyone who reuses it must credit OpenStreetMap and share changes to the data under the same licence.
