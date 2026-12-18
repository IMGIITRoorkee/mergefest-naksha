// Rules for place photos, listed in data/photos.json and kept in public/photos/.
export interface Photo {
  place: string;
  by: string;
  taken: string;
  alt: string;
  width: number;
  height: number;
}

/** True for a real date written as 2026-12-17, so 2026-02-31 is refused. */
export function isCalendarDate(value: unknown): boolean {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export const MAX_PHOTO_BYTES = 100 * 1024;

/** True if a JPEG carries EXIF, XMP, IPTC or a comment, any of which can hold a location or a name. */
export function hasMetadata(jpeg: Uint8Array): boolean {
  let at = 2; // after the start-of-image marker
  while (at + 3 < jpeg.length && jpeg[at] === 0xff) {
    const marker = jpeg[at + 1];
    if (marker === 0xda) break; // the picture itself starts here
    if (marker === 0xe1 || marker === 0xed || marker === 0xfe) return true;
    at += 2 + (jpeg[at + 2] ?? 0) * 256 + (jpeg[at + 3] ?? 0);
  }
  return false;
}

/** Returns one message per problem. `files` maps each file name in public/photos to its bytes. */
export function checkPhotos(data: unknown, placeIds: Set<string>, files: Map<string, Uint8Array>): string[] {
  if (!Array.isArray(data)) return ['The file must be a list of photos.'];

  const errors: string[] = [];
  const used = new Set<string>();
  for (const entry of data) {
    const photo = (entry ?? {}) as Partial<Photo>;
    const label = `"${photo.place}"`;
    const name = `${photo.place}.jpg`;

    if (!photo.place || !placeIds.has(photo.place)) errors.push(`${label}: no place has this id.`);
    if (used.has(name)) errors.push(`${label}: a place can have only one photo.`);
    used.add(name);
    if (!photo.by?.trim()) errors.push(`${label}: "by" (who took the photo) is missing.`);
    if (!isCalendarDate(photo.taken)) errors.push(`${label}: "taken" must be a date like 2026-12-17.`);
    if (!photo.alt?.trim()) errors.push(`${label}: "alt" (a short description) is missing.`);
    if (!(Number(photo.width) > 0 && Number(photo.height) > 0)) errors.push(`${label}: "width" and "height" are missing.`);

    const bytes = files.get(name);
    if (!bytes) {
      errors.push(`${label}: public/photos/${name} is missing.`);
      continue;
    }
    if (bytes.length > MAX_PHOTO_BYTES) errors.push(`${label}: the photo is over 100 KB.`);
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8) errors.push(`${label}: the photo is not a JPEG.`);
    else if (hasMetadata(bytes)) errors.push(`${label}: the photo still has hidden data, such as a location.`);
  }

  for (const name of files.keys()) {
    if (!used.has(name)) errors.push(`public/photos/${name}: no place uses this file.`);
  }
  return errors;
}
