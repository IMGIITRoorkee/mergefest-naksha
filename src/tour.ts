import type { Map as MapLibreMap } from 'maplibre-gl';
import tourData from '../data/tour.json';
import { moveMap } from './move-map.ts';
import { say } from './text.ts';
import type { Place } from './places.ts';
import { freeArea, freeAreaOffset } from './tour-camera.ts';

/** What the tour needs from the rest of the map. */
export interface TourContext {
  map: MapLibreMap;
  findPlace(id: string): Place | undefined;
  /** The title card, which the stops keep clear of. */
  mapTools: HTMLElement;
  /** Campus tour in the title card, which opens and closes the tour. */
  tourOpen: HTMLButtonElement;
  titlePanel: HTMLElement;
  compact: MediaQueryList;
  showActions(open: boolean): void;
  prefersReducedMotion(): boolean;
}

export interface CampusTour {
  /** What Campus tour does: opens the card and plays, or closes it and stops. */
  toggle(): void;
  /** Opens and plays from the stop in `?tour=`, as the page does when the address has one. */
  startFromLink(): void;
  /** Stops the tour when the map or a place is used instead, if the card is open. */
  cancel(): void;
  /** From showing a stop until the tour is stopped: the stop's camera is the tour's. */
  readonly showing: boolean;
}

/**
 * The campus tour: its card, its stops and the camera that goes from one to the next. Loaded the first
 * time the tour is wanted, with its stops, so it doesn't slow the map's first load.
 */
export function setUpTour({
  map, findPlace, mapTools, tourOpen, titlePanel, compact, showActions, prefersReducedMotion,
}: TourContext): CampusTour {
  const tour = document.querySelector<HTMLElement>('#campus-tour')!;
  const tourTitle = document.querySelector<HTMLElement>('#tour-title')!;
  const tourDescription = document.querySelector<HTMLElement>('#tour-description')!;
  const tourPosition = document.querySelector<HTMLElement>('#tour-position')!;
  const tourStops = tourData.map((stop) => ({ ...stop, place: findPlace(stop.placeId)! }));
  const requestedStop = Number(new URLSearchParams(location.search).get('tour') || 1);
  let tourIndex = Number.isInteger(requestedStop) && requestedStop >= 1 && requestedStop <= tourStops.length ? requestedStop - 1 : 0;
  let tourPlaying = false;
  // From showing a stop until the tour is stopped: the stop's camera is the tour's.
  let tourShowing = false;
  let tourTimer = 0;
  let tourRotation = 0;
  let cancelTourMove: (() => void) | undefined;
  /** On a phone the card spans the width. It sits just above the map's credit, which must stay in view. */
  function placeTourCard(): void {
    if (tour.hidden) return;
    tour.style.removeProperty('--tour-bottom');
    const credit = map.getContainer().querySelector('.maplibregl-ctrl-attrib')?.getBoundingClientRect();
    const card = tour.getBoundingClientRect();
    if (!credit?.width || credit.right <= card.left || credit.left >= card.right) return;
    const bottom = Math.ceil(document.documentElement.clientHeight - credit.top + 8);
    if (bottom > parseFloat(getComputedStyle(tour).bottom)) tour.style.setProperty('--tour-bottom', `${bottom}px`);
  }
  // A description cut short by a low screen scrolls. Keyboard users can then reach it to scroll it too.
  new ResizeObserver(() => {
    if (tourDescription.scrollHeight > tourDescription.clientHeight) tourDescription.tabIndex = 0;
    else tourDescription.removeAttribute('tabindex');
  }).observe(tourDescription);
  // The credit grows when the background map or the satellite pictures add their own.
  new ResizeObserver(placeTourCard).observe(map.getContainer().querySelector('.maplibregl-ctrl-bottom-right')!);
  window.addEventListener('resize', placeTourCard);
  /** Where the stop goes: the middle of the map that the title card, Categories and the tour card leave free. */
  function tourOffset(): [number, number] {
    const container = map.getContainer();
    const box = container.getBoundingClientRect();
    const size = { width: container.clientWidth, height: container.clientHeight };
    const covers = [mapTools, document.querySelector<HTMLElement>('body > .legend-card'), tour]
      .filter((element): element is HTMLElement => !!element && !element.hidden)
      .map((element) => element.getBoundingClientRect())
      .map((r) => ({ left: r.left - box.left, top: r.top - box.top, right: r.right - box.left, bottom: r.bottom - box.top }));
    return freeAreaOffset(freeArea(covers, size), size);
  }
  // A notice in the title card or a longer description changes the free area: keep the stop in its middle.
  let reframeAfterMove = false;
  function reframeTourStop(): void {
    if (!tourShowing) return;
    // A move already under way was aimed with the old free area. Aim again once it ends.
    if (map.isMoving()) {
      if (!reframeAfterMove) {
        reframeAfterMove = true;
        map.once('moveend', () => {
          reframeAfterMove = false;
          reframeTourStop();
        });
      }
      return;
    }
    map.easeTo({ center: tourStops[tourIndex]!.place.geometry.coordinates, offset: tourOffset(), duration: prefersReducedMotion() ? 0 : 300 });
  }
  const tourCovers = new ResizeObserver(reframeTourStop);
  tourCovers.observe(mapTools);
  tourCovers.observe(tour);
  /** "Stop 2 of 8", for the stop that's on now. */
  function sayPosition(key: 'tourAt' | 'tourPausedAt' | 'tourStoppedAt'): void {
    const stop = tourIndex + 1;
    say(tourPosition, (text) => text[key](stop, tourStops.length));
  }
  function showTourStop(animate = true): void {
    const stop = tourStops[tourIndex]!;
    say(tourTitle, (text) => (text.lang === 'hi' ? stop.title_hi : stop.title));
    say(tourDescription, (text) => (text.lang === 'hi' ? stop.description_hi : stop.description));
    tourDescription.scrollTop = 0;
    sayPosition('tourAt');
    placeTourCard();
    const legendCard = document.querySelector<HTMLElement>('body > .legend-card');
    if (legendCard) tourCovers.observe(legendCard);
    tourShowing = true;
    const center = stop.place.geometry.coordinates;
    const camera = { center, zoom: stop.camera.zoom, bearing: stop.camera.bearing, pitch: stop.camera.pitch, offset: tourOffset() };
    cancelTourMove?.();
    cancelTourMove = moveMap(map, camera, !animate || prefersReducedMotion(), () => {
      if (tourPlaying) {
        if (!prefersReducedMotion()) {
          // Turn around the stop, not the middle of the map, so it stays in the free area.
          tourRotation = window.setInterval(() => map.easeTo({
            center, offset: tourOffset(), bearing: (map.getBearing() + 3) % 360, duration: 1000, easing: (t) => t,
          }), 1000);
        }
        tourTimer = window.setTimeout(() => nextTourStop(1), 8000);
      }
    });
  }
  function stopTour(): void {
    tourPlaying = false;
    tourShowing = false;
    window.clearTimeout(tourTimer);
    window.clearInterval(tourRotation);
    cancelTourMove?.();
    map.stop();
    sayPosition('tourStoppedAt');
  }
  function pauseTour(): void {
    tourPlaying = false;
    window.clearTimeout(tourTimer);
    window.clearInterval(tourRotation);
    cancelTourMove?.();
    map.stop();
    sayPosition('tourPausedAt');
  }
  function playTour(): void {
    window.clearTimeout(tourTimer);
    window.clearInterval(tourRotation);
    tourPlaying = true;
    showTourStop();
  }
  function nextTourStop(delta: number): void {
    window.clearTimeout(tourTimer);
    window.clearInterval(tourRotation);
    tourIndex = (tourIndex + delta + tourStops.length) % tourStops.length;
    showTourStop();
  }
  document.querySelector('#tour-play')!.addEventListener('click', () => {
    playTour();
  });
  document.querySelector('#tour-pause')!.addEventListener('click', pauseTour);
  document.querySelector('#tour-stop')!.addEventListener('click', (event) => {
    stopTour();
    tour.hidden = true;
    tourOpen.setAttribute('aria-expanded', 'false');
    // The focus was on the card that just closed. Keyboard users go back to the button that opened it,
    // even when it is in the More menu on a phone. A tap there doesn't reopen the menu.
    if ((event as MouseEvent).detail === 0) showActions(true);
    if (tourOpen.getClientRects().length) tourOpen.focus({ preventScroll: true });
  });
  document.querySelector('#tour-next')!.addEventListener('click', () => nextTourStop(1));
  document.querySelector('#tour-previous')!.addEventListener('click', () => nextTourStop(-1));

  return {
    toggle() {
      tour.hidden = !tour.hidden;
      tourOpen.setAttribute('aria-expanded', String(!tour.hidden));
      if (tour.hidden) return stopTour();
      // On a phone the open More menu would leave the stop little room. It closes, as for a chosen place,
      // and the focus goes to the tour instead of the hidden button.
      if (compact.matches && !titlePanel.hidden) {
        showActions(false);
        document.querySelector<HTMLButtonElement>('#tour-pause')!.focus({ preventScroll: true });
      }
      playTour();
    },
    startFromLink() {
      tour.hidden = false;
      tourPlaying = true;
      tourOpen.setAttribute('aria-expanded', 'true');
      showTourStop();
    },
    cancel() {
      if (!tour.hidden) stopTour();
    },
    get showing() {
      return tourShowing;
    },
  };
}
