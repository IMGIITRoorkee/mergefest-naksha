export type GlobalEscapeAction =
  | 'none'
  | 'close-list'
  | 'close-popup'
  | 'clear-search-highlight'
  | 'remove-pin';

export type FallbackEscapeAction =
  | 'none'
  | 'cancel-drop-pin'
  | 'remove-pin'
  | 'clear-search-highlight';

export interface FallbackEscapeState {
  key: string;
  defaultPrevented: boolean;
  isComposing: boolean;
  inSearchBox: boolean;
  inPlaceEditor: boolean;
  inEditable: boolean;
  dialogOpen: boolean;
  droppingPin: boolean;
  pinOpen: boolean;
  searchHighlightOpen: boolean;
}

export interface GlobalEscapeState {
  key: string;
  defaultPrevented: boolean;
  isComposing: boolean;
  inSearchBox: boolean;
  inPlaceEditor: boolean;
  inEditable: boolean;
  otherDialogOpen: boolean;
  listDialogOpen: boolean;
  mapVisible: boolean;
  popupOpen: boolean;
  searchHighlightOpen: boolean;
  pinOpen: boolean;
}

/** Editable controls where pressing Escape should not dismiss map overlays. */
export const ESCAPE_EDITABLE_SELECTOR =
  'input, textarea, select, [contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"]';

/**
 * Decides what a document-level Escape key press should close so one press
 * undoes at most one thing and never fires while typing in search or the editor.
 */
export function resolveGlobalEscape(state: GlobalEscapeState): GlobalEscapeAction {
  if (state.key !== 'Escape' || state.defaultPrevented || state.isComposing) {
    return 'none';
  }
  if (state.otherDialogOpen || state.inPlaceEditor) {
    return 'none';
  }
  if (state.inEditable && !state.inSearchBox) {
    return 'none';
  }
  if (state.inSearchBox) {
    if (state.mapVisible && !state.popupOpen && !state.listDialogOpen && state.searchHighlightOpen) {
      return 'clear-search-highlight';
    }
    return 'none';
  }
  if (state.listDialogOpen) {
    return 'close-list';
  }
  if (!state.mapVisible) {
    return 'none';
  }
  if (state.popupOpen) {
    return 'close-popup';
  }
  if (state.searchHighlightOpen) {
    return 'clear-search-highlight';
  }
  if (state.pinOpen) {
    return 'remove-pin';
  }
  return 'none';
}

/**
 * Decides what a document-level Escape key press should close in the 2D fallback
 * view so one press undoes at most one thing and never fires while typing.
 */
export function resolveFallbackEscape(state: FallbackEscapeState): FallbackEscapeAction {
  if (state.key !== 'Escape' || state.defaultPrevented || state.isComposing) {
    return 'none';
  }
  if (state.dialogOpen || state.inPlaceEditor) {
    return 'none';
  }
  if (state.inEditable && !state.inSearchBox) {
    return 'none';
  }
  if (state.inSearchBox) {
    return !state.droppingPin && !state.pinOpen && state.searchHighlightOpen
      ? 'clear-search-highlight'
      : 'none';
  }
  if (state.droppingPin) {
    return 'cancel-drop-pin';
  }
  if (state.pinOpen) {
    return 'remove-pin';
  }
  if (state.searchHighlightOpen) {
    return 'clear-search-highlight';
  }
  return 'none';
}

/** True when a keyboard event originated inside an element matching `selector`. */
export function eventInside(
  event: Pick<KeyboardEvent, 'target' | 'composedPath'>,
  selector: string,
): boolean {
  if (event.composedPath().some((node) => node instanceof Element && node.matches(selector))) {
    return true;
  }
  return event.target instanceof Element && event.target.closest(selector) !== null;
}

/** True when a keyboard event originated inside an editable control. */
export function isEditableEscapeTarget(
  event: Pick<KeyboardEvent, 'target' | 'composedPath'>,
): boolean {
  return eventInside(event, ESCAPE_EDITABLE_SELECTOR);
}
