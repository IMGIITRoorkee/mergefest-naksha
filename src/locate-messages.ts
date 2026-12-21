// What to tell the person when the "locate me" button cannot show where they are.

export const OFF_CAMPUS_MESSAGE = "You're not on campus, so your position can't be shown on this map.";

const PERMISSION_DENIED = 1;
const POSITION_UNAVAILABLE = 2;
const TIMEOUT = 3;

/** The message for a failed location request. `code` is the code of the browser's GeolocationPositionError. */
export function locateErrorMessage(code: number, secureContext: boolean): string {
  if (!secureContext) return 'Your browser only shares your location on https pages.';
  if (code === PERMISSION_DENIED) return 'Location is blocked. Allow it for this site in your browser settings to see where you are.';
  if (code === POSITION_UNAVAILABLE) return "Your location isn't available right now. Check that location is turned on and try again.";
  if (code === TIMEOUT) return 'Finding your location took too long. Please try again.';
  return "Couldn't find your location. Please try again.";
}
