import type { ListedPlace } from './places.ts';
import { listCardsUrl, listShareUrl } from './list-link.ts';
import type { BackupResolvers } from './backup.ts';
import type { NamedPlaceList, NamedPlaceLists, SavedPlaces, SavedRooms } from './saved-places.ts';
import { createLinkControl } from './share-place.ts';
import { put, say, type Line } from './text.ts';

const loadBackup = () => import('./backup.ts');

/** A field for a name. `saveName` returns a message when the name can't be used. */
export function nameForm(
  name: string,
  saveName: (name: string) => Line | undefined,
  close: () => void,
  words: { label: Line; save: Line } = { label: (text) => text.listName, save: (text) => (name ? text.saveName : text.createList) },
): HTMLFormElement {
  const form = document.createElement('form');
  form.className = 'list-name-form';
  const label = document.createElement('label');
  const labelText = say(document.createElement('span'), words.label);
  const input = document.createElement('input');
  input.type = 'text';
  input.value = name;
  label.append(labelText, input);
  const error = document.createElement('p');
  error.setAttribute('role', 'alert');
  const save = document.createElement('button');
  save.type = 'submit';
  say(save, words.save);
  const cancel = document.createElement('button');
  cancel.type = 'button';
  say(cancel, (text) => text.cancel);
  cancel.addEventListener('click', close);
  form.append(label, error, save, cancel);

  input.addEventListener('input', () => {
    input.removeAttribute('aria-invalid');
    say(error, () => '');
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const message = saveName(input.value);
    if (message) {
      input.setAttribute('aria-invalid', 'true');
      say(error, message);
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
      const name = document.createElement('span');
      put(name, list.name);
      label.append(checkbox, name);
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

  return (id: string): HTMLButtonElement => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'place-share-button add-to-list';
    say(button, (text) => text.addToList);
    button.setAttribute('aria-haspopup', 'dialog');
    button.addEventListener('click', () => {
      trigger = button;
      placeId = id;
      clearForm();
      renderChoices();
      dialog.showModal();
      body.scrollTop = 0;
      title.focus();
    });
    return button;
  };
}

/** Where a list's places come from. */
export interface ListSource {
  /** Undefined for a building until the building list has loaded. */
  find(id: string): ListedPlace | undefined;
  /** Loads the building list and says if that worked. Undefined when none of the ids need it. */
  load(ids: readonly string[]): Promise<boolean> | undefined;
  nameOf(place: ListedPlace): string;
}

/** A button for each place. Buildings that still have to load get theirs later, so nobody loses their place in the list. */
export function listItems(
  ids: readonly string[],
  source: ListSource,
  choose: (place: ListedPlace) => void,
  onButton?: (place: ListedPlace, button: HTMLButtonElement) => void,
): HTMLUListElement {
  const items = document.createElement('ul');
  items.setAttribute('role', 'list');
  const waiting: { id: string; item: HTMLLIElement }[] = [];
  function addButton(id: string, item: HTMLLIElement): boolean {
    const place = source.find(id);
    if (!place) return false;
    const button = document.createElement('button');
    button.type = 'button';
    say(button, () => source.nameOf(place));
    button.addEventListener('click', () => choose(place));
    onButton?.(place, button);
    item.replaceChildren(button);
    return true;
  }
  for (const id of ids) {
    const item = document.createElement('li');
    items.append(item);
    if (addButton(id, item)) continue;
    item.append(say(document.createElement('span'), (text) => text.loading));
    waiting.push({ id, item });
  }
  void source.load(ids)?.then((loaded) => {
    for (const { id, item } of waiting) {
      if (addButton(id, item)) continue;
      if (loaded) item.remove();
      else item.replaceChildren(say(document.createElement('span'), (text) => text.listedBuildingFailed));
    }
  });
  return items;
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
  source: ListSource,
  choose: (place: ListedPlace) => void,
  showOnMap: ShowListOnMap,
  printList: (list: NamedPlaceList, opener: HTMLButtonElement) => void,
  backup?: { saved: SavedPlaces | undefined; savedRooms?: SavedRooms | undefined; resolve: ((id: string) => string | undefined) | BackupResolvers; onImported?: () => void },
): { refresh: () => void; syncExport: () => void } {
  const heading = document.createElement('h3');
  say(heading, (text) => text.myLists);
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
    say(exportButton, (text) => text.exportBackup);
    const importButton = document.createElement('button');
    importButton.type = 'button';
    say(importButton, (text) => text.importBackup);
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = '.json,application/json';
    fileInput.hidden = true;
    const status = document.createElement('p');
    status.className = 'my-lists-backup-status';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');

    const setStatus = (message: Line, isError = false) => {
      say(status, message);
      status.setAttribute('role', isError ? 'alert' : 'status');
    };

    syncExportButton = () => {
      const empty = (backup.saved?.list().starred.length ?? 0) === 0
        && lists.all().length === 0
        && (backup.savedRooms?.all().length ?? 0) === 0;
      exportButton.disabled = empty;
      say(exportButton, (text) => (empty ? text.nothingToExport : ''), 'title');
    };

    exportButton.addEventListener('click', async () => {
      const module = await loadBackup().catch(() => undefined);
      if (module) setStatus(module.downloadBackup(backup.saved, lists, backup.savedRooms));
      else setStatus((text) => text.exportFailed, true);
    });

    importButton.addEventListener('click', () => {
      fileInput.value = '';
      fileInput.click();
    });

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      const module = await loadBackup().catch(() => undefined);
      if (!module) return setStatus((text) => text.importFailed, true);
      const result = await module.importBackupFile(file, backup.resolve, backup.saved, lists, backup.savedRooms);
      if (!result.ok) return setStatus(result.error, true);
      renderLists();
      backup.onImported?.();
      setStatus(result.message);
    });

    backupRow.append(exportButton, importButton, fileInput);
    section.append(backupRow, status);
  }

  function showEmpty(): void {
    const empty = document.createElement('p');
    say(empty, (text) => text.noLists);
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
      put(summary, list.name);
      const items = listItems(list.placeIds, source, choose);
      const empty = document.createElement('p');
      say(empty, (text) => text.emptyList);
      const actions = document.createElement('div');
      actions.className = 'list-management';
      const rename = document.createElement('button');
      rename.type = 'button';
      say(rename, (text) => text.rename);
      const remove = document.createElement('button');
      remove.type = 'button';
      say(remove, (text) => text.deleteList);
      actions.append(rename, remove);
      // Renaming makes these again, so that they use the new name.
      let listLinks: HTMLElement[] = [];
      const addListLinks = (current: NamedPlaceList) => {
        for (const element of listLinks) element.remove();
        const share = createLinkControl({
          buttonText: (text) => text.share,
          buttonLabel: (text) => text.shareLink(current.name),
          title: current.name,
          url: () => listShareUrl(window.location, current.name, current.placeIds),
        });
        const print = document.createElement('button');
        print.type = 'button';
        say(print, (text) => text.printList);
        say(print, (text) => text.printListNamed(current.name), 'aria-label');
        print.setAttribute('aria-haspopup', 'dialog');
        print.setAttribute('aria-controls', 'print-picker');
        print.addEventListener('click', () => printList(current, print));
        const cards = document.createElement('a');
        cards.className = 'list-cards-link';
        cards.href = listCardsUrl(window.location, current.name, current.placeIds);
        say(cards, (text) => text.qrCards);
        say(cards, (text) => text.qrCardsFor(current.name), 'aria-label');
        listLinks = [print, cards, share];
        if (showOnMap.available()) {
          const show = document.createElement('button');
          show.type = 'button';
          say(show, (text) => text.showOnMap);
          say(show, (text) => text.showOnMapNamed(current.name), 'aria-label');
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
          put(summary, result.list.name);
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
  return { refresh: renderLists, syncExport: () => syncExportButton?.() };
}
