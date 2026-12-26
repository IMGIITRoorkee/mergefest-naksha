import type { Place } from './places.ts';
import { listShareUrl } from './list-link.ts';
import { exportSavedBackup, formatBackupFilename, importSavedBackup, MAX_BACKUP_BYTES, type BackupResolvers, type NamedPlaceList, type NamedPlaceLists, type SavedPlaces } from './saved-places.ts';
import { createLinkControl } from './share-place.ts';
import { put, say } from './text.ts';

/** A field for a name. `saveName` returns a message when the name can't be used. */
export function nameForm(
  name: string,
  saveName: (name: string) => string | undefined,
  close: () => void,
  text = { label: 'List name', save: name ? 'Save name' : 'Create list' },
): HTMLFormElement {
  const form = document.createElement('form');
  form.className = 'list-name-form';
  const label = document.createElement('label');
  label.textContent = text.label;
  const input = document.createElement('input');
  input.type = 'text';
  input.value = name;
  label.append(input);
  const error = document.createElement('p');
  error.setAttribute('role', 'alert');
  const save = document.createElement('button');
  save.type = 'submit';
  save.textContent = text.save;
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.textContent = 'Cancel';
  cancel.addEventListener('click', close);
  form.append(label, error, save, cancel);

  input.addEventListener('input', () => {
    input.removeAttribute('aria-invalid');
    error.textContent = '';
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const message = saveName(input.value);
    if (message) {
      input.setAttribute('aria-invalid', 'true');
      error.textContent = message;
      input.focus();
    }
  });
  return form;
}

export function setUpListPicker(dialog: HTMLDialogElement, lists: NamedPlaceLists) {
  const title = dialog.querySelector('h2')!;
  const body = dialog.querySelector<HTMLElement>('.place-list-body')!;
  const choices = body.querySelector<HTMLElement>('.list-choices')!;
  const newList = body.querySelector<HTMLButtonElement>('button')!;
  let trigger: HTMLButtonElement | undefined;
  let placeId: string;
  let form: HTMLFormElement | undefined;

  function renderChoices(focusId?: string): void {
    let focus: HTMLInputElement | undefined;
    choices.replaceChildren(...lists.all().map((list) => {
      const label = document.createElement('label');
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = list.placeIds.includes(placeId);
      checkbox.addEventListener('change', () => lists.setMembership(list.id, placeId, checkbox.checked));
      label.append(checkbox, list.name);
      if (list.id === focusId) focus = checkbox;
      return label;
    }));
    focus?.focus();
  }

  function clearForm(): void {
    form?.remove();
    form = undefined;
    newList.hidden = false;
  }

  newList.addEventListener('click', () => {
    form = nameForm('', (name) => {
      const result = lists.create(name);
      if ('error' in result) return result.error;
      clearForm();
      renderChoices(result.list.id);
    }, () => {
      clearForm();
      newList.focus();
    });
    newList.after(form);
    newList.hidden = true;
    form.querySelector('input')!.focus();
  });
  dialog.querySelector('.place-list-close')!.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    if (!dialog.open) trigger?.focus({ preventScroll: true });
  });

  return (place: Place): HTMLButtonElement => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'place-share-button add-to-list';
    say(button, (text) => text.addToList);
    button.setAttribute('aria-haspopup', 'dialog');
    button.addEventListener('click', () => {
      trigger = button;
      placeId = place.properties.id;
      clearForm();
      renderChoices();
      dialog.showModal();
      body.scrollTop = 0;
      title.focus();
    });
    return button;
  };
}

/** Shows a whole list on the map, while there is a map to show it on. */
export interface ShowListOnMap {
  available(): boolean;
  show(list: NamedPlaceList): void;
}

/** Rebuild on opening the dialog, so changes made in the picker are visible. */
export function setUpMyLists(
  section: HTMLElement,
  lists: NamedPlaceLists,
  places: readonly Place[],
  choose: (place: Place) => void,
  getPlaceName: (place: Place) => string,
  showOnMap: ShowListOnMap,
  printList: (list: NamedPlaceList, opener: HTMLButtonElement) => void,
  backup?: { saved: SavedPlaces | undefined; resolve: ((id: string) => string | undefined) | BackupResolvers; onImported?: () => void },
): () => void {
  const heading = document.createElement('h3');
  heading.textContent = 'My lists';
  heading.tabIndex = -1;
  const content = document.createElement('div');
  content.className = 'my-lists';
  section.append(heading, content);

  let syncExportButton: (() => void) | undefined;
  if (backup) {
    const backupRow = document.createElement('div');
    backupRow.className = 'my-lists-backup';
    const exportButton = document.createElement('button');
    exportButton.type = 'button';
    exportButton.textContent = 'Export lists';
    const importButton = document.createElement('button');
    importButton.type = 'button';
    importButton.textContent = 'Import lists';
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = '.json,application/json';
    fileInput.hidden = true;
    const status = document.createElement('p');
    status.className = 'my-lists-backup-status';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');

    const setStatus = (text: string, isError = false) => {
      status.textContent = text;
      status.setAttribute('role', isError ? 'alert' : 'status');
    };

    syncExportButton = () => {
      const empty = (backup.saved?.list().starred.length ?? 0) === 0 && lists.all().length === 0;
      exportButton.disabled = empty;
      exportButton.title = empty ? 'Star a place or create a list first to export a backup.' : '';
    };

    exportButton.addEventListener('click', () => {
      const payload = exportSavedBackup(backup.saved, lists);
      const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = formatBackupFilename();
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus(`Exported ${payload.lists.length} ${payload.lists.length === 1 ? 'list' : 'lists'} and ${payload.starred.length} starred ${payload.starred.length === 1 ? 'place' : 'places'}.`);
    });

    importButton.addEventListener('click', () => {
      fileInput.value = '';
      fileInput.click();
    });

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      if (file.size > MAX_BACKUP_BYTES) {
        setStatus('This backup file is too large.', true);
        return;
      }
      try {
        const result = importSavedBackup(await file.text(), backup.resolve, backup.saved, lists);
        if (!result.ok) {
          setStatus(result.error, true);
          return;
        }
        renderLists();
        backup.onImported?.();
        setStatus(result.message, false);
      } catch {
        setStatus('Could not read the selected backup file.', true);
      }
    });

    backupRow.append(exportButton, importButton, fileInput);
    section.append(backupRow, status);
  }
  const placesById = new Map(places.map((place) => [place.properties.id, place]));

  function showEmpty(): void {
    const empty = document.createElement('p');
    empty.textContent = 'Create a list using Add to list on any place.';
    content.replaceChildren(empty);
  }

  function renderLists(): void {
    syncExportButton?.();
    const entries = lists.all();
    if (!entries.length) {
      showEmpty();
      return;
    }
    content.replaceChildren(...entries.map((list) => {
      const details = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = list.name;
      const items = document.createElement('ul');
      items.setAttribute('role', 'list');
      for (const id of list.placeIds) {
        const place = placesById.get(id);
        if (!place) continue;
        const item = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        put(button, getPlaceName(place));
        button.addEventListener('click', () => choose(place));
        item.append(button);
        items.append(item);
      }
      const empty = document.createElement('p');
      empty.textContent = 'No places in this list.';
      const actions = document.createElement('div');
      actions.className = 'list-management';
      const rename = document.createElement('button');
      rename.type = 'button';
      rename.textContent = 'Rename';
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = 'Delete list';
      actions.append(rename, remove);
      // Renaming makes these again, so that they use the new name.
      let listLinks: HTMLElement[] = [];
      const addListLinks = (current: NamedPlaceList) => {
        for (const element of listLinks) element.remove();
        const share = createLinkControl({
          buttonText: 'Share',
          buttonLabel: `Share a link to ${current.name}`,
          title: current.name,
          url: () => listShareUrl(window.location, current.name, current.placeIds),
        });
        const print = document.createElement('button');
        print.type = 'button';
        print.textContent = 'Print this list';
        print.setAttribute('aria-label', `Print this list: ${current.name}`);
        print.setAttribute('aria-haspopup', 'dialog');
        print.setAttribute('aria-controls', 'print-picker');
        print.addEventListener('click', () => printList(current, print));
        listLinks = [print, share];
        if (showOnMap.available()) {
          const show = document.createElement('button');
          show.type = 'button';
          show.textContent = 'Show on map';
          show.setAttribute('aria-label', `Show on map: ${current.name}`);
          show.addEventListener('click', () => showOnMap.show(current));
          listLinks.unshift(show);
        }
        actions.prepend(...listLinks);
      };
      // There is nothing to share or show in an empty list.
      if (items.childElementCount) addListLinks(list);
      details.append(summary, items.childElementCount ? items : empty, actions);

      rename.addEventListener('click', () => {
        const close = () => {
          form.remove();
          actions.hidden = false;
          rename.focus();
        };
        const form = nameForm(summary.textContent!, (name) => {
          const result = lists.rename(list.id, name);
          if ('error' in result) return result.error;
          summary.textContent = result.list.name;
          if (listLinks.length) addListLinks(result.list);
          close();
        }, close);
        actions.after(form);
        actions.hidden = true;
        const input = form.querySelector('input')!;
        input.focus();
        input.select();
      });
      remove.addEventListener('click', () => {
        const neighbor = details.nextElementSibling ?? details.previousElementSibling;
        lists.remove(list.id);
        details.remove();
        if (!content.childElementCount) showEmpty();
        syncExportButton?.();
        (neighbor?.querySelector('summary') ?? heading).focus();
      });
      return details;
    }));
  }
  return renderLists;
}
