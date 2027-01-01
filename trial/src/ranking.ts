/** Finds the songs that are closest to a theme or to another song. */
import type { Song } from "./jellyfin.ts";

/** How many numbers the model gives for a sound or a text. */
export const SIZE = 512;

/** A song with the numbers of its parts, one after the other. */
export interface IndexedSong {
  readonly song: Song;
  readonly vectors: Float32Array;
}

export interface Match {
  readonly song: Song;
  /** From -1 to 1. Only useful to compare songs within one search. */
  readonly closeness: number;
}

/** The same direction, with length 1. */
export function unit(vector: Float32Array): Float32Array<ArrayBuffer> {
  const length = Math.hypot(...vector);
  return Float32Array.from(vector, (value) => (length ? value / length : 0));
}

/** One direction for a whole song, out of its parts. */
export function average(vectors: Float32Array): Float32Array<ArrayBuffer> {
  const sum = new Float32Array(SIZE);
  for (let at = 0; at + SIZE <= vectors.length; at += SIZE) {
    const part = unit(vectors.subarray(at, at + SIZE));
    for (let i = 0; i < SIZE; i++) sum[i] = (sum[i] ?? 0) + (part[i] ?? 0);
  }
  return unit(sum);
}

/** How much two directions of length 1 agree. */
export function closeness(one: Float32Array, other: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < one.length; i++) sum += (one[i] ?? 0) * (other[i] ?? 0);
  return sum;
}

const titleOf = (song: Song): string => `${song.artist}\n${song.name}`.toLowerCase();

/** The closest songs, with at most two of an artist, and none twice. */
export function closest(
  wanted: Float32Array,
  songs: readonly IndexedSong[],
  {
    count = 10,
    perArtist = 2,
    without,
  }: { count?: number; perArtist?: number; without?: Song } = {},
): readonly Match[] {
  const target = unit(wanted);
  const ranked = songs
    .map(({ song, vectors }) => ({ song, closeness: closeness(target, average(vectors)) }))
    .toSorted((a, b) => b.closeness - a.closeness);
  const titles = new Set(without ? [titleOf(without)] : []);
  const artists = new Map<string, number>();
  const found: Match[] = [];
  for (const match of ranked) {
    if (found.length === count) break;
    const title = titleOf(match.song);
    const artist = match.song.artist.toLowerCase();
    const before = artists.get(artist) ?? 0;
    if (titles.has(title) || before >= perArtist) continue;
    titles.add(title);
    artists.set(artist, before + 1);
    found.push(match);
  }
  return found;
}
