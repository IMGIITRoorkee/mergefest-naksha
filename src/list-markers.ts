import { Marker, type Map as MapLibreMap } from 'maplibre-gl';
import type { ListedBuilding } from './places.ts';
import { put } from './text.ts';

const shown = new WeakMap<MapLibreMap, Map<string, Marker>>();

/**
 * A dot with a name for each building in the list on the map. They are buttons on top of the map
 * rather than a layer, so they stay when the map's style changes. Ones already there aren't made again.
 */
export function showListBuildings(
  map: MapLibreMap,
  buildings: readonly ListedBuilding[],
  open: (building: ListedBuilding) => void,
): void {
  let markers = shown.get(map);
  if (!markers) shown.set(map, markers = new Map());
  const ids = new Set(buildings.map(({ properties }) => properties.id));
  for (const [id, marker] of markers) {
    if (ids.has(id)) continue;
    marker.remove();
    markers.delete(id);
  }
  for (const building of buildings) {
    const { id, name } = building.properties;
    if (markers.has(id)) continue;
    const element = document.createElement('button');
    element.type = 'button';
    element.className = 'list-building';
    const label = document.createElement('span');
    put(label, name);
    element.append(label);
    element.addEventListener('click', (event) => {
      // The map would also take it as a tap on the ground.
      event.stopPropagation();
      open(building);
    });
    const marker = new Marker({ element }).setLngLat(building.geometry.coordinates).addTo(map);
    // MapLibre calls every marker "Map marker".
    put(element, name, 'aria-label');
    markers.set(id, marker);
  }
}
