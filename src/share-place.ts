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
  const { name } = place.properties;
  const wrapper = createLinkControl({
    buttonText: 'Share',
    buttonLabel: `Share a link to ${name}`,
    title: name,
    url: () => placeShareUrl(window.location, place.properties.id),
  });

  const shareButton = wrapper.querySelector<HTMLButtonElement>('.place-share-button')!;
  const status = wrapper.querySelector<HTMLSpanElement>('.place-share-status')!;
  const manual = wrapper.querySelector<HTMLInputElement>('.place-share-manual')!;

  const coordsButton = document.createElement('button');
  coordsButton.type = 'button';
  coordsButton.className = 'place-share-button';
  coordsButton.textContent = 'Coords';
  coordsButton.title = 'Copy coordinates';
  coordsButton.setAttribute('aria-label', `Copy coordinates for ${name}`);

  let clearTimer: number | undefined;
  shareButton.addEventListener('click', () => {
    window.clearTimeout(clearTimer);
    manual.setAttribute('aria-label', `Link to ${name}`);
  });

  coordsButton.addEventListener('click', async () => {
    window.clearTimeout(clearTimer);
    status.textContent = '';
    manual.hidden = true;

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
      manual.setAttribute('aria-label', `Coordinates for ${name}`);
      manual.value = text;
      manual.hidden = false;
      manual.focus();
      manual.select();
    }
  });

  shareButton.after(coordsButton);
  return wrapper;
}

/**
 * A button that shares or copies a link, with a status line for "Link copied"
 * and a box to copy it by hand if the clipboard refuses. With [copyOnly] it
 * always copies, even where a phone would open the share sheet.
 */
export function createLinkControl({
  buttonText,
  buttonLabel,
  title,
  url: linkUrl,
  copyOnly = false,
}: {
  buttonText: string;
  buttonLabel: string;
  title: string;
  url: () => string;
  copyOnly?: boolean;
}): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'place-share';

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'place-share-button';
  button.textContent = buttonText;
  button.setAttribute('aria-label', buttonLabel);

  const status = document.createElement('span');
  status.className = 'place-share-status';
  status.setAttribute('role', 'status');

  const manual = document.createElement('input');
  manual.className = 'place-share-manual';
  manual.type = 'text';
  manual.readOnly = true;
  manual.hidden = true;
  manual.setAttribute('aria-label', `Link to ${title}`);

  let clearTimer: number | undefined;
  button.addEventListener('click', async () => {
    const url = linkUrl();
    window.clearTimeout(clearTimer);
    status.textContent = '';
    manual.hidden = true;

    const actions = browserShareActions(url);
    if (copyOnly) actions.preferShareSheet = false;
    const outcome = await sharePlaceLink({ title, url }, actions);
    if (outcome === 'copied') {
      status.textContent = 'Link copied';
      clearTimer = window.setTimeout(() => {
        status.textContent = '';
      }, COPIED_MESSAGE_MS);
    } else if (outcome === 'failed') {
      status.textContent = 'Copy this link:';
      manual.value = url;
      manual.hidden = false;
      manual.focus();
      manual.select();
    }
  });

  wrapper.append(button, status, manual);
  return wrapper;
}
