/** Finds what the model cannot hear in a theme: names of artists, genres and years. */
import type { Song } from "../core/song.ts";
import { nameOf, wordsOf } from "../core/words.ts";

export interface Artist {
  readonly id: string;
  readonly name: string;
}
export interface Years {
  readonly from: number;
  readonly to: number;
}
export interface Understood {
  readonly artist?: Artist;
  /** Words that are in the genres of the library. */
  readonly genres: readonly string[];
  readonly years?: Years;
}

/** How often each word is in the genres of the songs, out of how many songs. */
export interface GenreWords {
  readonly songs: number;
  readonly counts: ReadonlyMap<string, number>;
}

/** Words that say nothing about the music. */
const EMPTY = new Set(
  "a an and by for from in like mix music of or radio similar some song songs sounds station that the to with".split(
    " ",
  ),
);
/** Words that are only about a genre next to another word that is, as in "hard rock". */
const BESIDE = new Set(
  "adult album alternative classic contemporary easy hard heavy modern new old other progressive soft southern world".split(
    " ",
  ),
);
const DECADES: Readonly<Record<string, number>> = {
  fifties: 1950,
  sixties: 1960,
  seventies: 1970,
  eighties: 1980,
  nineties: 1990,
};

const genreWords = new Map<string, readonly string[]>();
/** The words of a genre. There are few genres and many songs, so they are kept. */
const wordsOfGenre = (genre: string): readonly string[] => {
  let words = genreWords.get(genre);
  if (!words) genreWords.set(genre, (words = wordsOf(genre)));
  return words;
};

/** Counts the words of all genres, to know which there are and which are rare. */
export function countGenres(songs: readonly Song[]): GenreWords {
  const counts = new Map<string, number>();
  for (const { genres } of songs) {
    for (const word of new Set(genres.flatMap(wordsOfGenre))) {
      if (!EMPTY.has(word)) counts.set(word, (counts.get(word) ?? 0) + 1);
    }
  }
  return { songs: songs.length, counts };
}

/** The years that a text is about, such as "90's", "nineties", "1990s" or "1994". */
export function yearsIn(text: string): Years | undefined {
  const words = wordsOf(text);
  for (const word of words) {
    const decade = DECADES[word];
    if (decade) return { from: decade, to: decade + 9 };
    const [, century, tens] = /^(19|20)?(\d0)s$/.exec(word) ?? [];
    if (tens) {
      const from = Number(`${century ?? (Number(tens) >= 30 ? "19" : "20")}${tens}`);
      return { from, to: from + 9 };
    }
    if (/^(19[3-9]|20[0-4])\d$/.test(word)) return { from: Number(word), to: Number(word) };
  }
  return undefined;
}

/** How many letters have to change, where two letters that changed places are one change. */
export function distance(one: string, other: string): number {
  let before: number[] = [];
  let last = Array.from({ length: other.length + 1 }, (_, n) => n);
  for (let i = 1; i <= one.length; i++) {
    const now = [i];
    for (let j = 1; j <= other.length; j++) {
      const same = one[i - 1] === other[j - 1];
      let least = Math.min(
        (last[j] ?? 0) + 1,
        (now[j - 1] ?? 0) + 1,
        (last[j - 1] ?? 0) + (same ? 0 : 1),
      );
      const swapped = one[i - 1] === other[j - 2] && one[i - 2] === other[j - 1];
      if (i > 1 && j > 1 && swapped) least = Math.min(least, (before[j - 2] ?? 0) + 1);
      now.push(least);
    }
    before = last;
    last = now;
  }
  return last[other.length] ?? 0;
}

/** The artist that a text names, also with a small mistake in a name that is long enough. */
export function artistIn(text: string, artists: readonly Artist[]): Artist | undefined {
  const asked = text.replace(
    /^\s*((songs?|music|artists?|something)\s+)?(like|similar to|by)\s+/i,
    "",
  );
  const wanted =
    nameOf(asked.replace(/\s+(radio|station|music|songs?|mix)\s*$/i, "")) || nameOf(text);
  const allowed = wanted.length < 6 ? 0 : wanted.length < 10 ? 1 : 2;
  let best: { readonly artist: Artist; readonly mistakes: number } | undefined;
  for (const artist of artists) {
    const name = nameOf(artist.name);
    if (Math.abs(name.length - wanted.length) > allowed) continue;
    const mistakes = distance(wanted, name);
    if (mistakes <= allowed && mistakes < (best?.mistakes ?? Number.POSITIVE_INFINITY)) {
      best = { artist, mistakes };
    }
  }
  return best?.artist;
}

/** What a theme names, next to how it should sound. */
export function understand(
  text: string,
  artists: readonly Artist[],
  { counts }: GenreWords,
): Understood {
  const years = yearsIn(text);
  const words = wordsOf(text).filter((word) => !EMPTY.has(word) && !yearsIn(word));
  const known = words.filter((word) => counts.has(word));
  const genres = known.some((word) => !BESIDE.has(word)) ? [...new Set(known)] : [];
  // "Rock" is the genre, also when an artist has that name.
  const onlyGenres = words.length > 0 && words.every((word) => known.includes(word));
  const artist = onlyGenres && genres.length ? undefined : artistIn(text, artists);
  if (artist) return { artist, genres: [] };
  return { genres, ...(years && { years }) };
}

/** From 0 to 1: how well the genres of a song have the words. A rare word counts for more. */
export function genreFit(
  song: Song,
  wanted: readonly string[],
  { songs, counts }: GenreWords,
): number {
  let sum = 0;
  let most = 0;
  for (const word of wanted) {
    const weight = Math.log(1 + songs / (counts.get(word) ?? 1));
    most += weight;
    if (song.genres.some((genre) => wordsOfGenre(genre).includes(word))) sum += weight;
  }
  return most ? sum / most : 0;
}

/** From 0 to 1: whether a song is from the years, or close to them. */
export function yearFit({ year }: Pick<Song, "year">, { from, to }: Years): number {
  if (!year) return 0;
  const away = Math.max(from - year, year - to, 0);
  return away === 0 ? 1 : away <= 2 ? 0.4 : 0;
}
