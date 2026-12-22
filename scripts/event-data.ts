import { isRealDateTime, type CampusEvent } from '../src/events.ts';

export function roorkeeTime(value: string, flag: string): string {
  const iso = value.replace(' ', 'T') + '+05:30';
  if (!value.includes(' ') || !isRealDateTime(iso)) {
    throw new Error(`--${flag} must be a real Roorkee date and time, like "2026-12-20 18:00".`);
  }
  return iso;
}

// Count insertions, deletions and substitutions, keeping just the previous row.
function editDistance(input: string, id: string): number {
  let row = Array.from({ length: id.length + 1 }, (_, i) => i);
  for (const char of input) {
    const next = [row[0]! + 1];
    for (let i = 0; i < id.length; i++) {
      next.push(Math.min(next[i]! + 1, row[i + 1]! + 1, row[i]! + (char === id[i] ? 0 : 1)));
    }
    row = next;
  }
  return row[id.length]!;
}

export function suggestPlaces(input: string, ids: ReadonlySet<string>): string[] {
  const ranked = [...ids].map(id => ({ id, distance: editDistance(input.toLowerCase(), id) }));
  ranked.sort((a, b) => a.distance - b.distance);
  return ranked.filter(item => item.distance === ranked[0]?.distance).slice(0, 3).map(item => item.id);
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function formatEvents(events: CampusEvent[]): string {
  if (!events.length) return '[]\n';
  const sorted = [...events].sort((a, b) =>
    Date.parse(a.start) - Date.parse(b.start) || compare(a.place, b.place) || compare(a.title, b.title)
  );
  const lines = sorted.map(({ id, title, place, start, end, url }) =>
    JSON.stringify({ id, title, place, start, end, url })
  );
  return `[\n  ${lines.join(',\n  ')}\n]\n`;
}
