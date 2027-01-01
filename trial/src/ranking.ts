/** Finds the songs that are closest to a theme or to another song. */
import type { Song } from "./jellyfin.ts";
import { mainArtist } from "./understand.ts";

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

/** How close a song is to the two closest of several points, such as the songs of an artist. */
const toPoints = (points: readonly Float32Array[], song: Float32Array): number => {
  const [first = 0, second = first] = points
    .map((point) => closeness(point, song))
    .toSorted((a, b) => b - a);
  return (first + second) / 2;
};

export interface Choice {
  readonly count?: number;
  readonly perArtist?: number;
  /** A song to leave out, because the search started from it. */
  readonly without?: Song;
  /** What speaks for a song next to its sound. 1 is as much as being clearly closer than most. */
  readonly extra?: (song: Song) => number;
}

/** The songs that fit best, with at most two of an artist, and none twice. */
export function choose(
  wanted: readonly Float32Array[],
  songs: readonly IndexedSong[],
  { count = 10, perArtist = 2, without, extra = () => 0 }: Choice = {},
): readonly Match[] {
  const points = wanted.map(unit);
  const all = songs.map(({ song, vectors }) => ({
    song,
    closeness: toPoints(points, average(vectors)),
  }));
  // The numbers of the model are in a different range for each search, so compare with the others.
  const mean = all.reduce((sum, one) => sum + one.closeness, 0) / (all.length || 1);
  const spread = Math.sqrt(
    all.reduce((sum, one) => sum + (one.closeness - mean) ** 2, 0) / (all.length || 1),
  );
  const ranked = all
    .map((match) => ({
      match,
      score: (match.closeness - mean) / (spread || 1) + extra(match.song),
    }))
    .toSorted((a, b) => b.score - a.score);
  const titles = new Set(without ? [titleOf(without)] : []);
  const artists = new Map<string, number>();
  const found: Match[] = [];
  for (const { match } of ranked) {
    if (found.length === count) break;
    const title = titleOf(match.song);
    const artist = mainArtist(match.song.artist);
    const before = artists.get(artist) ?? 0;
    if (titles.has(title) || before >= perArtist) continue;
    titles.add(title);
    artists.set(artist, before + 1);
    found.push(match);
  }
  return found;
}
