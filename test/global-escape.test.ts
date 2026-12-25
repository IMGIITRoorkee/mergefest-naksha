import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ESCAPE_EDITABLE_SELECTOR,
  eventInside,
  isEditableEscapeTarget,
  resolveFallbackEscape,
  resolveGlobalEscape,
  type FallbackEscapeState,
  type GlobalEscapeState,
} from '../src/global-escape.ts';

function escapeState(overrides: Partial<GlobalEscapeState> = {}): GlobalEscapeState {
  return {
    key: 'Escape',
    defaultPrevented: false,
    isComposing: false,
    inSearchBox: false,
    inPlaceEditor: false,
    inEditable: false,
    otherDialogOpen: false,
    listDialogOpen: false,
    mapVisible: true,
    popupOpen: false,
    searchHighlightOpen: false,
    pinOpen: false,
    ...overrides,
  };
}

test('does nothing when nothing is open or for non-Escape keys', () => {
  assert.equal(resolveGlobalEscape(escapeState()), 'none');
  assert.equal(resolveGlobalEscape(escapeState({ key: 'Enter', popupOpen: true })), 'none');
  assert.equal(resolveGlobalEscape(escapeState({ defaultPrevented: true, popupOpen: true })), 'none');
  assert.equal(resolveGlobalEscape(escapeState({ isComposing: true, popupOpen: true })), 'none');
});

test('closes an open popup from anywhere on the map or page', () => {
  assert.equal(resolveGlobalEscape(escapeState({ popupOpen: true })), 'close-popup');
  assert.equal(
    resolveGlobalEscape(escapeState({ popupOpen: true, searchHighlightOpen: true, pinOpen: true })),
    'close-popup',
  );
});

test('closes the list of places before an underlying popup', () => {
  assert.equal(resolveGlobalEscape(escapeState({ listDialogOpen: true })), 'close-list');
  assert.equal(
    resolveGlobalEscape(escapeState({ listDialogOpen: true, popupOpen: true })),
    'close-list',
  );
  assert.equal(
    resolveGlobalEscape(escapeState({ listDialogOpen: true, mapVisible: false })),
    'close-list',
  );
});

test('does not fire while typing in the search box, place editor, or editable fields', () => {
  assert.equal(
    resolveGlobalEscape(escapeState({ inSearchBox: true, inEditable: true, popupOpen: true })),
    'none',
  );
  assert.equal(
    resolveGlobalEscape(escapeState({ inSearchBox: true, inEditable: true, listDialogOpen: true })),
    'none',
  );
  assert.equal(
    resolveGlobalEscape(escapeState({ inSearchBox: true, inEditable: true, pinOpen: true })),
    'none',
  );
  assert.equal(
    resolveGlobalEscape(escapeState({ inPlaceEditor: true, popupOpen: true, pinOpen: true })),
    'none',
  );
  assert.equal(
    resolveGlobalEscape(escapeState({ inPlaceEditor: true, inEditable: true, popupOpen: true })),
    'none',
  );
  assert.equal(
    resolveGlobalEscape(escapeState({ inEditable: true, popupOpen: true, searchHighlightOpen: true })),
    'none',
  );
});

test('preserves clearing "Show all" from the search box when no popup or list is open', () => {
  assert.equal(
    resolveGlobalEscape(escapeState({ inSearchBox: true, inEditable: true, searchHighlightOpen: true })),
    'clear-search-highlight',
  );
  assert.equal(
    resolveGlobalEscape(escapeState({ inSearchBox: true, inEditable: true, searchHighlightOpen: true, popupOpen: true })),
    'none',
  );
});

test('preserves precedence of search highlight before dropped pin, and ignores map overlays when hidden', () => {
  assert.equal(
    resolveGlobalEscape(escapeState({ searchHighlightOpen: true, pinOpen: true })),
    'clear-search-highlight',
  );
  assert.equal(resolveGlobalEscape(escapeState({ pinOpen: true })), 'remove-pin');
  assert.equal(
    resolveGlobalEscape(escapeState({ mapVisible: false, popupOpen: true, searchHighlightOpen: true, pinOpen: true })),
    'none',
  );
});

test('defers to other open modal dialogs', () => {
  assert.equal(
    resolveGlobalEscape(escapeState({ otherDialogOpen: true, popupOpen: true, listDialogOpen: true })),
    'none',
  );
});

test('detects targets inside editable controls and the place editor via composedPath or closest', () => {
  const prevElement = globalThis.Element;
  class FakeElement {
    private readonly selectorMatch: Set<string>;
    private readonly closestMatch: Set<string>;

    constructor(selectorMatch: string[] = [], closestMatch: string[] = []) {
      this.selectorMatch = new Set(selectorMatch);
      this.closestMatch = new Set(closestMatch);
    }

    matches(selector: string): boolean {
      return this.selectorMatch.has(selector);
    }

    closest(selector: string): FakeElement | null {
      return this.closestMatch.has(selector) ? this : null;
    }
  }

  globalThis.Element = FakeElement as unknown as typeof Element;
  try {
    const editable = new FakeElement([ESCAPE_EDITABLE_SELECTOR]) as unknown as EventTarget;
    const editorChild = new FakeElement([], ['#place-editor']) as unknown as EventTarget;
    const canvas = new FakeElement() as unknown as EventTarget;

    assert.equal(
      isEditableEscapeTarget({ target: editable, composedPath: () => [editable] }),
      true,
    );
    assert.equal(
      eventInside({ target: editorChild, composedPath: () => [editorChild] }, '#place-editor'),
      true,
    );
    assert.equal(
      isEditableEscapeTarget({ target: canvas, composedPath: () => [canvas] }),
      false,
    );
  } finally {
    globalThis.Element = prevElement;
  }
});

function fallbackEscapeState(overrides: Partial<FallbackEscapeState> = {}): FallbackEscapeState {
  return {
    key: 'Escape',
    defaultPrevented: false,
    isComposing: false,
    inSearchBox: false,
    inPlaceEditor: false,
    inEditable: false,
    dialogOpen: false,
    droppingPin: false,
    pinOpen: false,
    searchHighlightOpen: false,
    ...overrides,
  };
}

test('fallback Escape ignores non-Escape, prevented, composing, dialogs, editor, and other editable fields', () => {
  assert.equal(resolveFallbackEscape(fallbackEscapeState()), 'none');
  assert.equal(resolveFallbackEscape(fallbackEscapeState({ key: 'Enter', searchHighlightOpen: true })), 'none');
  assert.equal(resolveFallbackEscape(fallbackEscapeState({ defaultPrevented: true, searchHighlightOpen: true })), 'none');
  assert.equal(resolveFallbackEscape(fallbackEscapeState({ isComposing: true, searchHighlightOpen: true })), 'none');
  assert.equal(resolveFallbackEscape(fallbackEscapeState({ dialogOpen: true, droppingPin: true, pinOpen: true, searchHighlightOpen: true })), 'none');
  assert.equal(resolveFallbackEscape(fallbackEscapeState({ inPlaceEditor: true, droppingPin: true, pinOpen: true, searchHighlightOpen: true })), 'none');
  assert.equal(resolveFallbackEscape(fallbackEscapeState({ inEditable: true, droppingPin: true, pinOpen: true, searchHighlightOpen: true })), 'none');
});

test('fallback Escape follows one-undo priority: drop mode, dropped pin, then search highlight', () => {
  assert.equal(
    resolveFallbackEscape(fallbackEscapeState({ droppingPin: true, pinOpen: true, searchHighlightOpen: true })),
    'cancel-drop-pin',
  );
  assert.equal(
    resolveFallbackEscape(fallbackEscapeState({ pinOpen: true, searchHighlightOpen: true })),
    'remove-pin',
  );
  assert.equal(
    resolveFallbackEscape(fallbackEscapeState({ searchHighlightOpen: true })),
    'clear-search-highlight',
  );
});

test('fallback Escape from the search box clears search highlight only when drop mode and pin are inactive', () => {
  assert.equal(
    resolveFallbackEscape(fallbackEscapeState({ inSearchBox: true, inEditable: true, searchHighlightOpen: true })),
    'clear-search-highlight',
  );
  assert.equal(
    resolveFallbackEscape(fallbackEscapeState({ inSearchBox: true, inEditable: true, droppingPin: true, searchHighlightOpen: true })),
    'none',
  );
  assert.equal(
    resolveFallbackEscape(fallbackEscapeState({ inSearchBox: true, inEditable: true, pinOpen: true, searchHighlightOpen: true })),
    'none',
  );
});
