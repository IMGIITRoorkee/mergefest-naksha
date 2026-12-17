// Adds a photo to a place: a small copy without hidden data, plus who took it and when.
// Run with: npm run add-photo -- <place-id> <file> --by "Name" --alt "Description" [--taken YYYY-MM-DD]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import { MAX_PHOTO_BYTES, type Photo } from '../src/photos.ts';

const root = new URL('../', import.meta.url);

function fail(message: string): never {
  console.error(`Error: ${message}`);
  process.exit(1);
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { by: { type: 'string' }, alt: { type: 'string' }, taken: { type: 'string' } },
});
const [id, input] = positionals;
const by = values.by?.trim();
const alt = values.alt?.trim();
if (!id || !input || !by || !alt) {
  fail('Usage: npm run add-photo -- <place-id> <file> --by "Name" --alt "Description" [--taken YYYY-MM-DD]');
}

const places = JSON.parse(readFileSync(new URL('data/places.geojson', root), 'utf8'));
if (!places.features.some((f: { properties: { id: string } }) => f.properties.id === id)) {
  fail(`No place has the id "${id}". Look it up in data/places.geojson.`);
}

// The camera writes the date into the photo; read it before the hidden data is removed.
const { exif } = await sharp(input).metadata();
const found = exif?.toString('latin1').match(/(\d{4}):(\d{2}):(\d{2}) \d{2}:\d{2}:\d{2}/);
const taken = values.taken ?? (found ? `${found[1]}-${found[2]}-${found[3]}` : undefined);
if (!taken || !/^\d{4}-\d{2}-\d{2}$/.test(taken)) fail('Add the date with --taken YYYY-MM-DD.');

// sharp leaves out all metadata unless asked to keep it. rotate() turns the photo upright first.
async function shrink(size: number, quality: number) {
  return sharp(input)
    .rotate()
    .resize({ width: size, height: size, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality })
    .toBuffer({ resolveWithObject: true });
}

let size = 640;
let quality = 80;
let result = await shrink(size, quality);
while (result.data.length > MAX_PHOTO_BYTES) {
  if (quality > 50) quality -= 10;
  else size = Math.round(size * 0.85);
  result = await shrink(size, quality);
}

mkdirSync(new URL('public/photos/', root), { recursive: true });
writeFileSync(new URL(`public/photos/${id}.jpg`, root), result.data);

const list = new URL('data/photos.json', root);
const photos: Photo[] = JSON.parse(readFileSync(list, 'utf8'));
const { width, height } = result.info;
const next = [...photos.filter((p) => p.place !== id), { place: id, by, taken, alt, width, height }];
next.sort((a, b) => a.place.localeCompare(b.place));
writeFileSync(list, `[\n${next.map((p) => `  ${JSON.stringify(p)}`).join(',\n')}\n]\n`);

console.log(`Added public/photos/${id}.jpg: ${width}×${height}, ${Math.ceil(result.data.length / 1024)} KB, by ${by}, taken ${taken}.`);
