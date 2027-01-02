/** All songs of the library, in memory, with what is needed to search and compare them fast. */
import type { Song } from "./song.ts";
import { mainArtist, wordsOf } from "./words.ts";

export interface Known {
  /** The main artist, in the same spelling for a band and its guests. */
  readonly artist: string;
  /** The same for a song that is on more than one album. */
  readonly title: string;
  readonly search: string;
}

export class Library {
  readonly songs: readonly Song[];
  readonly #byId: ReadonlyMap<string, Song>;
  readonly #known: ReadonlyMap<string, Known>;
  readonly #byArtist = new Map<string, Song[]>();

  constructor(songs: readonly Song[]) {
    this.songs = songs;
    this.#byId = new Map(songs.map((song) => [song.id, song]));
    const artists = new Map<string, string>();
    const artistOf = (name: string): string => {
      let artist = artists.get(name);
      if (artist === undefined) artists.set(name, (artist = mainArtist(name)));
      return artist;
    };
    this.#known = new Map(
      songs.map((song) => {
        const artist = artistOf(song.artist);
        const title = `${artist}\n${wordsOf(song.name.replaceAll(/[([].*?[)\]]/g, " ")).join(" ") || song.name}`;
        const search = ` ${wordsOf(`${song.name} ${song.artist}`).join(" ")}`;
        const others = this.#byArtist.get(artist);
        if (others) others.push(song);
        else this.#byArtist.set(artist, [song]);
        return [song.id, { artist, title, search }];
      }),
    );
  }

  get(id: string): Song | undefined {
    return this.#byId.get(id);
  }
  known({ id }: Song): Known {
    return this.#known.get(id) ?? { artist: "", title: id, search: "" };
  }
  /** The main artists, as `id` the spelling that `songsOf` knows. */
  get artists(): readonly { readonly id: string; readonly name: string }[] {
    return [...this.#byArtist].map(([id, songs]) => {
      // The shortest spelling is the one without a guest.
      const name = songs.reduce(
        (least, { artist }) => (artist.length < least.length ? artist : least),
        songs[0]?.artist ?? id,
      );
      return { id, name };
    });
  }
  songsOf(artist: string): readonly Song[] {
    return this.#byArtist.get(artist) ?? [];
  }
  /** Songs whose name and artist have all the words, where words may be unfinished. */
  find(text: string, most: number): readonly Song[] {
    const words = wordsOf(text);
    if (!words.length) return [];
    const found: { readonly song: Song; readonly rank: number }[] = [];
    const whole = words.join(" ");
    for (const song of this.songs) {
      const { search } = this.known(song);
      if (!words.every((word) => search.includes(` ${word}`))) continue;
      const rank = search.startsWith(` ${whole}`) ? 0 : search.includes(` ${whole}`) ? 1 : 2;
      found.push({ song, rank });
    }
    const titles = new Set<string>();
    return found
      .toSorted((a, b) => a.rank - b.rank || a.song.name.length - b.song.name.length)
      .filter(({ song }) => {
        const { title } = this.known(song);
        return !titles.has(title) && titles.add(title);
      })
      .slice(0, most)
      .map(({ song }) => song);
  }
}
