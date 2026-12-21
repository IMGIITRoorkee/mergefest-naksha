/** A screen position in CSS pixels, relative to the map. */
export type ScreenPoint = { x: number; y: number };

export interface LongPressOptions {
  /** Whether a press here may become a long press: false on a place's dot. */
  canStart: (point: ScreenPoint) => boolean;
  onLongPress: (point: ScreenPoint) => void;
  /** How long the finger has to stay down. */
  delayMs?: number;
  /** How far the finger can drift before it counts as panning. */
  slopPx?: number;
  setTimer?: (run: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
}

export interface LongPress {
  /** Fingers on the map after a touch starts. */
  touchStart: (fingers: readonly ScreenPoint[]) => void;
  /** Fingers on the map after one moves. */
  touchMove: (fingers: readonly ScreenPoint[]) => void;
  /** The press ended or was interrupted, for example by the map moving. */
  cancel: () => void;
}

const DEFAULT_DELAY_MS = 500;
const DEFAULT_SLOP_PX = 10;

/**
 * Tells a long press from a tap, a pan and a pinch: one finger that stays
 * within a few pixels for half a second. A second finger, moving too far or
 * lifting early cancels it.
 */
export function createLongPress({
  canStart,
  onLongPress,
  delayMs = DEFAULT_DELAY_MS,
  slopPx = DEFAULT_SLOP_PX,
  setTimer = (run, ms) => setTimeout(run, ms),
  clearTimer = (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
}: LongPressOptions): LongPress {
  let timer: unknown;
  let origin: ScreenPoint | undefined;

  function cancel(): void {
    if (origin === undefined) return;
    clearTimer(timer);
    timer = undefined;
    origin = undefined;
  }

  return {
    touchStart(fingers) {
      cancel();
      if (fingers.length !== 1 || !canStart(fingers[0]!)) return;
      const start = fingers[0]!;
      origin = start;
      timer = setTimer(() => {
        timer = undefined;
        origin = undefined;
        onLongPress(start);
      }, delayMs);
    },
    touchMove(fingers) {
      if (origin === undefined) return;
      const finger = fingers[0];
      if (fingers.length !== 1 || !finger || Math.hypot(finger.x - origin.x, finger.y - origin.y) > slopPx) {
        cancel();
      }
    },
    cancel,
  };
}

/** Feeds a map's touch events into a long press. Returns a function that stops it. */
export function listenForLongPress(element: HTMLElement, longPress: LongPress): () => void {
  const fingers = (event: TouchEvent): ScreenPoint[] => {
    const box = element.getBoundingClientRect();
    return Array.from(event.touches, (touch) => ({ x: touch.clientX - box.left, y: touch.clientY - box.top }));
  };
  const onStart = (event: TouchEvent) => longPress.touchStart(fingers(event));
  const onMove = (event: TouchEvent) => longPress.touchMove(fingers(event));
  const onEnd = () => longPress.cancel();
  element.addEventListener('touchstart', onStart, { passive: true });
  element.addEventListener('touchmove', onMove, { passive: true });
  element.addEventListener('touchend', onEnd);
  element.addEventListener('touchcancel', onEnd);
  return () => {
    longPress.cancel();
    element.removeEventListener('touchstart', onStart);
    element.removeEventListener('touchmove', onMove);
    element.removeEventListener('touchend', onEnd);
    element.removeEventListener('touchcancel', onEnd);
  };
}
