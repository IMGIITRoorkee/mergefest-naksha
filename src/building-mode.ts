import type { IControl, Map as MapLibreMap } from 'maplibre-gl';
import { LANDMARK_LAYER_IDS } from './landmark-layers.ts';

const PREFERENCE = 'naksha.building-mode';
const PITCH = 50;
type Mode = '2D' | '3D';

export function modeAt(pitch: number): Mode {
  return pitch < 0.01 ? '2D' : '3D';
}

export function initialPitch(savedPitch = 0, storage: () => Pick<Storage, 'getItem'> = () => localStorage): number {
  try {
    const mode = storage().getItem(PREFERENCE);
    if (mode === '2D') return 0;
    if (mode === '3D' && modeAt(savedPitch) === '2D') return PITCH;
  } catch {}
  return savedPitch;
}

export function setBuildingMode(map: MapLibreMap, mode: Mode | 'hidden'): void {
  map.setLayoutProperty('buildings', 'visibility', mode === '2D' ? 'visible' : 'none');
  for (const id of ['buildings-3d', ...LANDMARK_LAYER_IDS]) {
    map.setLayoutProperty(id, 'visibility', mode === '3D' ? 'visible' : 'none');
  }
}

export function buildingControl(): IControl {
  const group = document.createElement('div');
  group.className = 'maplibregl-ctrl maplibregl-ctrl-group';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'building-mode';
  group.append(button);

  let map: MapLibreMap;
  let mode: Mode;
  function sync() {
    mode = modeAt(map.getPitch());
    const target = mode === '2D' ? '3D' : '2D';
    button.textContent = target;
    button.title = `Switch to ${target} buildings`;
    button.setAttribute('aria-label', button.title);
    group.hidden = !map.getLayer('buildings-3d');
    if (!group.hidden && !map.getLayer('satellite')) setBuildingMode(map, mode);
  }

  function onPitch() {
    if (group.hidden || modeAt(map.getPitch()) === mode) return;
    sync();
    try {
      localStorage.setItem(PREFERENCE, mode);
    } catch {}
  }

  button.addEventListener('click', () => {
    if (mode === '3D') map.resetNorthPitch({ duration: 450 });
    else map.easeTo({ pitch: PITCH, duration: 450 });
  });

  return {
    onAdd(instance) {
      map = instance;
      sync();
      map.on('style.load', sync);
      map.on('pitch', onPitch);
      return group;
    },
    onRemove() {
      map.off('style.load', sync);
      map.off('pitch', onPitch);
      group.remove();
    },
  };
}
