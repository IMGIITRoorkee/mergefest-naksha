import type {
  LngLatBounds as MapLibreLngLatBounds,
  Map as MapLibreMap,
  Marker as MapLibreMarker,
} from 'maplibre-gl';
import type { Closure } from './closures.ts';
import type { LngLat } from './campus.ts';
import type { Language } from './i18n.ts';
import type { Place } from './places.ts';
import { createWalkPanel, type WalkPanelController, type WalkPanelOptions } from './walk-panel.ts';

interface MapRuntime {
  map: MapLibreMap;
  Marker: typeof MapLibreMarker;
  LngLatBounds: typeof MapLibreLngLatBounds;
}

export interface WalkDirectionsOptions {
  places: readonly Place[];
  closures: readonly Closure[];
  getLanguage: () => Language;
  getPlaceName: (place: Place) => string;
  getNow: () => number;
  isDark: () => boolean;
  mapRuntime?: MapRuntime;
}

export type WalkDirectionsController = WalkPanelController;

let controller: WalkDirectionsController | undefined;

const pageObserver = new MutationObserver(() => controller?.refresh());
pageObserver.observe(document.documentElement, {
  attributes: true,
  attributeFilter: ['lang', 'data-theme'],
});

const ROUTE_MAX_ZOOM = 18;

export async function openWalkDirections(
  options: WalkDirectionsOptions,
  destination: Place | undefined,
  trigger: HTMLElement,
): Promise<void> {
  controller ??= createWalkDirections(options);
  await controller.open(destination, trigger);
}

export function closeWalkDirections(): void {
  controller?.close(false);
}

export function refreshWalkDirections(): void {
  controller?.refresh();
}

function createWalkDirections(options: WalkDirectionsOptions): WalkDirectionsController {
  const { mapRuntime, ...baseOptions } = options;
  const panelOptions: WalkPanelOptions = { ...baseOptions };

  if (mapRuntime) {
    const { map, Marker, LngLatBounds } = mapRuntime;
    const maxBounds = map.getMaxBounds();
    const minimumMapZoom = map.getMinZoom();
    let relaxedMaxBounds = false;
    let relaxedMinimumZoom = false;
    const markerElements: Partial<Record<'start' | 'destination', HTMLElement>> = {};
    map.on('style.load', () => controller?.styleLoaded());
    const categories = document.querySelector<HTMLElement>('.legend-card');
    if (categories) new ResizeObserver(() => controller?.refreshRoute()).observe(categories);
    panelOptions.map = map;
    panelOptions.onClose = () => {
      if (relaxedMinimumZoom) {
        map.setMinZoom(minimumMapZoom);
        relaxedMinimumZoom = false;
      }
      if (relaxedMaxBounds) {
        map.setMaxBounds(maxBounds);
        relaxedMaxBounds = false;
      }
    };
    panelOptions.createPlaceMarker = (place, kind) => {
      const marker = kind === 'start'
        ? new Marker({ element: document.createElement('div'), anchor: 'center' })
        : new Marker({ color: '#c91132', anchor: 'bottom', offset: [0, 0] });
      const element = marker.getElement();
      markerElements[kind] = element;
      element.classList.add(kind === 'start' ? 'walking-start-marker' : 'walking-destination-marker');
      element.style.pointerEvents = 'none';
      if (kind === 'destination') element.style.color = '#c91132';
      const moveTo = (next: Place) => {
        marker.setLngLat(next.geometry.coordinates);
        element.dataset.walkPlaceId = next.properties.id;
        element.dataset.walkLongitude = String(next.geometry.coordinates[0]);
        element.dataset.walkLatitude = String(next.geometry.coordinates[1]);
      };
      moveTo(place);
      marker.addTo(map);
      return {
        moveTo,
        remove: () => {
          marker.remove();
          delete markerElements[kind];
        },
      };
    };
    panelOptions.fitRoute = (points, panel) => {
      if (!points.length) return;
      const bounds = new LngLatBounds(points[0]!, points[0]!);
      for (const point of points.slice(1)) bounds.extend(point);
      const startSize = markerElements.start?.getBoundingClientRect();
      const destinationSize = markerElements.destination?.getBoundingClientRect();
      const markerMargin = 16;
      const startRadius = Math.ceil(Math.max(startSize?.width ?? 18, startSize?.height ?? 18) / 2);
      const destinationWidth = destinationSize?.width ?? 27;
      const destinationHeight = destinationSize?.height ?? 41;
      const markerHalfWidth = Math.ceil(Math.max(destinationWidth, startSize?.width ?? 18) / 2);
      const minimumPadding = {
        top: Math.ceil(destinationHeight) + markerMargin,
        right: markerHalfWidth + markerMargin,
        bottom: startRadius + markerMargin,
        left: markerHalfWidth + markerMargin,
      };
      const mapBounds = map.getContainer().getBoundingClientRect();
      const panelBounds = panel.getBoundingClientRect();
      const panelOnRight = panelBounds.left > mapBounds.left + mapBounds.width / 2;
      const overlays = [...document.querySelectorAll<HTMLElement>(
        '.map-tools, .legend-card, .maplibregl-ctrl',
      )].filter(element => !element.hidden).map(element => ({ element, bounds: element.getBoundingClientRect() }))
        .filter(({ bounds }) => bounds.width > 0 && bounds.height > 0);
      const padding = { ...minimumPadding };
      if (panelOnRight) {
        padding.right = Math.max(
          padding.right,
          Math.ceil(mapBounds.right - panelBounds.left + markerMargin + markerHalfWidth),
        );
      } else {
        padding.left = Math.max(
          padding.left,
          Math.ceil(panelBounds.right - mapBounds.left + markerMargin + markerHalfWidth),
        );
      }
      for (const { element, bounds } of overlays) {
        const rightSideControl = !element.classList.contains('maplibregl-ctrl-attrib')
          && !element.classList.contains('legend-card')
          && bounds.left >= mapBounds.left + mapBounds.width / 2;
        if (rightSideControl) {
          padding.right = Math.max(
            padding.right,
            Math.ceil(mapBounds.right - bounds.left + markerMargin + markerHalfWidth),
          );
        }
      }
      const freeLeft = mapBounds.left + padding.left;
      const freeRight = mapBounds.right - padding.right;
      for (const { element, bounds } of overlays) {
        if (element.classList.contains('legend-card')) continue;
        const horizontalOverlap = bounds.left < freeRight && bounds.right > freeLeft;
        if (!horizontalOverlap) continue;
        if (bounds.top <= mapBounds.top + 16) {
          padding.top = Math.max(
            padding.top,
            Math.ceil(bounds.bottom - mapBounds.top + markerMargin + destinationHeight),
          );
        }
        if (bounds.bottom >= mapBounds.bottom - 16) {
          padding.bottom = Math.max(
            padding.bottom,
            Math.ceil(mapBounds.bottom - bounds.top + markerMargin + startRadius),
          );
        }
      }
      const categories = overlays.find(({ element }) => element.classList.contains('legend-card'));
      if (categories && categories.bounds.left < freeRight && categories.bounds.right > freeLeft) {
        const topPadding = Math.ceil(
          categories.bounds.bottom - mapBounds.top + markerMargin + destinationHeight,
        );
        const rightPadding = Math.ceil(
          mapBounds.right - categories.bounds.left + markerMargin + markerHalfWidth,
        );
        const areaBelow = Math.max(0, mapBounds.width - padding.left - padding.right)
          * Math.max(0, mapBounds.height - topPadding - padding.bottom);
        const areaBeside = Math.max(0, mapBounds.width - padding.left - rightPadding)
          * Math.max(0, mapBounds.height - padding.top - padding.bottom);
        if (areaBeside > areaBelow) padding.right = Math.max(padding.right, rightPadding);
        else padding.top = Math.max(padding.top, topPadding);
      }
      const fitPair = (
        first: 'left' | 'top',
        second: 'right' | 'bottom',
        total: number,
        minimumFirst: number,
        minimumSecond: number,
      ) => {
        const available = Math.max(0, total - 32);
        const requested = padding[first] + padding[second];
        if (requested <= available) return;
        const extraFirst = Math.max(0, padding[first] - minimumFirst);
        const extraSecond = Math.max(0, padding[second] - minimumSecond);
        const availableExtra = Math.max(0, available - minimumFirst - minimumSecond);
        const extraRequested = extraFirst + extraSecond;
        if (!extraRequested) return;
        const ratio = Math.min(1, availableExtra / extraRequested);
        padding[first] = minimumFirst + Math.floor(extraFirst * ratio);
        padding[second] = minimumSecond + Math.floor(extraSecond * ratio);
      };
      fitPair('left', 'right', mapBounds.width, minimumPadding.left, minimumPadding.right);
      fitPair('top', 'bottom', mapBounds.height, minimumPadding.top, minimumPadding.bottom);
      if (maxBounds && !relaxedMaxBounds) {
        map.setMaxBounds(null);
        relaxedMaxBounds = true;
      }
      const camera = map.cameraForBounds(bounds, { padding, maxZoom: ROUTE_MAX_ZOOM });
      if (camera?.zoom !== undefined && camera.zoom < map.getMinZoom()) {
        map.setMinZoom(camera.zoom);
        relaxedMinimumZoom = true;
      }
      map.fitBounds(bounds, {
        padding,
        maxZoom: ROUTE_MAX_ZOOM,
        duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 450,
      });
    };
  }

  return createWalkPanel(panelOptions);
}
