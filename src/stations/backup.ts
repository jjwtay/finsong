/**
 * A backup in one file: the stations, the thumbs, and the index. It never has the login.
 * Older files only have the index.
 */
import type { Kept } from "./merge.ts";
import type { Happened, Start, Station, What } from "./station.ts";
import { SIZE, type Sounds } from "./vectors.ts";

/** What made the numbers. Those of another model cannot be compared with these. */
export const MODEL = "larger_clap_music_and_speech 3x10s";

interface Head {
  readonly finsong: "backup" | "index";
  readonly version: 1;
  readonly model: string;
  readonly server: string;
  readonly songs: readonly string[];
  readonly stations?: readonly unknown[];
  readonly removed?: readonly unknown[];
  readonly events?: readonly unknown[];
}
export interface Backup extends Kept {
  readonly sounds: ReadonlyMap<string, Int8Array<ArrayBuffer>>;
}

/** One line of JSON, and then the numbers of each song in the same order. */
export function toFile({ stations, removed, events }: Kept, sounds: Sounds, server: string): Blob {
  const songs = [...sounds.ids];
  const head: Head = {
    finsong: "backup",
    version: 1,
    model: MODEL,
    server,
    songs,
    stations: stations.map((station) => {
      const { start } = station;
      if (start.kind !== "words" || !start.sound) return station;
      const sound = Array.from(start.sound, (value) => Number(value.toFixed(6)));
      return { ...station, start: { ...start, sound } };
    }),
    removed: [...removed],
    events,
  };
  const numbers = new Int8Array(songs.length * SIZE);
  for (const [n, id] of songs.entries()) numbers.set(sounds.packed(id) ?? [], n * SIZE);
  return new Blob([`${JSON.stringify(head)}\n`, numbers], { type: "application/octet-stream" });
}

// --- Reading. A file can be damaged or changed, so only what is as it should be is taken. ---

const isText = (value: unknown): value is string => typeof value === "string";
const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const areTexts = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every(isText);

const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

const startFrom = (value: unknown, sameModel: boolean): Start | undefined => {
  const { kind, ...one } = (value ?? {}) as Record<string, unknown>;
  if (kind === "song") return isText(one.song) ? { kind, song: one.song } : undefined;
  if (kind === "artist") {
    const { artist, songs } = one;
    return isText(artist) && areTexts(songs) ? { kind, artist, songs } : undefined;
  }
  const { text, genres, sound, soundOnly } = one;
  if (kind !== "words" || !isText(text) || !areTexts(genres)) return undefined;
  const { from, to } = (one.years ?? {}) as Record<string, unknown>;
  const isSound =
    sameModel && Array.isArray(sound) && sound.length === SIZE && sound.every(isNumber);
  return {
    kind,
    text,
    genres,
    ...(isNumber(from) && isNumber(to) && { years: { from, to } }),
    ...(isSound && { sound: Float32Array.from(sound) }),
    ...(typeof soundOnly === "boolean" && { soundOnly }),
  };
};
const stationFrom =
  (sameModel: boolean) =>
  (value: unknown): readonly Station[] => {
    const { id, also, name, face, playedAt, changedAt, ...one } = (value ?? {}) as Record<
      string,
      unknown
    >;
    const start = startFrom(one.start, sameModel);
    if (!start || !isText(id) || !isText(name) || !isNumber(playedAt)) return [];
    return [
      {
        id,
        ...(areTexts(also) && also.length && { also }),
        name,
        start,
        ...(isText(face) && { face }),
        playedAt,
        ...(isNumber(changedAt) && { changedAt }),
      },
    ];
  };
const WHATS: ReadonlySet<unknown> = new Set<What>(["play", "up", "down", "none", "skip", "end"]);
const eventFrom = (value: unknown): readonly Happened[] => {
  const { id, at, station, song, what, part } = (value ?? {}) as Record<string, unknown>;
  if (!isText(id) || !isNumber(at) || !isText(station) || !isText(song) || !WHATS.has(what)) {
    return [];
  }
  return [{ id, at, station, song, what: what as What, ...(isNumber(part) && { part }) }];
};
const removalFrom = (value: unknown): readonly (readonly [string, number])[] => {
  const [id, at] = Array.isArray(value) ? (value as readonly unknown[]) : [];
  return isText(id) && isNumber(at) ? [[id, at]] : [];
};

export async function fromFile(file: Blob, server: string): Promise<Backup> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const line = bytes.indexOf(10);
  let head: Partial<Head> = {};
  try {
    head = JSON.parse(new TextDecoder().decode(bytes.subarray(0, Math.max(0, line)))) as Head;
  } catch {
    // It is not one of ours, which is said below.
  }
  const { songs } = head;
  const known = head.finsong === "backup" || head.finsong === "index";
  if (!known || !areTexts(songs)) throw new Error("This is not a backup of Finsong.");
  if (head.version !== 1) throw new Error("This backup is from a newer Finsong.");
  if (head.server !== server) throw new Error("This backup is from another Jellyfin server.");
  if (bytes.length !== line + 1 + songs.length * SIZE) throw new Error("The file is not complete.");
  const sameModel = head.model === MODEL;
  if (!sameModel && head.finsong === "index") {
    throw new Error("This file was made with another model.");
  }
  const numbers = new Int8Array(bytes.buffer, line + 1);
  return {
    stations: list(head.stations).flatMap(stationFrom(sameModel)),
    removed: new Map(list(head.removed).flatMap(removalFrom)),
    events: list(head.events).flatMap(eventFrom),
    // Thumbs are worth keeping also when the songs have to be listened to again.
    sounds: new Map(
      sameModel ? songs.map((id, n) => [id, numbers.slice(n * SIZE, (n + 1) * SIZE)]) : [],
    ),
  };
}
