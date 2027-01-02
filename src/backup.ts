// Only loaded when someone presses Export or Import.
import { NOTE_LENGTH } from './my-rooms.ts';
import { isSameRoom, savedNames, type NamedPlaceLists, type SavedPlaces, type SavedRoom, type SavedRooms } from './saved-places.ts';
import type { Line } from './text.ts';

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
  rooms?: SavedRoom[];
}

export interface BackupResolvers {
  resolveStar: (id: string) => string | undefined;
  resolveList: (id: string) => string | undefined;
  resolveRoom?: (id: string) => string | undefined;
}

export type BackupImportResult =
  | { ok: true; message: Line; importedStars: number; importedLists: number; importedRooms: number; skipped: number }
  | { ok: false; error: Line };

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
  savedRooms?: SavedRooms,
): SavedBackup {
  const starred = saved ? [...saved.list().starred] : [];
  const names: Record<string, string> = {};
  if (saved) {
    for (const id of starred) {
      const name = saved.nameOf(id);
      if (name) names[id] = name;
    }
  }
  const rooms = savedRooms
    ? savedRooms.all().map(({ building, id, label, name, note }) => ({ building, id, label, name, note }))
    : [];
  return {
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    starred,
    lists: lists.all().map((list) => ({ name: list.name, placeIds: [...list.placeIds] })),
    ...(Object.keys(names).length ? { names } : {}),
    ...(rooms.length ? { rooms } : {}),
  };
}

/** Saves the backup as a file and returns what to say about it. */
export function downloadBackup(saved: SavedPlaces | undefined, lists: NamedPlaceLists, savedRooms?: SavedRooms): Line {
  const payload = exportSavedBackup(saved, lists, new Date(), savedRooms);
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = formatBackupFilename();
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return (text) => text.exported(payload.lists.length, payload.starred.length, payload.rooms?.length ?? 0);
}

export async function importBackupFile(
  file: File,
  resolve: ((id: string) => string | undefined) | BackupResolvers,
  saved: SavedPlaces | undefined,
  lists: NamedPlaceLists,
  savedRooms?: SavedRooms,
): Promise<BackupImportResult> {
  if (file.size > MAX_BACKUP_BYTES) return { ok: false, error: (text) => text.backupTooLarge };
  try {
    return importSavedBackup(await file.text(), resolve, saved, lists, savedRooms);
  } catch {
    return { ok: false, error: (text) => text.backupUnreadable };
  }
}

const NOT_A_BACKUP: BackupImportResult = { ok: false, error: (text) => text.backupNotNaksha };

export function importSavedBackup(
  raw: string,
  resolve: ((id: string) => string | undefined) | BackupResolvers,
  saved: SavedPlaces | undefined,
  lists: NamedPlaceLists,
  savedRooms?: SavedRooms,
): BackupImportResult {
  if (!raw.trim()) return { ok: false, error: (text) => text.backupEmpty };
  if (new TextEncoder().encode(raw).length > MAX_BACKUP_BYTES) {
    return { ok: false, error: (text) => text.backupTooLarge };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: (text) => text.backupNotJson };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return NOT_A_BACKUP;
  }
  const record = parsed as Record<string, unknown>;
  if (record.version !== BACKUP_VERSION || !Array.isArray(record.starred) || !Array.isArray(record.lists)) {
    return NOT_A_BACKUP;
  }
  if (record.names !== undefined && (typeof record.names !== 'object' || record.names === null || Array.isArray(record.names))) {
    return NOT_A_BACKUP;
  }
  if (record.rooms !== undefined && !Array.isArray(record.rooms)) {
    return NOT_A_BACKUP;
  }

  const resolveStar = typeof resolve === 'function' ? resolve : resolve.resolveStar;
  const resolveList = typeof resolve === 'function' ? resolve : resolve.resolveList;
  const resolveRoom = typeof resolve === 'function' ? resolve : (resolve.resolveRoom ?? resolve.resolveList);
  const backupNames = savedNames(record.names);

  // Validate and resolve the whole file first before writing anything.
  let skipped = 0;
  const seenStarInputs = new Set<string>();
  const resolvedStars: Array<{ id: string; name?: string }> = [];
  const seenResolvedStarIds = new Set<string>();

  for (const entry of record.starred) {
    if (typeof entry !== 'string') {
      return NOT_A_BACKUP;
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
      return NOT_A_BACKUP;
    }
    const item = entry as Record<string, unknown>;
    if (typeof item.name !== 'string' || !Array.isArray(item.placeIds)) {
      return NOT_A_BACKUP;
    }
    for (const rawPlace of item.placeIds) {
      if (typeof rawPlace !== 'string') {
        return NOT_A_BACKUP;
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

  const validatedRooms: SavedRoom[] = [];
  for (const entry of (record.rooms ?? []) as unknown[]) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return NOT_A_BACKUP;
    }
    const item = entry as Record<string, unknown>;
    if (
      typeof item.building !== 'string' ||
      typeof item.id !== 'string' ||
      typeof item.label !== 'string' ||
      typeof item.name !== 'string' ||
      typeof item.note !== 'string'
    ) {
      return NOT_A_BACKUP;
    }
    const rawBuilding = item.building.trim();
    const id = item.id.trim();
    if (!rawBuilding || !id) continue;
    const room: SavedRoom = {
      // Match openSavedRooms: keep old building IDs when the building is no longer on the map.
      building: resolveRoom(rawBuilding) ?? rawBuilding,
      id,
      label: item.label.trim() || id,
      name: item.name.trim(),
      note: item.note.trim().slice(0, NOTE_LENGTH).trimEnd(),
    };
    const same = validatedRooms.findIndex((other) => isSameRoom(other, room));
    if (same < 0) validatedRooms.push(room);
    else if (!validatedRooms[same]!.note && room.note) {
      validatedRooms[same] = { ...validatedRooms[same]!, note: room.note };
    }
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

  let importedRooms = 0;
  let updatedRoomNotes = 0;
  let roomWriteFailed = false;
  if (savedRooms) {
    const existingRooms = savedRooms.all();
    for (const room of validatedRooms) {
      const existing = existingRooms.find((other) => isSameRoom(other, room));
      if (existing && (existing.note || !room.note)) continue;
      if (existing) savedRooms.setNote(room, room.note);
      else savedRooms.save(room, room.note);

      const stored = savedRooms.all().find((other) => isSameRoom(other, room));
      if (stored?.note !== room.note) roomWriteFailed = true;
      else if (existing) updatedRoomNotes += 1;
      else importedRooms += 1;
    }
  }

  const blockedStars = !saved && resolvedStars.length > 0;
  const blockedRooms = (!savedRooms && validatedRooms.length > 0) || roomWriteFailed;
  const blocked = blockedStars && blockedRooms
    ? 'starsAndRooms'
    : blockedStars
      ? 'stars'
      : blockedRooms
        ? roomWriteFailed ? 'someRooms' : 'rooms'
        : undefined;
  const message: Line = (text) => {
    if (importedLists || importedStars || importedRooms || updatedRoomNotes) {
      return text.imported(importedLists, importedStars, importedRooms, updatedRoomNotes, skipped)
        + (blocked ? ` ${text.notSaved(blocked, 0)}` : '');
    }
    return blocked ? text.notSaved(blocked, skipped) : text.alreadySaved(skipped);
  };
  return { ok: true, message, importedStars, importedLists, importedRooms, skipped };
}
