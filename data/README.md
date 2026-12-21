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
| `keywords` | no | Search terms for a particular place, such as `["study space"]` for a library. Places can share keywords. Each must have at least three characters after ignoring dots and spaces. Put terms that describe a whole category in `src/categories.ts` instead. |
| `osm` | no | The matching OpenStreetMap feature: `node/…`, `way/…` or `relation/…`. |
| `opening_hours` | no | OpenStreetMap opening hours string, e.g. `Mo-Fr 09:00-17:00`, `24/7` or `Mo-Sa 10:00-16:00; Sa[2,4] off; PH off`. `off` closes a day, `Sa[2,4]` is the 2nd and 4th Saturday (`[-1]` is the last), and `PH` means the dates in `data/holidays.json`. Without a `PH` rule, the app says the hours may differ on those dates. |
| `importance` | no | Optional label priority from `1` (most prominent, shown from zoom 14) to `3` (shown from zoom 15). When omitted, the category default is used. |
| `coordinates` | yes | `[longitude, latitude]`. Longitude comes **first** (about 77.89 on campus). |

When adding a new line, the order doesn't matter — `npm run check-data` tells you if anything is wrong, and `npm run fix-data` sorts places by `id` and puts the file in its standard layout.

## Events

Use `data/events.json` for scheduled campus activities with a venue people can find on the map,
such as a workshop or an open mic. Leave out private gatherings, online-only events and permanent
place information. Check the time and venue with the organiser.

For example, to add a fictional open mic, copy the venue's `properties.id` from `places.geojson`
and enter both dates in Roorkee time (24-hour clock):

```sh
npm run add-event -- --place central-library --title "Open mic" --start "2026-12-20 18:00" --end "2026-12-20 20:00"
```

This writes the Indian Standard Time offset even if your computer uses a different time zone:

```json
[
  {"title":"Open mic","place":"central-library","start":"2026-12-20T18:00+05:30","end":"2026-12-20T20:00+05:30"}
]
```

- `id` is unique. `npm run add-event` generates it automatically. Keep it when correcting an event, and use a fresh ID for each new event.
- `title` is the event name. `place` must be an active place id.
- `start` and `end` are real dates and times with an explicit offset. For an event running past midnight,
  use the next day's date for the end. The end must be later than the start.
- `url` is optional. Pass `--url https://example.org/open-mic` to link to an event page.

The same title at the same place and start time counts as a duplicate, even if the end or link differs.
For another session, use its own start time. Keep one event per line, sorted by start time, then place id,
then title. Use `[]` when there are no events. Run `npm run check-data` to check edits and
`npm run fix-data` to repair layout and order. Review the diff before committing.

## Holidays

`data/holidays.json` lists the institute's holidays as `{ "date": "YYYY-MM-DD", "name": "…" }`, from the Institute Holiday Calendar on iitr.ac.in. Add next year's when it is published. Dates include the year, so an old list can't make a place look closed: places just show their usual hours.

## Getting here

`data/getting-here.json` holds the facts on the "Getting to IIT Roorkee" page (`getting-here.html`). Each route has a `title`, a `gate` (the id of a place in `places.geojson`, which "Show on map" opens), and facts for how long it takes (`time`), roughly what it costs (`cost`), which gate to use (`gateAdvice`) and at least one tip.

```json
{
  "id": "roorkee-railway-station",
  "title": "Roorkee railway station",
  "gate": "main-gate",
  "time": { "text": "…", "source": { "url": "https://example.org/page", "checked": "2026-12-20" } },
  "cost": { "text": "…", "source": { "asked": "2026-12-20", "who": "an auto driver at the station" } },
  "gateAdvice": { "text": "…", "source": { "asked": "2026-12-20" } },
  "tips": [{ "text": "…", "source": { "asked": "2026-12-20", "who": "a third-year student" } }]
}
```

Every fact needs a `source`: either a web page (`url` and the day you `checked` it) or a person you asked (`asked` is the day, `who` is optional). The page prints "Checked by asking on 20 Dec 2026" for the second kind. The "Last checked" date on the page is the newest source date, so update a source's day when you check a fact again. Don't copy facts from a chatbot, and re-check numbers before changing them. `npm run check-data` checks the file.

## Retiring a place id

Keep the `id` when you change a place's name or coordinates. If you need to correct an id or remove a place, record the old id in [`retired-place-ids.json`](retired-place-ids.json) in the same pull request. Use a replacement id for a correction and a `reason` for a removal.

```json
{
  "libary-annex": "library-annex",
  "old-bus-stop": { "reason": "The stop was permanently closed." }
}
```

Keep retired ids in the file permanently. A replacement can point to another retired id if it was renamed later. The chain must end at a current place or a recorded removal. The map's `resolvePlaceId` follows the chain and returns `undefined` for a removal or an unknown id.

`npm run check-data` validates both files offline. In pull requests, CI also compares the merged data with the base branch snapshot to catch ids and retirement entries that disappear. To run that comparison locally, use `npm run check-data -- --base <git-ref>` with the base snapshot available in your checkout.
## Campus outline

[`campus-boundary.json`](campus-boundary.json) stores IIT Roorkee's campus outline as GeoJSON. It follows the ordered nodes of [OpenStreetMap way 52435788](https://www.openstreetmap.org/way/52435788), fetched with the OSM API's `way/{id}/full.json` endpoint. The map uses this polygon for place validation and to fade the area outside the campus. Places up to 15 m outside the line are accepted for gates; farther outside points are reported with their approximate distance in metres.

To refresh the outline from OpenStreetMap, run `npm run update-campus-boundary` from the repository root. Review the GeoJSON diff and check the map before committing. The updater needs an internet connection. The source data is © OpenStreetMap contributors and available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/).

## Where the data may come from

- **OpenStreetMap.** Find the place on [openstreetmap.org](https://www.openstreetmap.org), click it, and the URL shows its type and id (`/way/289730185`). Right-click the building and choose "Show address" to get its latitude and longitude.
- **Your own visit.** Stand at the place and read the coordinates off your phone's GPS.

**Never copy positions, names or outlines from Google Maps, Bing, Apple Maps or any other map.** Their licences don't allow it, and it would put the whole dataset at risk. If OpenStreetMap is missing something, you can add it there yourself: that's an open-source contribution too.

## What belongs on the map

Places any student or visitor can walk up to: departments, lecture halls, bhawans (the building, not rooms in it), eateries, shops, banks, ATMs, sports grounds, gates and landmarks.

Leave out security posts, restricted labs, server rooms, hostel room numbers and private homes, including faculty and staff residences.

## License

This data is derived from OpenStreetMap and is available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). © OpenStreetMap contributors. Anyone who reuses it must credit OpenStreetMap and share changes to the data under the same licence.
