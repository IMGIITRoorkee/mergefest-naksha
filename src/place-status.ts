import { isClosedAt, type Closure } from './closures.ts';
import type { Holiday } from './holidays.ts';
import { getOpeningStatus, parseOpeningHours } from './opening-hours.ts';
import { en, type Text } from './text-en.ts';

export interface PlaceStatus {
  state: 'open' | 'closed' | 'unsure';
  text: string;
}

/**
 * The line that says whether a place is open at `now`: a closure wins over its
 * opening hours, and the next opening time is one when no closure is on.
 * Undefined when there is neither.
 */
export function placeStatus(
  raw: string | undefined,
  closures: Closure[],
  now: Date,
  holidays: Holiday[],
  isCustomTime = false,
  text: Text = en,
): PlaceStatus | undefined {
  if (isClosedAt(closures, now.getTime())) {
    return { state: 'closed', text: isCustomTime ? text.closedThen : text.closedNow };
  }
  const schedule = raw && parseOpeningHours(raw);
  if (!schedule) return undefined;
  const status = getOpeningStatus(schedule, now, holidays, isCustomTime, text, closures);
  return { state: status.isUnsure ? 'unsure' : status.isOpen ? 'open' : 'closed', text: status.text };
}
