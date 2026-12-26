import { placeShareUrl } from './place-link.ts';
import type { Place } from './places.ts';
import { displayPlaceName } from './i18n.ts';
import { say, text } from './text.ts';
import type { Text } from './text-en.ts';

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
  const name = (words: Text) => displayPlaceName(place, words.lang);
  const wrapper = createLinkControl({
    buttonText: (words) => words.share,
    buttonLabel: (words) => words.shareLink(name(words)),
    title: name,
    url: () => placeShareUrl(window.location, place.properties.id),
  });

  const shareButton = wrapper.querySelector<HTMLButtonElement>('.place-share-button')!;
  const status = wrapper.querySelector<HTMLSpanElement>('.place-share-status')!;
  const manual = wrapper.querySelector<HTMLInputElement>('.place-share-manual')!;

  const coordsButton = document.createElement('button');
  coordsButton.type = 'button';
  coordsButton.className = 'place-share-button';
  say(coordsButton, (words) => words.coords);
  say(coordsButton, (words) => words.copyCoords, 'title');
  say(coordsButton, (words) => words.copyCoordsFor(name(words)), 'aria-label');

  let clearTimer: number | undefined;
  shareButton.addEventListener('click', () => {
    window.clearTimeout(clearTimer);
    say(manual, (words) => words.linkTo(name(words)), 'aria-label');
  });

  coordsButton.addEventListener('click', async () => {
    window.clearTimeout(clearTimer);
    say(status, () => '');
    manual.hidden = true;

    const { outcome, text: coordinates } = await copyPlaceCoordinates(place.geometry.coordinates, (value) =>
      navigator.clipboard.writeText(value),
    );
    if (outcome === 'copied') {
      say(status, (words) => words.copied(coordinates));
      clearTimer = window.setTimeout(() => {
        say(status, () => '');
      }, COPIED_MESSAGE_MS);
    } else {
      say(status, (words) => words.copyTheseCoords);
      say(manual, (words) => words.coordsFor(name(words)), 'aria-label');
      manual.value = coordinates;
      manual.hidden = false;
      manual.focus();
      manual.select();
    }
  });

  shareButton.after(coordsButton);
  return wrapper;
}

/** Text in the language on screen, or fixed text that has no Hindi yet. */
type Words = string | ((words: Text) => string);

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
  buttonText: Words;
  buttonLabel: Words;
  title: Words;
  url: () => string;
  copyOnly?: boolean;
}): HTMLElement {
  const inWords = (value: Words) => (words: Text) => (typeof value === 'string' ? value : value(words));
  const wrapper = document.createElement('div');
  wrapper.className = 'place-share';

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'place-share-button';
  say(button, inWords(buttonText));
  say(button, inWords(buttonLabel), 'aria-label');

  const status = document.createElement('span');
  status.className = 'place-share-status';
  status.setAttribute('role', 'status');

  const manual = document.createElement('input');
  manual.className = 'place-share-manual';
  manual.type = 'text';
  manual.readOnly = true;
  manual.hidden = true;
  say(manual, (words) => words.linkTo(inWords(title)(words)), 'aria-label');

  let clearTimer: number | undefined;
  button.addEventListener('click', async () => {
    const url = linkUrl();
    window.clearTimeout(clearTimer);
    say(status, () => '');
    manual.hidden = true;

    const actions = browserShareActions(url);
    if (copyOnly) actions.preferShareSheet = false;
    const outcome = await sharePlaceLink({ title: inWords(title)(text()), url }, actions);
    if (outcome === 'copied') {
      say(status, (words) => words.linkCopied);
      clearTimer = window.setTimeout(() => {
        say(status, () => '');
      }, COPIED_MESSAGE_MS);
    } else if (outcome === 'failed') {
      say(status, (words) => words.copyThisLink);
      manual.value = url;
      manual.hidden = false;
      manual.focus();
      manual.select();
    }
  });

  wrapper.append(button, status, manual);
  return wrapper;
}
