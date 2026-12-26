import { Marker, type Map as MapLibreMap, type MapMouseEvent } from 'maplibre-gl';
import type { LngLat } from './campus.ts';
import { CATEGORIES } from './categories.ts';
import { draftStorageKey, nearbyPlaces, newDraft, openDrafts, reviewPlace, sameDraft, type PlaceDraft } from './place-draft.ts';
import { nameToId, type Place } from './places.ts';
import markup from './place-editor.html?raw';
import './place-editor.css';

export function openPlaceEditor(
  map: MapLibreMap, places: Place[], onClose: () => void, initialPlaceId?: string,
): void {
  const editor = document.createElement('aside');
  editor.id = 'place-editor';
  editor.setAttribute('aria-label', 'Place editor');
  editor.innerHTML = markup;
  document.body.append(editor);
  map.resize();

  const get = <T extends HTMLElement = HTMLElement>(selector: string) => editor.querySelector<T>(selector)!;
  const form = get<HTMLFormElement>('form');
  const review = get('#review');
  const saved = get('#saved');
  const conflictPanel = get('#draft-conflict');
  const conflictMessage = get('#draft-conflict-message');
  const savedVersion = get('#saved-version');
  const keepMine = get<HTMLButtonElement>('#keep-mine');
  const useSaved = get<HTMLButtonElement>('#use-saved');
  const original = get<HTMLSelectElement>('#original');
  const name = get<HTMLInputElement>('#name');
  const nameHi = get<HTMLInputElement>('#name_hi');
  const id = get<HTMLInputElement>('#id');
  const category = get<HTMLSelectElement>('#category');
  const aliases = get<HTMLInputElement>('#aliases');
  const openingHours = get<HTMLInputElement>('#opening_hours');
  const source = get<HTMLSelectElement>('#source');
  const osm = get<HTMLInputElement>('#osm');
  const confirmed = get<HTMLInputElement>('#confirmed');
  const centre = get('#pin');
  const toggle = get('#toggle-sheet');
  const marker = new Marker({ draggable: true, color: '#cf4626' });
  let pin: LngLat | null = null;
  let automaticId = true;
  let selected = '';
  let baseline: PlaceDraft | undefined;
  let queuedDraft: PlaceDraft | undefined;
  let saving: Promise<void> | undefined;
  let conflict: { saved: PlaceDraft | undefined; discard: boolean } | undefined;

  for (const { properties: p } of places) get('optgroup').append(new Option(p.name, p.id));
  for (const [key, info] of Object.entries(CATEGORIES)) category.add(new Option(info.label, key));

  function draft(): PlaceDraft {
    return {
      original: selected, name: name.value, name_hi: nameHi.value, id: id.value, category: category.value,
      aliases: aliases.value, opening_hours: openingHours.value,
      source: source.value, osm: osm.value, confirmed: confirmed.checked, pin,
    };
  }

  const drafts = openDrafts(places);

  function report(message: string): void {
    saved.textContent = drafts.available ? message : 'Storage unavailable. Keep this editor open.';
  }

  function select(originalId: string): void {
    drafts.refresh();
    selected = originalId;
    baseline = drafts.baseline(originalId);
    const restored = drafts.get(originalId);
    load(restored ?? newDraft(places.find(p => p.properties.id === originalId)));
    report(restored ? 'Draft restored' : '');
  }

  function showErrors(errors: Partial<Record<keyof PlaceDraft, string>>): void {
    for (const field of [original, centre, name, nameHi, category, id, aliases, openingHours, source, osm, confirmed]) {
      const message = errors[field.id as keyof PlaceDraft];
      const errorId = 'error-' + field.id;
      editor.querySelector('#' + errorId)?.remove();
      field.removeAttribute('aria-invalid');
      field.removeAttribute('aria-errormessage');
      if (message) {
        const error = document.createElement('span');
        error.className = 'field-error';
        error.id = errorId;
        error.textContent = message;
        field.setAttribute('aria-invalid', 'true');
        field.setAttribute('aria-errormessage', errorId);
        (field.closest('label') ?? field).after(error);
      }
    }
  }

  function expand(expanded: boolean): void {
    editor.classList.toggle('collapsed', !expanded);
    toggle.setAttribute('aria-expanded', String(expanded));
    toggle.textContent = expanded ? 'Hide form' : 'Show form';
    map.resize();
    if (pin && expanded) map.setCenter(pin);
  }
  toggle.onclick = () => expand(editor.classList.contains('collapsed'));

  function showForm(): void {
    review.hidden = true;
    form.hidden = false;
    marker.setDraggable(true);
    get('#editor-content').scrollTop = 0;
  }

  function position(point: LngLat | null): void {
    pin = point;
    if (pin) {
      marker.setLngLat(pin);
      if (!marker.getElement().isConnected) marker.addTo(map);
    } else marker.remove();
    get('#position').textContent = pin ? `${pin[1].toFixed(6)}° N, ${pin[0].toFixed(6)}° E` : 'Tap the map to drop a pin';
    const nearby = nearbyPlaces(draft(), places);
    get('#nearby').textContent = nearby.length ? 'Within 100 m: ' + nearby.map(p => p.properties.name).join(', ') : '';
  }

  function load(d: PlaceDraft): void {
    showForm();
    showErrors({});
    original.value = d.original;
    get('h2').textContent = d.original ? 'Correct a place' : 'Add a place';
    name.value = d.name;
    nameHi.value = d.name_hi;
    id.value = d.id;
    id.readOnly = !!d.original;
    automaticId = !d.original && d.id === nameToId(d.name);
    category.value = d.category;
    aliases.value = d.aliases;
    openingHours.value = d.opening_hours;
    source.value = d.source;
    osm.value = d.osm;
    get('#osm-field').hidden = source.value !== 'osm' && !osm.value;
    confirmed.checked = d.confirmed;
    position(d.pin);
    if (pin) map.jumpTo({ center: pin, zoom: Math.max(map.getZoom(), 17) });
  }

  function showConflict(current: PlaceDraft | undefined, discard = false): void {
    const first = !conflict;
    conflict = { saved: current, discard };
    conflictPanel.hidden = false;
    conflictMessage.textContent = current ? 'Another tab saved a different version of this draft.'
      : 'Another tab discarded this draft.';
    savedVersion.textContent = current ? [
      current.name || 'Unnamed place', current.name_hi, !current.original && current.id,
      CATEGORIES[current.category as keyof typeof CATEGORIES]?.label,
      current.aliases && `Nicknames: ${current.aliases}`,
      current.opening_hours && `Hours: ${current.opening_hours}`,
      current.pin ? `${current.pin[1].toFixed(6)}° N, ${current.pin[0].toFixed(6)}° E` : 'No pin',
      current.source === 'visit' ? 'Personal visit' : current.source === 'osm' ? 'OpenStreetMap' : 'No source',
      current.osm, current.confirmed && 'Source confirmed',
    ].filter(Boolean).join(' · ') : '';
    keepMine.textContent = discard ? 'Discard anyway' : 'Keep mine';
    useSaved.textContent = current ? 'Use saved version' : 'Keep discarded';
    form.inert = review.inert = get('#discard').inert = true;
    marker.setDraggable(false);
    report('');
    if (first) {
      expand(true);
      keepMine.focus();
    }
  }

  function clearConflict(): void {
    conflict = undefined;
    conflictPanel.hidden = true;
    form.inert = review.inert = get('#discard').inert = false;
    marker.setDraggable(!form.hidden);
  }

  async function saveChanges(): Promise<void> {
    while (queuedDraft) {
      const pending = queuedDraft;
      queuedDraft = undefined;
      const result = await drafts.save(pending, baseline);
      if (result.status === 'conflict') {
        queuedDraft = undefined;
        showConflict(result.saved);
      } else {
        if (result.status === 'saved') baseline = pending;
        report('Saved on this device');
      }
    }
    saving = undefined;
  }

  function changed(): void {
    if (form.inert) return;
    if (editor.querySelector('[aria-invalid]')) showErrors(reviewPlace(draft(), places).errors);
    queuedDraft = draft();
    saving ??= saveChanges();
  }
  form.oninput = event => {
    if (event.target === original) {
      const next = original.value;
      original.value = selected;
      if (saving) {
        void saving.then(() => { if (!conflict && editor.isConnected) select(next); });
      } else select(next);
      return;
    } else if (event.target === name && automaticId) {
      id.value = nameToId(name.value);
    } else if (event.target === id) {
      automaticId = !id.value || id.value === nameToId(name.value);
    } else if (event.target === source) {
      confirmed.checked = false;
      get('#osm-field').hidden = source.value !== 'osm' && !osm.value;
    }
    changed();
  };

  function drop(point: LngLat): void {
    if (form.inert) return;
    if (pin && pin[0] === point[0] && pin[1] === point[1]) return;
    position(point);
    changed();
  }
  function clickMap(event: MapMouseEvent): void {
    if (!form.hidden && !marker.getElement().contains(event.originalEvent.target as Node)) drop(event.lngLat.toArray());
  }
  map.on('click', clickMap);
  marker.on('dragend', () => drop(marker.getLngLat().toArray()));
  centre.onclick = () => drop(map.getCenter().toArray());
  centre.onkeydown = event => {
    const steps: Record<string, LngLat> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
    const step = steps[event.key];
    if (!step) return;
    event.preventDefault();
    const [x, y] = pin ?? map.getCenter().toArray();
    const degrees = (event.shiftKey ? 0.5 : 5) / 111320;
    drop([x + step[0] * degrees / Math.cos(y * Math.PI / 180), y + step[1] * degrees]);
    if (pin && !map.getBounds().contains(pin)) map.setCenter(pin);
  };

  const fallback = get<HTMLTextAreaElement>('textarea');
  const status = get('#review [role=status]');
  async function copy(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      fallback.hidden = true;
      status.textContent = 'Copied to clipboard.';
    } catch {
      fallback.value = text;
      fallback.hidden = false;
      fallback.select();
      status.textContent = 'Copy the selected text manually.';
    }
  }

  form.onsubmit = async event => {
    event.preventDefault();
    await saving;
    if (conflict || !editor.isConnected) return;
    const { errors, result } = reviewPlace(draft(), places);
    showErrors(errors);
    if (!result) {
      get('[aria-invalid]').focus();
      return;
    }
    form.hidden = true;
    review.hidden = false;
    marker.setDraggable(false);
    if (pin) map.setCenter(pin);
    get('#details').textContent = result.details;
    get('#instruction').textContent = result.instruction;
    get<HTMLAnchorElement>('a').href = result.url;
    get('#copy-entry').onclick = () => copy(result.snippet);
    get('#copy-request').onclick = () => copy(result.details);
    get('#download').onclick = () => {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([result.file], { type: 'application/geo+json' }));
      link.download = 'places.geojson';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    };
    status.textContent = '';
    fallback.hidden = true;
    get('#editor-content').scrollTop = 0;
    get('h3').focus();
  };
  get('#edit').onclick = () => {
    showForm();
    name.focus();
  };
  async function discard(expected: PlaceDraft | undefined): Promise<void> {
    form.inert = review.inert = get('#discard').inert = true;
    marker.setDraggable(false);
    const result = await drafts.discard(selected, expected);
    if (!editor.isConnected) return;
    if (result.status === 'conflict') {
      showConflict(result.saved, true);
      return;
    }
    clearConflict();
    select(selected);
    report('Draft discarded');
    original.focus();
  }
  get('#discard').onclick = async () => {
    await saving;
    if (conflict || form.inert || !editor.isConnected) return;
    saving = discard(baseline);
    await saving;
    saving = undefined;
  };
  keepMine.onclick = async () => {
    if (!conflict || keepMine.disabled) return;
    const { saved: current, discard: discarding } = conflict;
    keepMine.disabled = useSaved.disabled = true;
    try {
      if (discarding) {
        await discard(current);
      } else {
        const pending = draft();
        const result = await drafts.save(pending, current);
        if (!editor.isConnected) return;
        if (result.status === 'conflict') {
          showConflict(result.saved);
          return;
        }
        baseline = result.status === 'saved' ? pending : current;
        clearConflict();
        report('Saved on this device');
        name.focus();
      }
    } finally {
      keepMine.disabled = useSaved.disabled = false;
      if (conflict && editor.isConnected) keepMine.focus();
    }
  };
  useSaved.onclick = () => {
    if (!conflict || !drafts.refresh()) {
      report('');
      return;
    }
    const current = drafts.saved(selected);
    if (!sameDraft(current, conflict.saved)) {
      showConflict(current, conflict.discard);
      return;
    }
    drafts.clearUnsaved(selected);
    clearConflict();
    select(selected);
    name.focus();
  };

  function syncDrafts(event: StorageEvent): void {
    if ((event.key !== draftStorageKey && event.key !== null) || event.storageArea !== localStorage) return;
    if (!drafts.refresh()) {
      report('');
      return;
    }
    const current = drafts.saved(selected);
    if (conflict) showConflict(current, conflict.discard);
    else if (!saving && !sameDraft(baseline, current)) report('Draft changed in another tab');
  }

  async function close(): Promise<void> {
    await saving;
    if (keepMine.disabled) return;
    if (!editor.isConnected) return;
    document.removeEventListener('keydown', escape);
    window.removeEventListener('storage', syncDrafts);
    map.off('click', clickMap);
    marker.remove();
    editor.remove();
    map.resize();
    onClose();
  }
  function escape(event: KeyboardEvent): void {
    if (editor.inert || event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
    if (event.target instanceof Element && event.target.matches('input, select, textarea')) return;
    void close();
  }
  get('#close-editor').onclick = close;
  document.addEventListener('keydown', escape);
  window.addEventListener('storage', syncDrafts);
  const startId = initialPlaceId && places.some(p => p.properties.id === initialPlaceId)
    ? initialPlaceId
    : drafts.latest?.original ?? '';
  select(startId);
  void drafts.ready.then(() => { if (!drafts.available && editor.isConnected) report(''); });
  original.focus();
}
