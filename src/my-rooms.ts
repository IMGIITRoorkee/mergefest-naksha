import type { RoomMatch } from './rooms.ts';
import { isSameRoom, type RoomKey, type SavedRoom, type SavedRooms } from './saved-places.ts';
import { put, say, type Line } from './text.ts';

export const NOTE_LENGTH = 80;

export interface MyRooms {
  saved: SavedRooms;
  loadIndex(): Promise<RoomMatch[]>;
  /** The building's name in the language shown. */
  buildingName(room: SavedRoom): string;
  open(
    room: RoomKey & { name: string },
    returnFocusTo: Pick<HTMLElement, 'focus'>,
    options: { onStar(): void; onError(message: Line): void },
  ): void;
}

function noteForm(room: string, note: string, saveNote: (note: string) => void, close: () => void): HTMLFormElement {
  const form = document.createElement('form');
  form.className = 'list-name-form';
  const label = document.createElement('label');
  const labelText = say(document.createElement('span'), (text) => text.noteFor(room));
  const input = document.createElement('input');
  input.type = 'text';
  input.maxLength = NOTE_LENGTH;
  say(input, (text) => text.noteExample, 'placeholder');
  input.value = note;
  label.append(labelText, input);
  const save = document.createElement('button');
  save.type = 'submit';
  say(save, (text) => text.saveNote);
  const cancel = document.createElement('button');
  cancel.type = 'button';
  say(cancel, (text) => text.cancel);
  cancel.addEventListener('click', close);
  form.append(label, save, cancel);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    saveNote(input.value);
    close();
  });
  return form;
}

/**
 * Lists the saved rooms, each opening its directions. The function returned draws them again:
 * call it on opening the dialog, so rooms saved since then are there.
 */
export function setUpMyRooms(section: HTMLElement, { saved, loadIndex, buildingName, open }: MyRooms, onChange?: () => void): () => void {
  const heading = document.createElement('h3');
  say(heading, (text) => text.myRooms);
  heading.tabIndex = -1;
  const status = document.createElement('p');
  status.setAttribute('role', 'alert');
  const content = document.createElement('div');
  content.className = 'my-lists my-rooms';
  section.append(heading, status, content);

  let rows: { room: SavedRoom; item: HTMLLIElement; focus(): void; update(index: RoomMatch[]): void }[] = [];

  function createRow(room: SavedRoom): (typeof rows)[number] {
    const item = document.createElement('li');
    let label = room.label;

    const openButton = document.createElement('button');
    openButton.type = 'button';
    openButton.addEventListener('click', () => {
      say(status, () => '');
      // The panel opens over this list, and its star can add or remove rows.
      open({ building: room.building, id: room.id, name: buildingName(room) }, {
        focus: () => (rows.find((row) => isSameRoom(row.room, room)) ?? heading).focus(),
      }, {
        onStar: () => { render(); onChange?.(); },
        onError(message) { say(status, message); },
      });
    });
    // Takes the button's place when the room is no longer in its building's survey.
    const title = document.createElement('p');
    title.className = 'my-room-title';
    const gone = document.createElement('p');

    const note = document.createElement('p');
    const edit = document.createElement('button');
    edit.type = 'button';
    const remove = document.createElement('button');
    remove.type = 'button';
    say(remove, (text) => text.remove);
    const actions = document.createElement('div');
    actions.className = 'list-management';
    actions.append(edit, remove);

    function sync(): void {
      const name = () => `${label} · ${buildingName(room)}`;
      say(openButton, name);
      say(title, name);
      const current = saved.all().find((other) => isSameRoom(other, room))?.note ?? '';
      put(note, current);
      note.hidden = !current;
      say(edit, (text) => (current ? text.editNote : text.addNote));
      say(edit, (text) => (current ? text.editNoteFor : text.addNoteFor)(name()), 'aria-label');
      say(remove, (text) => text.removeNamed(name()), 'aria-label');
    }

    edit.addEventListener('click', () => {
      const close = () => {
        form.remove();
        actions.hidden = false;
        edit.focus();
      };
      const form = noteForm(label, note.textContent!, (text) => {
        saved.setNote(room, text);
        sync();
      }, close);
      actions.after(form);
      actions.hidden = true;
      form.querySelector('input')!.focus();
    });
    remove.addEventListener('click', () => {
      const index = rows.findIndex((row) => row.item === item);
      saved.remove(room);
      item.remove();
      rows.splice(index, 1);
      if (!rows.length) render();
      onChange?.();
      (rows[Math.min(index, rows.length - 1)] ?? heading).focus();
    });

    item.append(openButton, note, actions);
    sync();
    return {
      room,
      item,
      focus: () => (openButton.isConnected ? openButton : edit).focus(),
      update(index) {
        const match = index.find((other) => isSameRoom(other, room));
        label = match?.label ?? room.label;
        sync();
        if (match) return;
        const hadFocus = document.activeElement === openButton;
        openButton.replaceWith(title);
        note.after(say(gone, (text) => text.roomGone));
        if (hadFocus) edit.focus();
      },
    };
  }

  function render(): void {
    say(status, () => '');
    const drawn = rows = saved.all().map(createRow);
    if (!drawn.length) {
      const empty = document.createElement('p');
      say(empty, (text) => text.noRooms);
      content.replaceChildren(empty);
      return;
    }
    const list = document.createElement('ul');
    // Safari stops calling it a list once CSS removes the bullets, unless the role is explicit.
    list.setAttribute('role', 'list');
    list.append(...drawn.map((row) => row.item));
    content.replaceChildren(list);
    // Without the index nobody knows whether a room is gone, so the rows stay as they are.
    loadIndex().then((index) => {
      for (const row of drawn) row.update(index);
    }, () => {});
  }

  return render;
}
