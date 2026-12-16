// Turns an OpenStreetMap reference like "way/289730185" into a link to that feature.
// Returns undefined when the reference is missing or not in the right form.
export function osmUrl(osm: string | undefined): string | undefined {
  if (osm === undefined) return undefined;
  if (!/^(node|way|relation)\/\d+$/.test(osm)) return undefined;
  return `https://www.openstreetmap.org/${osm}`;
}