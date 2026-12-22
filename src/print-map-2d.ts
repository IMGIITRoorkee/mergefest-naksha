import { loadCampusOverview } from './campus-overview-asset.ts';
import { campusHeight, campusWidth, projectCampusPoint } from './campus-projection.ts';
import { CAMPUS_BOUNDARY } from './campus.ts';
import { DOT_RADIUS, drawDots, shape } from './print-dots.ts';
import type { NumberedPlace } from './print-index.ts';

export async function drawOverviewPrintMap(
  places: NumberedPlace[],
  box: HTMLElement,
  mapRoot: URL,
  showOutline: () => void,
): Promise<SVGSVGElement[]> {
  const overview = await loadCampusOverview(mapRoot, AbortSignal.timeout(5000)).catch(() => undefined);
  if (!overview) showOutline();

  // Measure after the fallback note is in place. Both layers use the same
  // scale and offset, with enough room for the markers at the edge.
  const { clientWidth: width, clientHeight: height } = box;
  const padding = DOT_RADIUS + 3;
  const scale = Math.min((width - 2 * padding) / campusWidth, (height - 2 * padding) / campusHeight);
  const left = (width - campusWidth * scale) / 2;
  const top = (height - campusHeight * scale) / 2;
  const transform = shape('g', { transform: `translate(${left} ${top}) scale(${scale})` });
  if (overview) {
    transform.append(...overview.children);
  } else {
    const points = CAMPUS_BOUNDARY.map(([lng, lat]) => projectCampusPoint(lng, lat).join(',')).join(' ');
    transform.append(shape('polygon', { class: 'campus-outline', points }));
  }
  const background = shape('svg', {
    viewBox: `0 0 ${width} ${height}`,
    class: 'print-overview',
    'aria-hidden': 'true',
  });
  background.append(transform);

  const dots = places.map(({ number, place }) => {
    const [x, y] = projectCampusPoint(...place.geometry.coordinates);
    return { number, x: left + x * scale, y: top + y * scale };
  });
  return [background, drawDots(dots, width, height)];
}
