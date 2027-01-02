// The note in a place's popup or details when it is closed.
import { closedNote, plannedNote, type Closure } from './closures.ts';
import { formatEventTime } from './events.ts';
import { say } from './text.ts';

/**
 * One line for each closure: until when, the reason and a link to the notice. `now` is null when previewing another day.
 * Closures `comingUp` on later days follow, with their dates.
 */
export function closureNote(closures: Closure[], now: number | null, comingUp: Closure[] = []): HTMLElement {
  const section = document.createElement('section');
  section.className = 'place-closed';
  for (const closure of [...closures, ...comingUp]) {
    const isPlanned = comingUp.includes(closure);
    const line = document.createElement('p');
    line.classList.toggle('is-planned', isPlanned);
    // The reason only comes in English.
    line.lang = 'en';
    const note = document.createElement('strong');
    say(note, (text) => closure.line
      ? text.closedDuring(`${formatEventTime(closure, true, text)} IST`)
      : isPlanned ? plannedNote(closure, text) : closedNote(closure, now, text));
    line.append(note, ` · ${closure.reason}`);
    if (closure.url) {
      const link = document.createElement('a');
      link.href = closure.url;
      link.target = '_blank';
      link.rel = 'noopener';
      say(link, (text) => text.notice);
      line.append(' · ', link);
    }
    section.append(line);
  }
  return section;
}
