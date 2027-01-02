/** A station, what it learned, and how well each song fits it. */
import type { Library } from "../core/library.ts";
import type { Song } from "../core/song.ts";
import { type GenreWords, genreFit, yearFit, type Years } from "./understand.ts";
import type { Sounds } from "./vectors.ts";

export type Start =
  | { readonly kind: "song"; readonly song: string }
  /** `songs` are a few songs of the artist, which say how the artist sounds. */
  | { readonly kind: "artist"; readonly artist: string; readonly songs: readonly string[] }
  | {
      readonly kind: "words";
      readonly text: string;
      readonly genres: readonly string[];
      readonly years?: Years;
      /** How the words sound to the model. Missing until the model for texts is there. */
      readonly sound?: Float32Array;
      /** The listener does not want genres and years to count. */
      readonly soundOnly?: boolean;
    };
export interface Station {
  readonly id: string;
  /** Its ids on other devices, where it was made too. */
  readonly also?: readonly string[];
  readonly name: string;
  readonly start: Start;
  /** The song whose cover the station shows. */
  readonly face?: string;
  readonly playedAt: number;
  /** When the listener last changed its name or how it chooses. */
  readonly changedAt?: number;
}

export type What = "play" | "up" | "down" | "none" | "skip" | "end";
/** Something that happened. Saved one by one, so that two devices can be brought together later. */
export interface Happened {
  readonly id: string;
  readonly at: number;
  readonly station: string;
  readonly song: string;
  readonly what: What;
  /** For a skip: how much of the song was played, from 0 to 1. */
  readonly part?: number;
}

/** What a station learned from its listener. */
export interface Taste {
  readonly liked: ReadonlySet<string>;
  readonly disliked: ReadonlySet<string>;
  /** How strong the "no" of each skipped song is, from 0 to 1. */
  readonly skipped: ReadonlyMap<string, number>;
  readonly ended: ReadonlySet<string>;
}

export function tasteOf(events: readonly Happened[]): Taste {
  const liked = new Set<string>();
  const disliked = new Set<string>();
  const skipped = new Map<string, number>();
  const ended = new Set<string>();
  for (const { song, what, part = 0 } of events) {
    if (what === "up" || what === "down" || what === "none") {
      liked.delete(song);
      disliked.delete(song);
    }
    if (what === "up") liked.add(song);
    if (what === "down") disliked.add(song);
    // Later in a song, a skip says less.
    if (what === "skip") skipped.set(song, Math.max(0, 1 - part));
    if (what === "end") {
      ended.add(song);
      skipped.delete(song);
    }
  }
  return { liked, disliked, skipped, ended };
}

/** How much each thing counts. How close a sound is, is mostly between -3 and 3. */
const GENRE = 3;
const YEARS = 4;
/** With an artist or a song, the sound says more than the genre. */
const SAME_GENRE = 1;
const LIKED = 0.9;
const DISLIKED = 1;
const SKIPPED = 0.35;
const ENDED = 0.15;
/** An artist that was liked or disliked counts a little by itself. */
const ARTIST = 0.4;
/** Only this many of the last thumbs count, so that a station can change, and is fast. */
const LAST = 12;
/** Skips and songs that played to the end only count together. */
const LAST_MILD = 40;

export interface Fit {
  readonly score: number;
  readonly why: string;
}
export interface Ears {
  readonly library: Library;
  readonly sounds: Sounds;
  readonly genres: GenreWords;
}

type Close = (id: string) => number | undefined;
const last = <T>(all: Iterable<T>): readonly T[] => [...all].slice(-LAST);
/** The mean of the two highest. */
const topTwo = (values: readonly number[]): number => {
  let first = Number.NEGATIVE_INFINITY;
  let second = Number.NEGATIVE_INFINITY;
  for (const value of values) {
    if (value > first) [first, second] = [value, first];
    else if (value > second) second = value;
  }
  return second === Number.NEGATIVE_INFINITY ? first : (first + second) / 2;
};
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
export const yearsText = ({ from, to }: Years): string =>
  from === to ? String(from) : `${from}–${to}`;

/** The genres that at least half of the songs have. */
const usualGenres = (songs: readonly Song[]): readonly string[] => {
  const counts = new Map<string, number>();
  for (const genre of songs.flatMap(({ genres }) => genres)) {
    counts.set(genre, (counts.get(genre) ?? 0) + 1);
  }
  return [...counts].filter(([, count]) => count * 2 >= songs.length).map(([genre]) => genre);
};

/** Why a song fits by what Jellyfin knows about it. */
const byFacts = (song: Song, genre: number, inYears: number): string | undefined => {
  const name = genre > 0.5 ? capital(song.genres[0] ?? "") : "";
  if (inYears === 1) return name ? `${name}, ${song.year}` : `From ${song.year}`;
  return name || undefined;
};

/** Gives a function that says how well a song fits a station, and why. */
export function fits(
  { start }: Station,
  taste: Taste,
  { library, sounds, genres }: Ears,
): (song: Song) => Fit {
  const near = (ids: Iterable<string>): readonly { id: string; close: Close }[] =>
    last(ids).flatMap((id) => {
      const close = sounds.closeToSong(id);
      return close ? [{ id, close }] : [];
    });
  const beginnings: Close[] = [];
  let wanted: readonly string[] = [];
  let genreWeight = SAME_GENRE;
  let years: Years | undefined;
  let fromStart = "";
  if (start.kind === "words") {
    const { text, sound, soundOnly } = start;
    if (sound) beginnings.push(sounds.closeTo(`words ${text}`, () => sound));
    if (!soundOnly) ({ genres: wanted, years } = { years: undefined, ...start });
    genreWeight = GENRE;
    fromStart = `Sounds like “${text}”`;
  } else {
    const ids = start.kind === "song" ? [start.song] : start.songs;
    beginnings.push(...near(ids).map(({ close }) => close));
    const songs = ids.flatMap((id) => library.get(id) ?? []);
    wanted = usualGenres(songs).map((genre) => genre.toLowerCase());
    const [name = ""] = start.kind === "song" ? songs.map((song) => song.name) : [start.artist];
    fromStart = `Sounds like ${name}`;
  }
  // The genre of a song is known as a name here, and in words as single words.
  const genreOf =
    start.kind === "words"
      ? (song: Song) => (wanted.length ? genreFit(song, wanted, genres) : 0)
      : (song: Song) =>
          wanted.length
            ? wanted.filter((genre) => song.genres.some((one) => one.toLowerCase() === genre))
                .length / wanted.length
            : 0;

  const liked = near(taste.liked);
  const disliked = near(taste.disliked);
  const mild = (songs: Iterable<readonly [string, number]>) =>
    sounds.closeToAll(new Map([...songs].slice(-LAST_MILD)));
  const skipped = mild(taste.skipped);
  const ended = mild([...taste.ended].map((id) => [id, 1] as const));
  const artists = new Map<string, number>();
  const count = (ids: ReadonlySet<string>, by: number): void => {
    for (const id of ids) {
      const song = library.get(id);
      if (!song) continue;
      const { artist } = library.known(song);
      artists.set(artist, Math.max(-2, Math.min(1, (artists.get(artist) ?? 0) + by)));
    }
  };
  count(taste.liked, ARTIST);
  count(taste.disliked, -ARTIST);

  return (song) => {
    const { id } = song;
    const genre = genreOf(song);
    const inYears = years ? yearFit(song, years) : 0;
    const { artist } = library.known(song);
    let score = genreWeight * genre + YEARS * inYears + (artists.get(artist) ?? 0);
    let why = "";
    if (!sounds.has(id)) {
      // Nobody listened to it yet, so it is a guess, which should not win against what is known.
      score += genre - 1;
      return { score, why: byFacts(song, genre, inYears) ?? "A guess" };
    }
    const fromBeginning = beginnings.length ? topTwo(beginnings.map((close) => close(id) ?? 0)) : 0;
    score += fromBeginning;
    let best = 0;
    const pulls = liked.map(({ id: other, close }) => {
      const value = close(id) ?? 0;
      if (value > best && value > fromBeginning) {
        best = value;
        why = `Because you liked ${library.get(other)?.name ?? "another song"}`;
      }
      return value;
    });
    if (pulls.length) score += LIKED * Math.max(0, topTwo(pulls));
    let push = 0;
    for (const { close } of disliked) push = Math.max(push, DISLIKED * ((close(id) ?? 0) - 0.5));
    score -= push + SKIPPED * Math.max(0, (skipped?.(id) ?? 0) - 0.5);
    score += ENDED * Math.max(0, ended?.(id) ?? 0);
    if (!why && start.kind === "words") why = byFacts(song, genre, inYears) ?? "";
    if (!why && start.kind === "artist" && start.artist === song.artist) {
      why = "The artist of this station";
    }
    if (!why) why = fromBeginning > 0.5 ? fromStart : "Something a little different";
    return { score, why };
  };
}
