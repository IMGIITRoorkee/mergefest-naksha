import type { Feature } from 'geojson';
import type { Map as MapLibreMap, Marker, Popup } from 'maplibre-gl';
import type { LngLat } from './campus.ts';
import { osmUrl } from './osm.ts';

export interface Entrance {
  osm: string;
  point: LngLat;
  label: string;
}

/** Only describe details that the mapper supplied for this door. */
function entranceLabel({ entrance, access, wheelchair }: Record<string, unknown>): string {
  const parts = [entrance === 'main' ? 'Main entrance'
    : entrance === 'exit' ? 'Exit only'
    : entrance === 'emergency' ? 'Emergency exit'
    : entrance === 'service' ? 'Service entrance'
    : 'Mapped entrance'];
  if (access === 'no') parts.push('No access');
  else if (access === 'private') parts.push('Private access');
  else if (access === 'customers') parts.push('Customers only');
  else if (typeof access === 'string' && access && access !== 'yes') parts.push(`Access: ${access}`);
  if (wheelchair === 'yes') parts.push('Wheelchair accessible');
  if (wheelchair === 'limited') parts.push('Limited wheelchair access');
  if (wheelchair === 'no') parts.push('No wheelchair access');
  return parts.join(' · ');
}

/** The tile buffer can repeat a node. Keep one marker per OSM node in a stable order. */
export function entrancesFor(buildings: readonly string[], features: Pick<Feature, 'geometry' | 'properties'>[]): Entrance[] {
  const doors = new Map<string, Entrance>();
  for (const { geometry, properties } of features) {
    if (geometry.type !== 'Point' || !properties?.entrance || !buildings.includes(properties.building)) continue;
    const { osm, entrance } = properties;
    if (entrance === 'no' || typeof osm !== 'string' || !/^node\/\d+$/.test(osm)) continue;
    doors.set(osm, { osm, point: geometry.coordinates as LngLat, label: entranceLabel(properties) });
  }
  return [...doors.values()].sort((a, b) => a.osm.localeCompare(b.osm));
}

function badge(number?: number): HTMLElement {
  const element = document.createElement('span');
  element.className = 'entrance-badge';
  element.setAttribute('aria-hidden', 'true');
  if (number) element.textContent = String(number);
  else element.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none"
    stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
    <path d="M11 3h9v18h-9M3 12h12m-5-5 5 5-5 5"/></svg>`;
  return element;
}

/** Keep the popup from covering a door on the near side of the building. */
export function entranceOffsets(points: { x: number; y: number }[], width: number, height: number) {
  let above = 12, below = 12, left = 12, right = 12;
  const gap = 20; // Marker radius plus a little space.
  for (const { x, y } of points) {
    if (Math.abs(x) > width + gap || Math.abs(y) > height + gap) continue;
    above = Math.max(above, gap - y);
    below = Math.max(below, gap + y);
    left = Math.max(left, gap - x);
    right = Math.max(right, gap + x);
  }
  return {
    center: [0, 0], bottom: [0, -above], top: [0, below], left: [right, 0], right: [-left, 0],
    'top-left': [12, below], 'top-right': [-12, below],
    'bottom-left': [12, -above], 'bottom-right': [-12, -above],
  } satisfies Parameters<Popup['setOffset']>[0];
}

/** The map and popup use the same badge. Number the doors when there is more than one. */
export function entranceMarkers(
  map: MapLibreMap, popup: Popup, content: HTMLElement, onResize: () => void, MapMarker: typeof Marker,
) {
  const list = document.createElement('div');
  list.className = 'place-entrances';
  list.setAttribute('aria-live', 'polite');
  content.querySelector('.place-category')!.after(list);
  let markers: Marker[] = [];
  const reposition = () => {
    const center = map.project(popup.getLngLat());
    const relative = markers.map((marker) => map.project(marker.getLngLat()).sub(center));
    const box = popup.getElement();
    popup.setOffset(entranceOffsets(relative, box.offsetWidth, box.offsetHeight));
    onResize();
  };

  return (doors: Entrance[]) => {
    map.off('zoomend', reposition);
    map.off('rotateend', reposition);
    for (const marker of markers) marker.remove();
    list.replaceChildren();
    markers = doors.map(({ osm, point, label }, index) => {
      const number = doors.length > 1 ? index + 1 : undefined;
      const link = document.createElement('a');
      link.href = osmUrl(osm)!;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.setAttribute('aria-label', `${number ? number + '. ' : ''}${label} on OpenStreetMap`);
      link.append(badge(number), label);
      list.append(link);
      return new MapMarker({ element: badge(number) }).setLngLat(point).addTo(map);
    });
    if (markers.length) {
      reposition();
      map.on('zoomend', reposition);
      map.on('rotateend', reposition);
    } else if (popup.isOpen()) popup.setOffset(12);
  };
}
