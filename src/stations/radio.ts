/** Chooses what plays next, and never ends. */
import type { Song } from "../core/song.ts";
import { type Ears, fits, type Happened, type Station, tasteOf, type What } from "./station.ts";

export interface Entry {
  /** Different for each place in a queue, also for the same song. */
  readonly id: number;
  readonly song: Song;
  readonly why: string;
  /** Who wants it. What the listener chose stays when the station learns something new. */
  readonly by: "station" | "listener";
}

/** How many songs are queued. */
export const AHEAD = 6;
/** One of this many of the best songs is drawn. */
const BEST = 30;
/** An artist has to wait for this many other songs. */
const ARTIST_GAP = 4;
/** A song does not come again in a station before this many others, if there are enough. */
const SONG_GAP = 120;
const HOUR = 3_600_000;

export interface RadioOptions {
  readonly ears: () => Ears;
  /** Everything that happened so far, the oldest first. */
  readonly events: () => readonly Happened[];
  readonly record: (station: Station, song: Song, what: What, part?: number) => void;
  readonly random?: () => number;
  readonly now?: () => number;
}

export class Radio {
  readonly #options: RadioOptions;
  readonly #random: () => number;
  #ids = 0;
  station: Station | undefined;
  current: Entry | undefined;
  queue: readonly Entry[] = [];

  constructor(options: RadioOptions) {
    this.#options = options;
    this.#random = options.random ?? Math.random;
  }

  /** Starts a station, maybe with a song that plays first. */
  start(station: Station, first?: { readonly song: Song; readonly why: string }): void {
    this.station = station;
    this.queue = [];
    this.current = first && this.#entry(first.song, first.why, "station");
    if (this.current) this.refill();
    else this.next();
  }
  /** Goes on where it was, after the app was closed. */
  restore(
    station: Station,
    song: Song,
    why: string,
    queue: readonly Pick<Entry, "song" | "why" | "by">[],
  ): void {
    this.station = station;
    this.current = this.#entry(song, why, "station");
    this.queue = queue.map((one) => this.#entry(one.song, one.why, one.by));
    this.refill();
  }
  next(): Entry | undefined {
    this.refill();
    const [next, ...queue] = this.queue;
    if (!next) return undefined;
    this.current = next;
    this.queue = queue;
    this.refill();
    return next;
  }
  /** Keeps a few songs ahead. */
  refill(): void {
    if (this.queue.length < AHEAD) {
      this.queue = [...this.queue, ...this.#draw(AHEAD - this.queue.length)];
    }
  }
  /** Chooses again, after the station learned something. The next song is loaded, so it stays. */
  retune(): void {
    const disliked = this.station ? tasteOf(this.#mine()).disliked : new Set<string>();
    this.queue = this.queue.filter(
      ({ song, by }, n) => !disliked.has(song.id) && (by === "listener" || n === 0),
    );
    this.refill();
  }
  get thumb(): "up" | "down" | undefined {
    const id = this.current?.song.id ?? "";
    const { liked, disliked } = tasteOf(this.#mine());
    return liked.has(id) ? "up" : disliked.has(id) ? "down" : undefined;
  }
  record(what: What, song = this.current?.song, part?: number): void {
    if (this.station && song) this.#options.record(this.station, song, what, part);
  }
  remove(id: number): void {
    this.queue = this.queue.filter((entry) => entry.id !== id);
    this.refill();
  }
  /** Moves a song to the front of the queue. */
  playNext(id: number): void {
    const entry = this.queue.find((one) => one.id === id);
    if (!entry) return;
    const rest = this.queue.filter((one) => one !== entry);
    this.queue = [this.#entry(entry.song, entry.why, "listener"), ...rest];
  }

  #entry(song: Song, why: string, by: Entry["by"]): Entry {
    return { id: this.#ids++, song, why, by };
  }
  #mine(): readonly Happened[] {
    return this.#options.events().filter(({ station }) => station === this.station?.id);
  }
  /** How much a song has to wait, since it played not long ago. */
  #waits(): (id: string) => number {
    const now = (this.#options.now ?? Date.now)();
    const latest = new Map<string, number>();
    for (const { song, at, what } of this.#options.events()) {
      if (what === "play") latest.set(song, at);
    }
    return (id) => {
      const at = latest.get(id);
      if (at === undefined) return 0;
      const hours = (now - at) / HOUR;
      return hours < 2 ? 4 : hours < 24 ? 2 : hours < 72 ? 0.7 : 0;
    };
  }
  #draw(count: number): readonly Entry[] {
    const { station } = this;
    if (!station) return [];
    const ears = this.#options.ears();
    const { library } = ears;
    const mine = this.#mine();
    const taste = tasteOf(mine);
    const fit = fits(station, taste, ears);
    const waits = this.#waits();
    const ranked = library.songs
      .filter(({ id }) => !taste.disliked.has(id))
      .map((song) => {
        const { score, why } = fit(song);
        return { song, why, score: score - waits(song.id) };
      })
      .toSorted((a, b) => b.score - a.score);

    const played = mine
      .filter(({ what }) => what === "play")
      .flatMap(({ song }) => library.get(song) ?? []);
    const before = [
      ...played,
      ...(this.current ? [this.current.song] : []),
      ...this.queue.map(({ song }) => song),
    ];
    const gap = Math.min(SONG_GAP, Math.floor(library.songs.length / 2));
    const titles = before.slice(-gap || before.length).map((song) => library.known(song).title);
    const artists = before.slice(-ARTIST_GAP).map((song) => library.known(song).artist);
    const now = [...(this.current ? [this.current] : []), ...this.queue].map(({ song }) => song.id);

    const drawn: Entry[] = [];
    while (drawn.length < count) {
      const isNew = ({ song }: { song: Song }): boolean => !now.includes(song.id);
      const titleIsNew = ({ song }: { song: Song }): boolean =>
        !titles.includes(library.known(song).title);
      const artistIsNew = ({ song }: { song: Song }): boolean =>
        !artists.slice(-ARTIST_GAP).includes(library.known(song).artist);
      // When good matches run out it takes what is further away, and at last it repeats.
      const rules = [[isNew, titleIsNew, artistIsNew], [isNew, titleIsNew], [isNew], []];
      const taken = new Set(drawn.map(({ song }) => song.id));
      let best: typeof ranked = [];
      for (const rule of rules) {
        best = [];
        for (const one of ranked) {
          if (best.length === BEST) break;
          if (!taken.has(one.song.id) && rule.every((ask) => ask(one))) best.push(one);
        }
        if (best.length) break;
      }
      const one = this.#pick(best);
      if (!one) break;
      const { artist, title } = library.known(one.song);
      titles.push(title);
      artists.push(artist);
      drawn.push(this.#entry(one.song, one.why, "station"));
    }
    return drawn;
  }
  /** Draws by chance, where a better song has a better chance. */
  #pick<T extends { readonly score: number }>(from: readonly T[]): T | undefined {
    const top = from[0]?.score ?? 0;
    const chances = from.map(({ score }) => Math.exp(1.5 * (score - top)));
    let at = this.#random() * chances.reduce((sum, chance) => sum + chance, 0);
    return from.find((_, n) => (at -= chances[n] ?? 0) <= 0) ?? from[0];
  }
}
