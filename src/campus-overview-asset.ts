import { campusHeight, campusWidth } from './campus-projection.ts';

const ns = 'http://www.w3.org/2000/svg';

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

export async function loadCampusOverview(mapRoot: URL, signal?: AbortSignal): Promise<SVGSVGElement | undefined> {
  const response = await fetch(new URL('campus.svg', mapRoot), { signal });
  if (response.ok) return readOverview(await response.text());
}
