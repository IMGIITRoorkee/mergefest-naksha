import type { Map as MapLibreMap } from 'maplibre-gl';
import type { RankedPlace } from './places.ts';
import type { ScreenRect } from './popup-placement.ts';

interface Label {
  id: string;
  _sortKey: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export function placeLabels(
  labels: readonly Label[], viewport: ScreenRect, covers: readonly ScreenRect[], selected?: string,
  highlighted?: ReadonlySet<string>,
): Map<string, ScreenRect> {
  const positions = new Map<string, ScreenRect>();
  const occupied = [...covers];
  const radius = 12;
  const visible = labels.filter(({ x, y }) =>
    x >= viewport.left && x <= viewport.right && y >= viewport.top && y <= viewport.bottom);
  for (const { x, y } of visible) {
    occupied.push({ left: x - radius, right: x + radius, top: y - radius, bottom: y + radius });
  }

  const priority = (id: string) => id === selected ? 0 : highlighted?.has(id) ? 1 : 2;
  visible.sort((a, b) => priority(a.id) - priority(b.id) || a._sortKey - b._sortKey);
  for (const { id, x, y, width, height } of visible) {
    const below = y + radius, above = y - radius - height;
    const before = x - radius - width, after = x + radius;
    const midX = x - width / 2, midY = y - height / 2;
    const candidates: [number, number][] = [
      [midX, below], [midX, above], [after, midY], [before, midY],
      [x, below], [x - width, below], [x, above], [x - width, above],
    ];
    for (const offset of [radius + 8, radius + 16, radius + 24]) {
      candidates.push(
        [midX, y + offset],
        [midX, y - offset - height],
        [x + offset, midY],
        [x - offset - width, midY],
      );
    }
    for (const [left, top] of candidates) {
      const right = left + width, bottom = top + height;
      if (left < viewport.left || top < viewport.top || right > viewport.right || bottom > viewport.bottom) continue;
      if (occupied.some(b => left < b.right && right > b.left && top < b.bottom && bottom > b.top)) continue;
      positions.set(id, { left, top, right, bottom });
      occupied.push({ left: left - 3, top: top - 3, right: right + 3, bottom: bottom + 3 });
      break;
    }
  }
  return positions;
}

export function fallbackLabels(
  map: MapLibreMap, labels: { place: RankedPlace; element: HTMLElement }[], overlays: HTMLElement[],
) {
  const container = map.getCanvasContainer();
  let active: typeof labels = [];
  let highlighted: ReadonlySet<string> | undefined;
  let selected: string | undefined;
  let frame: number | undefined;

  function layout(): void {
    frame = undefined;
    const view = map.getContainer().getBoundingClientRect();
    const covers = [...overlays, ...map.getContainer().querySelectorAll('.maplibregl-ctrl, .maplibregl-popup')]
      .map(node => node.getBoundingClientRect()).filter(box => box.width && box.height);
    const measured = active.map(({ place, element }) => {
      const { x, y } = map.project(place.geometry.coordinates);
      const { width, height } = element.getBoundingClientRect();
      const { id, _sortKey } = place.properties;
      return { id, _sortKey, x: x + view.left, y: y + view.top, width, height };
    });
    const positions = placeLabels(measured, view, covers, selected, highlighted);
    active.forEach(({ element }, index) => {
      const { id, x, y } = measured[index]!;
      const box = positions.get(id);
      element.style.left = `${x - view.left}px`;
      element.style.top = `${y - view.top}px`;
      element.style.visibility = box ? '' : 'hidden';
      element.style.transform = box ? `translate(${box.left - x}px, ${box.top - y}px)` : '';
    });
  }

  function schedule(): void {
    if (active.length && frame === undefined) frame = requestAnimationFrame(layout);
  }

  const observer = new ResizeObserver(schedule);
  function clear(): void {
    observer.disconnect();
    map.off('move', schedule);
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
    for (const { element } of active) element.remove();
    active = [];
  }
  map.on('remove', clear);

  return {
    clear,
    select(id?: string) {
      selected = id;
      schedule();
    },
    show(include: (place: RankedPlace) => boolean, matches?: ReadonlySet<string>) {
      clear();
      highlighted = matches;
      active = labels.filter(({ place }) => include(place));
      if (!active.length) return;
      for (const { place, element } of active) {
        element.classList.toggle('fallback-label-faded', Boolean(matches && !matches.has(place.properties.id)));
        element.style.visibility = 'hidden';
        container.append(element);
        observer.observe(element);
      }
      for (const overlay of overlays) observer.observe(overlay);
      map.on('move', schedule);
      schedule();
    },
  };
}
