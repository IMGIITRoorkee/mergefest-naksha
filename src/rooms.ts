import { normalizePlaceQuery } from './search.ts';

export type Point = [number, number];
export interface Floor {
  label: string;
  checked: string;
  corridors: Point[][];
  facilities: { kind: 'stairs' | 'lift' | 'toilet' | 'entrance'; label: string; at: Point }[];
}
export interface Room {
  id: string;
  label: string;
  aliases: string[];
  floor: string;
  at: Point;
  entrance: string;
  directions: string;
}
export interface Indoor {
  osm: string;
  outline: Point[];
  floors: Record<string, Floor>;
  rooms: Room[];
}

export interface RoomMatch extends Pick<Room, 'id' | 'label' | 'aliases'> {
  building: string;
  name: string;
  floorLabel: string;
}

export function roomQuery(text: string): boolean {
  return /\d/.test(text) || /\broom\b/i.test(text);
}

export function findRooms(index: RoomMatch[], text: string): RoomMatch[] {
  if (!roomQuery(text)) return [];
  const query = normalizePlaceQuery(text.replace(/\broom\b/i, ''));
  if (!query) return [];
  const exact: RoomMatch[] = [];
  const partial: RoomMatch[] = [];
  for (const room of index) {
    const names = [room.label, ...room.aliases].map(normalizePlaceQuery);
    if (names.includes(query)) exact.push(room);
    else if (names.some(name => name.startsWith(query))) partial.push(room);
  }
  return [...exact, ...partial].slice(0, 3);
}
