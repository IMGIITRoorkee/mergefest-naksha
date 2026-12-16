// src/reset-north-control.ts
import type { IControl, Map as MapLibreMap } from 'maplibre-gl';

// Ignore float noise left over after an animation
const EPSILON = 0.01;

const ICON = `
<svg viewBox="0 0 29 29" width="29" height="29" aria-hidden="true" focusable="false"
     style="display:block">
  <g class="needle">
    <polygon points="14.5,4 19,14.5 10,14.5" fill="#e5483b"/>
    <polygon points="14.5,25 19,14.5 10,14.5" fill="#8a949c"/>
  </g>
</svg>`;

export class ResetNorthControl implements IControl {
  private map?: MapLibreMap;
  private container?: HTMLElement;
  private needle?: SVGGElement;

  onAdd(map: MapLibreMap): HTMLElement {
    this.map = map;

    const button = document.createElement('button');
    button.type = 'button';
    button.title = 'Reset map orientation';
    button.setAttribute('aria-label', 'Reset map orientation');
    button.innerHTML = ICON;
    button.addEventListener('click', this.onClick);

    this.needle = button.querySelector<SVGGElement>('.needle') ?? undefined;

    this.container = document.createElement('div');
    this.container.className = 'maplibregl-ctrl maplibregl-ctrl-group';
    this.container.append(button);


    map.on('rotate', this.update);
    map.on('pitch', this.update);
    this.update();

    return this.container;
  }

  onRemove(): void {
    this.map?.off('rotate', this.update);
    this.map?.off('pitch', this.update);
    this.container?.remove();
    this.map = undefined;
    this.container = undefined;
  }

  private update = (): void => {
    if (!this.map || !this.container) return;

    const bearing = this.map.getBearing();
    const pitch = this.map.getPitch();

    const straight_flag = Math.abs(bearing) < EPSILON && Math.abs(pitch) < EPSILON;
    this.container.style.display = straight_flag ? 'none' : '';


	this.needle?.setAttribute('transform', `rotate(${-bearing} 14.5 14.5)`);
  };

  private onClick = (event: MouseEvent): void => {
    if (!this.map) return;

    this.map.resetNorthPitch(); // Take cares of reduced-motion natively

	this.map.getCanvas().focus({ preventScroll: true });
  };
}