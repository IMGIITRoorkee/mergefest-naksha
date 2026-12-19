import { placeShareUrl } from './place-link.ts';
import type { Place } from './places.ts';

export type ShareOutcome = 'shared' | 'cancelled' | 'copied' | 'failed';
export type CopyOutcome = 'copied' | 'failed';

export interface ShareActions {
  /** Opens the system share sheet. Left out where the browser can't share the link. */
  share?: (data: ShareData) => Promise<void>;
  /** Writes text to the clipboard. */
  copy: (text: string) => Promise<void>;
  /** Whether to try the share sheet first, as on phones. */
  preferShareSheet: boolean;
}

/** Formats GeoJSON `[lon, lat]` coordinates as `"lat, lon"` to 6 decimal places. */
export function formatPlaceCoordinates(coordinates: readonly [number, number]): string {
  const [lon, lat] = coordinates;
  return `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
}

/** Copies formatted place coordinates to the clipboard. */
export async function copyPlaceCoordinates(
  coordinates: readonly [number, number],
  copy: (text: string) => Promise<void>,
): Promise<{ outcome: CopyOutcome; text: string }> {
  const text = formatPlaceCoordinates(coordinates);
  try {
    await copy(text);
    return { outcome: 'copied', text };
  } catch {
    return { outcome: 'failed', text };
  }
}

/**
 * Shares a place's link with the share sheet where it's preferred and available,
 * otherwise copies it. Closing the share sheet without sharing is not an error.
 */
export async function sharePlaceLink(
  data: { title: string; url: string },
  actions: ShareActions,
): Promise<ShareOutcome> {
  if (actions.preferShareSheet && actions.share) {
    try {
      await actions.share({ title: data.title, url: data.url });
      return 'shared';
    } catch (error) {
      if ((error as { name?: unknown } | null)?.name === 'AbortError') return 'cancelled';
      // Sharing can be refused, e.g. without a user gesture. Copying still gets the link out.
    }
  }
  try {
    await actions.copy(data.url);
    return 'copied';
  } catch {
    return 'failed';
  }
}

const COPIED_MESSAGE_MS = 2500;

function browserShareActions(url: string): ShareActions {
  const canShare =
    typeof navigator.share === 'function' && (navigator.canShare?.({ url }) ?? true);
  return {
    share: canShare ? (data) => navigator.share(data) : undefined,
    copy: (text) => navigator.clipboard.writeText(text),
    preferShareSheet: window.matchMedia('(pointer: coarse)').matches,
  };
}

/** "Share" and "Coords" buttons for a place, with a shared status line and manual-copy fallback. */
export function createShareControl(place: Place): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'place-share';

  const shareButton = document.createElement('button');
  shareButton.type = 'button';
  shareButton.className = 'place-share-button';
  shareButton.textContent = 'Share';
  shareButton.setAttribute('aria-label', `Share a link to ${place.properties.name}`);

  const coordsButton = document.createElement('button');
  coordsButton.type = 'button';
  coordsButton.className = 'place-share-button';
  coordsButton.textContent = 'Coords';
  coordsButton.title = 'Copy coordinates';
  coordsButton.setAttribute('aria-label', `Copy coordinates for ${place.properties.name}`);

  const status = document.createElement('span');
  status.className = 'place-share-status';
  status.setAttribute('role', 'status');

  const manual = document.createElement('input');
  manual.className = 'place-share-manual';
  manual.type = 'text';
  manual.readOnly = true;
  manual.hidden = true;

  let clearTimer: number | undefined;
  const resetFeedback = () => {
    window.clearTimeout(clearTimer);
    status.textContent = '';
    manual.hidden = true;
  };

  shareButton.addEventListener('click', async () => {
    const url = placeShareUrl(window.location, place.properties.id);
    resetFeedback();

    const outcome = await sharePlaceLink({ title: place.properties.name, url }, browserShareActions(url));
    if (outcome === 'copied') {
      status.textContent = 'Link copied';
      clearTimer = window.setTimeout(() => {
        status.textContent = '';
      }, COPIED_MESSAGE_MS);
    } else if (outcome === 'failed') {
      status.textContent = 'Copy this link:';
      manual.setAttribute('aria-label', `Link to ${place.properties.name}`);
      manual.value = url;
      manual.hidden = false;
      manual.focus();
      manual.select();
    }
  });

  coordsButton.addEventListener('click', async () => {
    resetFeedback();

    const { outcome, text } = await copyPlaceCoordinates(place.geometry.coordinates, (value) =>
      navigator.clipboard.writeText(value),
    );
    if (outcome === 'copied') {
      status.textContent = `Copied ${text}`;
      clearTimer = window.setTimeout(() => {
        status.textContent = '';
      }, COPIED_MESSAGE_MS);
    } else {
      status.textContent = 'Copy these coordinates:';
      manual.setAttribute('aria-label', `Coordinates for ${place.properties.name}`);
      manual.value = text;
      manual.hidden = false;
      manual.focus();
      manual.select();
    }
  });

  wrapper.append(shareButton, coordsButton, status, manual);
  return wrapper;
}
