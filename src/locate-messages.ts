// What to tell the person when the "locate me" button cannot show where they are.
import type { Line } from './text.ts';

export const OFF_CAMPUS_MESSAGE: Line = (text) => text.offCampus;

const PERMISSION_DENIED = 1;
const POSITION_UNAVAILABLE = 2;
const TIMEOUT = 3;

/** The message for a failed location request. `code` is the code of the browser's GeolocationPositionError. */
export function locateErrorMessage(code: number, secureContext: boolean): Line {
  if (!secureContext) return (text) => text.locationNeedsHttps;
  if (code === PERMISSION_DENIED) return (text) => text.locationBlocked;
  if (code === POSITION_UNAVAILABLE) return (text) => text.locationUnavailable;
  if (code === TIMEOUT) return (text) => text.locationTimedOut;
  return (text) => text.locationFailed;
}
