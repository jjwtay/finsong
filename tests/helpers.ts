import { Library } from "../src/core/library.ts";
import type { Song } from "../src/core/song.ts";
import { countGenres } from "../src/stations/understand.ts";
import { pack, SIZE, Sounds } from "../src/stations/vectors.ts";

export const song = (id: string, more: Partial<Song> = {}): Song => ({
  id,
  name: `song ${id}`,
  artist: `artist ${id}`,
  album: "",
  genres: [],
  seconds: 200,
  ...more,
});
/** A direction between two of the numbers: 0 is the first, and 1 is the second. */
export const between = (place: number, one = 0, other = 1): Float32Array<ArrayBuffer> => {
  const vector = new Float32Array(SIZE);
  vector[one] = Math.cos((place * Math.PI) / 2);
  vector[other] = Math.sin((place * Math.PI) / 2);
  return vector;
};
/** Songs that go evenly from one sound to another, so that `s0` and `s99` are far apart. */
export const row = (count: number, more: (n: number) => Partial<Song> = () => ({})) => {
  const songs = Array.from({ length: count }, (_, n) => song(`s${n}`, more(n)));
  const sounds = new Sounds();
  for (const [n, { id }] of songs.entries()) sounds.add(id, pack(between(n / (count - 1))));
  return { songs, sounds, library: new Library(songs), genres: countGenres(songs) };
};
export const numberOf = ({ id }: Song): number => Number(id.slice(1));
/** Always the same numbers that look like chance. */
export const chance =
  (seed = 1) =>
  (): number => {
    seed = (seed * 48_271) % 2_147_483_647;
    return seed / 2_147_483_647;
  };
