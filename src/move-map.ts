import type { LngLat } from './campus.ts';

interface Camera {
  center: LngLat;
  zoom: number;
  bearing?: number;
  pitch?: number;
  /** Where the centre ends up, in pixels from the middle of the map. Unlike padding, the map doesn't keep it. */
  offset?: [number, number];
}

/** The parts of a MapLibre map that moveMap needs, so that tests can use a fake one. */
export interface MovableMap {
  flyTo(camera: Camera): unknown;
  easeTo(camera: Camera & { duration: number }): unknown;
  jumpTo(camera: Camera): unknown;
  stop(): unknown;
  isMoving(): boolean;
  once(type: 'moveend', listener: () => void): unknown;
  off(type: 'moveend', listener: () => void): unknown;
}

/**
 * Moves the map and calls `onStopped` exactly once, when it has stopped.
 * Returns a function that cancels the call, for when another move replaces this one.
 */
export function moveMap(
  map: MovableMap,
  camera: Camera,
  reducedMotion: boolean,
  onStopped: () => void,
): () => void {
  // An earlier movement fires its own moveend when interrupted. End it before listening for ours.
  map.stop();

  let waiting = true;
  const stopped = () => {
    if (!waiting) return;
    waiting = false;
    onStopped();
  };
  map.once('moveend', stopped);

  if (!reducedMotion) map.flyTo(camera);
  // jumpTo ignores an offset. An instant easeTo keeps it.
  else if (camera.offset) map.easeTo({ ...camera, duration: 0 });
  else map.jumpTo(camera);

  // If the map was already there and didn't move, moveend may never come.
  if (waiting && !map.isMoving()) {
    map.off('moveend', stopped);
    stopped();
  }

  return () => {
    waiting = false;
    map.off('moveend', stopped);
  };
}
