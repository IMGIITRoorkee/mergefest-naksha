/** The "how many places, updated when" line in the About panel. */
export function aboutStats(placeCount: number, updatedIso: string): string {
  const date = new Date(updatedIso).toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  return `${placeCount} places on the map · Last updated ${date}`;
}