import {
  activeOverviewSelection,
  campusHeight,
  campusWidth,
  nearestDot,
  overviewView,
  projectCampusPoint,
  syncOverviewMarkers,
  type OverviewMarker,
} from './campus-projection.ts';
import type { CategoryFilters } from './category-filters.ts';
import { CATEGORIES } from './categories.ts';
import type { Place } from './places.ts';
import './campus-overview.css';

const ns = 'http://www.w3.org/2000/svg';

export interface OverviewControls {
  select: (place?: Place) => void;
  filter: (filters: CategoryFilters) => void;
}

// Copy only the geometry from the release asset, never inline arbitrary markup.
function readOverview(text: string) {
  const source = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
  if (source.localName !== 'svg' || source.getAttribute('viewBox') !== `0 0 ${campusWidth} ${campusHeight}`) return;
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  for (const layer of ['campus-boundary', 'campus-roads', 'campus-paths', 'campus-buildings']) {
    const paths = source.querySelectorAll(layer === 'campus-buildings' ? 'g.campus-buildings path' : 'path.' + layer);
    if (!paths.length) return;
    const group = document.createElementNS(ns, 'g');
    group.setAttribute('class', layer);
    for (const path of paths) {
      const d = path.getAttribute('d');
      if (!d || !/^M[-0-9 MZ]+$/.test(d)) return;
      const copy = document.createElementNS(ns, 'path');
      copy.setAttribute('d', d);
      group.append(copy);
    }
    svg.append(group);
  }
  return svg;
}

export async function mountOverview(
  mapRoot: URL,
  places: Place[],
  choose: (place: Place) => void,
  initialFilters?: Pick<CategoryFilters, 'isEnabled'>,
): Promise<OverviewControls | undefined> {
  const response = await fetch(new URL('campus.svg', mapRoot));
  if (!response.ok) return;
  const svg = readOverview(await response.text());
  if (!svg) return;

  const panel = document.createElement('div');
  panel.className = 'campus-overview';
  const credit = document.createElement('a');
  credit.href = 'https://www.openstreetmap.org/copyright';
  credit.textContent = '© OpenStreetMap contributors';
  panel.append(svg, credit);

  const dots: OverviewMarker<SVGCircleElement, Place>[] = places.map(place => {
    const [x, y] = projectCampusPoint(...place.geometry.coordinates);
    const dot = document.createElementNS(ns, 'circle');
    dot.setAttribute('cx', String(x));
    dot.setAttribute('cy', String(y));
    const category = CATEGORIES[place.properties.category];
    dot.style.setProperty('--dot-light', category.color);
    dot.style.setProperty('--dot-dark', category.darkColor);
    const title = document.createElementNS(ns, 'title');
    title.textContent = place.properties.name;
    dot.append(title);
    svg.append(dot);
    return { place, dot, x, y, visible: true };
  });

  if (initialFilters) syncOverviewMarkers(dots, initialFilters);

  const ring = document.createElementNS(ns, 'circle');
  ring.setAttribute('class', 'selection-ring');
  let selected: typeof dots[number] | undefined;
  let zoom = 1;
  let centerX = campusWidth / 2;
  let centerY = campusHeight / 2;
  let scale = 0;

  const renderSelection = () => {
    ring.remove();
    for (const marker of dots) marker.dot.classList.remove('selected');
    const active = activeOverviewSelection(selected);
    if (active) {
      active.dot.classList.add('selected');
      ring.setAttribute('cx', String(active.x));
      ring.setAttribute('cy', String(active.y));
      svg.append(active.dot, ring);
    }
  };

  const draw = () => {
    const { width, height } = svg.getBoundingClientRect();
    if (!width || !height) return;
    const view = overviewView(width, height, zoom, centerX, centerY);
    if (view.scale !== scale) {
      scale = view.scale;
      for (const { dot } of dots) dot.setAttribute('r', String(6 / scale));
      ring.setAttribute('r', String(12 / scale));
    }
    centerX = view.x;
    centerY = view.y;
    svg.setAttribute('viewBox', [centerX - view.w / 2, centerY - view.h / 2, view.w, view.h].join(' '));
    plus.disabled = zoom === 8;
    minus.disabled = zoom === 1;
  };

  function focusSelection() {
    const active = activeOverviewSelection(selected);
    if (active) {
      centerX = active.x;
      centerY = active.y;
    }
    draw();
  }

  function control(label: string, content: string | SVGSVGElement, action: () => void) {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-label', label);
    button.title = label;
    button.append(content);
    button.addEventListener('click', action);
    panel.append(button);
    return button;
  }
  const plus = control('Zoom in', '+', () => {
    zoom *= 2;
    if (zoom === 2) focusSelection();
    else draw();
  });
  const minus = control('Zoom out', '−', () => { zoom /= 2; draw(); });
  const fitIcon = document.createElementNS(ns, 'svg');
  fitIcon.setAttribute('viewBox', '0 0 24 24');
  fitIcon.setAttribute('width', '20');
  fitIcon.setAttribute('height', '20');
  fitIcon.setAttribute('aria-hidden', 'true');
  const corners = document.createElementNS(ns, 'path');
  corners.setAttribute('d', 'M9 4H4v5 M15 4h5v5 M4 15v5h5 M20 15v5h-5');
  corners.setAttribute('fill', 'none');
  corners.setAttribute('stroke', 'currentColor');
  corners.setAttribute('stroke-width', '2');
  fitIcon.append(corners);
  control('Show whole campus', fitIcon, () => {
    zoom = 1;
    draw();
  });

  let drag: { id: number; x: number; y: number; moved: boolean } | undefined;
  // The SVG handles taps and pans via pointer events. A native fling here can
  // swallow the next tap on a control in Chrome, even with touch-action: none.
  svg.addEventListener('touchstart', event => event.preventDefault(), { passive: false });
  svg.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    svg.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
  });
  svg.addEventListener('pointermove', event => {
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    drag.moved = true;
    if (zoom === 1) return;
    drag.x = event.clientX;
    drag.y = event.clientY;
    centerX -= dx / scale;
    centerY -= dy / scale;
    draw();
  });
  svg.addEventListener('lostpointercapture', () => { drag = undefined; });
  svg.addEventListener('pointerup', event => {
    if (!drag || drag.id !== event.pointerId || drag.moved) return;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM()!.inverse());
    const visibleDots = dots.filter(marker => marker.visible);
    const nearest = nearestDot(visibleDots, point, scale);
    if (nearest) choose(nearest.place);
  });

  document.querySelector('#no-webgl')!.before(panel);
  document.body.classList.add('has-overview');
  new ResizeObserver(draw).observe(svg);

  return {
    select(place?: Place) {
      selected = dots.find(marker => marker.place === place);
      renderSelection();
      if (zoom === 1) draw();
      else focusSelection();
    },
    filter(filters: CategoryFilters) {
      syncOverviewMarkers(dots, filters);
      renderSelection();
    },
  };
}
