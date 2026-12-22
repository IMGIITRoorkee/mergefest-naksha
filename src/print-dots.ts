import { spreadDots } from './spread-dots.ts';

export const DOT_RADIUS = 9;

/** The numbered dots. One that had to move gets a line back to its real spot. */
export function drawDots(dots: { number: number; x: number; y: number }[], width: number, height: number): SVGSVGElement {
  const svg = shape('svg', { viewBox: `0 0 ${width} ${height}` });
  const moved = spreadDots(dots, 2 * DOT_RADIUS + 2, width, height);

  // All the lines first, so that none of them crosses over a number.
  dots.forEach(({ x, y }, i) => {
    const to = moved[i]!;
    if (Math.hypot(to.x - x, to.y - y) <= DOT_RADIUS / 2) return;
    svg.append(
      shape('line', { x1: x, y1: y, x2: to.x, y2: to.y, stroke: '#000', 'stroke-width': 1 }),
      shape('circle', { cx: x, cy: y, r: 2, fill: '#000' }),
    );
  });

  dots.forEach(({ number }, i) => {
    const { x, y } = moved[i]!;
    const circle = shape('circle', { cx: x, cy: y, r: DOT_RADIUS, fill: '#000', stroke: '#fff', 'stroke-width': 1.5 });
    const label = shape('text', {
      x,
      y,
      dy: '0.35em',
      fill: '#fff',
      'text-anchor': 'middle',
      'font-size': 10,
      'font-weight': 700,
    });
    label.textContent = String(number);
    svg.append(circle, label);
  });
  return svg;
}

/** createElement for SVG, which needs its namespace. */
export function shape<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attributes: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  return node;
}
