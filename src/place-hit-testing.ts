export interface DotCandidate<T> {
  value: T;
  point: { x: number; y: number };
}

export interface NearestDotResult<T> {
  nearest: DotCandidate<T>;
  overlaps: DotCandidate<T>[];
  distance: number;
}

/** Finds the closest dot within range. Equal-distance ties keep input order. */
export function findNearestDot<T>(
  tap: { x: number; y: number },
  dots: readonly DotCandidate<T>[],
  maxDistance: number,
  overlapDistance = 12,
): NearestDotResult<T> | null {
  const maxSquared = maxDistance * maxDistance;
  const overlapSquared = overlapDistance * overlapDistance;
  let nearest: DotCandidate<T> | undefined;
  let nearestSquared = maxSquared;

  for (const dot of dots) {
    const dx = dot.point.x - tap.x;
    const dy = dot.point.y - tap.y;
    const squared = dx * dx + dy * dy;
    if (squared <= maxSquared && (!nearest || squared < nearestSquared)) {
      nearest = dot;
      nearestSquared = squared;
    }
  }

  if (!nearest) return null;

  const overlaps = dots.filter((dot) => {
    const tapX = dot.point.x - tap.x;
    const tapY = dot.point.y - tap.y;
    const dotX = dot.point.x - nearest!.point.x;
    const dotY = dot.point.y - nearest!.point.y;
    return tapX * tapX + tapY * tapY <= maxSquared &&
      dotX * dotX + dotY * dotY <= overlapSquared;
  });

  return { nearest, overlaps, distance: Math.sqrt(nearestSquared) };
}
