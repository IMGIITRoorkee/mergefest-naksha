// Only loaded when someone presses Export or Import.
import { savedNames, type NamedPlaceLists, type SavedPlaces } from './saved-places.ts';

export const BACKUP_VERSION = 1;
export const MAX_BACKUP_BYTES = 256 * 1024;

export interface SavedBackupList {
  name: string;
  placeIds: string[];
}

export interface SavedBackup {
  version: number;
  exportedAt: string;
  starred: string[];
  lists: SavedBackupList[];
  names?: Record<string, string>;
}

export interface BackupResolvers {
  resolveStar: (id: string) => string | undefined;
  resolveList: (id: string) => string | undefined;
}

export type BackupImportResult =
  | { ok: true; message: string; importedStars: number; importedLists: number; skipped: number }
  | { ok: false; error: string };

export function formatBackupFilename(date: Date = new Date()): string {
  const yyyy = String(date.getFullYear());
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `naksha-saved-places-${yyyy}-${mm}-${dd}.json`;
}

export function exportSavedBackup(
  saved: SavedPlaces | undefined,
  lists: NamedPlaceLists,
  now: Date = new Date(),
): SavedBackup {
  const starred = saved ? [...saved.list().starred] : [];
  const names: Record<string, string> = {};
  if (saved) {
    for (const id of starred) {
      const name = saved.nameOf(id);
      if (name) names[id] = name;
    }
  }
  return {
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    starred,
    lists: lists.all().map((list) => ({ name: list.name, placeIds: [...list.placeIds] })),
    ...(Object.keys(names).length ? { names } : {}),
  };
}

/** Saves the backup as a file and returns what to say about it. */
export function downloadBackup(saved: SavedPlaces | undefined, lists: NamedPlaceLists): string {
  const payload = exportSavedBackup(saved, lists);
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = formatBackupFilename();
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return `Exported ${countLabel(payload.lists.length, 'list', 'lists')} and ${countLabel(payload.starred.length, 'starred place', 'starred places')}.`;
}

export async function importBackupFile(
  file: File,
  resolve: ((id: string) => string | undefined) | BackupResolvers,
  saved: SavedPlaces | undefined,
  lists: NamedPlaceLists,
): Promise<BackupImportResult> {
  if (file.size > MAX_BACKUP_BYTES) return { ok: false, error: 'This backup file is too large.' };
  try {
    return importSavedBackup(await file.text(), resolve, saved, lists);
  } catch {
    return { ok: false, error: 'Could not read the selected backup file.' };
  }
}

function countLabel(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function importSavedBackup(
  raw: string,
  resolve: ((id: string) => string | undefined) | BackupResolvers,
  saved: SavedPlaces | undefined,
  lists: NamedPlaceLists,
): BackupImportResult {
  if (!raw.trim()) return { ok: false, error: 'This backup file is empty.' };
  if (new TextEncoder().encode(raw).length > MAX_BACKUP_BYTES) {
    return { ok: false, error: 'This backup file is too large.' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: "This file isn't valid JSON." };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: "This file isn't a valid Naksha backup." };
  }
  const record = parsed as Record<string, unknown>;
  if (record.version !== BACKUP_VERSION || !Array.isArray(record.starred) || !Array.isArray(record.lists)) {
    return { ok: false, error: "This file isn't a valid Naksha backup." };
  }
  if (record.names !== undefined && (typeof record.names !== 'object' || record.names === null || Array.isArray(record.names))) {
    return { ok: false, error: "This file isn't a valid Naksha backup." };
  }

  const resolveStar = typeof resolve === 'function' ? resolve : resolve.resolveStar;
  const resolveList = typeof resolve === 'function' ? resolve : resolve.resolveList;
  const backupNames = savedNames(record.names);

  // Validate and resolve the whole file first before writing anything.
  let skipped = 0;
  const seenStarInputs = new Set<string>();
  const resolvedStars: Array<{ id: string; name?: string }> = [];
  const seenResolvedStarIds = new Set<string>();

  for (const entry of record.starred) {
    if (typeof entry !== 'string') {
      return { ok: false, error: "This file isn't a valid Naksha backup." };
    }
    const rawId = entry.trim();
    if (!rawId || seenStarInputs.has(rawId)) continue;
    seenStarInputs.add(rawId);
    const resolved = resolveStar(rawId);
    if (!resolved) {
      skipped += 1;
      continue;
    }
    if (!seenResolvedStarIds.has(resolved)) {
      seenResolvedStarIds.add(resolved);
      const name = backupNames[resolved] ?? backupNames[rawId];
      resolvedStars.push(name ? { id: resolved, name } : { id: resolved });
    }
  }

  const validatedLists: Array<{ name: string; placeIds: string[]; hadEntries: boolean }> = [];
  for (const entry of record.lists) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return { ok: false, error: "This file isn't a valid Naksha backup." };
    }
    const item = entry as Record<string, unknown>;
    if (typeof item.name !== 'string' || !Array.isArray(item.placeIds)) {
      return { ok: false, error: "This file isn't a valid Naksha backup." };
    }
    for (const rawPlace of item.placeIds) {
      if (typeof rawPlace !== 'string') {
        return { ok: false, error: "This file isn't a valid Naksha backup." };
      }
    }
    const name = item.name.trim();
    if (!name) continue;
    const seenListInputs = new Set<string>();
    const resolvedIds: string[] = [];
    for (const rawPlace of item.placeIds as string[]) {
      const rawId = rawPlace.trim();
      if (!rawId || seenListInputs.has(rawId)) continue;
      seenListInputs.add(rawId);
      const resolved = resolveList(rawId);
      if (!resolved) {
        skipped += 1;
      } else if (!resolvedIds.includes(resolved)) {
        resolvedIds.push(resolved);
      }
    }
    validatedLists.push({ name, placeIds: resolvedIds, hadEntries: item.placeIds.length > 0 });
  }

  // Whole file is valid — commit changes now.
  let importedStars = 0;
  if (saved) {
    for (const star of resolvedStars) {
      if (!saved.isStarred(star.id)) {
        saved.toggleStar(star.id, star.name);
        importedStars += 1;
      }
    }
  }

  let importedLists = 0;
  for (const list of validatedLists) {
    if (list.hadEntries && list.placeIds.length === 0) continue;
    if (lists.findCopy(list.name, list.placeIds)) continue;
    lists.saveCopy(list.name, list.placeIds);
    importedLists += 1;
  }

  const parts: string[] = [];
  if (importedLists > 0) parts.push(countLabel(importedLists, 'list', 'lists'));
  if (importedStars > 0) parts.push(countLabel(importedStars, 'starred place', 'starred places'));

  const suffix = skipped > 0 ? ` (${countLabel(skipped, 'unknown place', 'unknown places')} skipped)` : '';
  const blockedNote = !saved && resolvedStars.length > 0
    ? " Starred places couldn't be saved in this browser."
    : '';

  const baseMessage = parts.length
    ? `Imported ${parts.join(' and ')}${suffix}.`
    : !saved && resolvedStars.length > 0
      ? `Starred places couldn't be saved in this browser${suffix}.`
      : `Everything in this backup was already saved${suffix}.`;

  const message = parts.length && blockedNote ? `${baseMessage}${blockedNote}` : baseMessage;
  return { ok: true, message, importedStars, importedLists, skipped };
}
