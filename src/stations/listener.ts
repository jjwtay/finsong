/** Goes through the library and has the model listen to each song, while the app is open. */
import { isOffline, NotNow } from "../core/offline.ts";
import type { Song } from "../core/song.ts";

export interface Steps {
  /** Gets the sound of a song, has the model listen, and saves the result. */
  readonly listen: (song: Song, signal: AbortSignal) => Promise<void>;
  /** Called after each song, and when something changed about the work. */
  readonly changed: () => void;
  readonly failed: (song: Song, reason: string) => void;
  readonly now?: () => number;
  readonly wait?: (milliseconds: number) => Promise<void>;
}

/** How many songs are on their way at the same time. */
const AT_ONCE = 3;
/** How many songs the speed is measured from. */
const MEASURED = 30;
const TRY_AGAIN = 20_000;

interface Wanted {
  readonly song: Song;
  readonly promise: PromiseWithResolvers<void>;
}

export class Listener {
  readonly #steps: Steps;
  readonly #wanted = new Map<string, Wanted>();
  readonly #busy = new Map<string, Promise<void>>();
  /** Songs that fit the station that plays, which go before the others. */
  #sooner: Song[] = [];
  #rest: Song[] = [];
  #left = new Set<string>();
  #running = false;
  #problem: string | undefined;
  #turn = 0;
  #times: number[] = [];
  #quit = new AbortController();

  constructor(steps: Steps) {
    this.#steps = steps;
  }

  get running(): boolean {
    return this.#running;
  }
  /** Why it waits, when something is missing. It tries again by itself. */
  get problem(): string | undefined {
    return this.#problem;
  }
  get left(): number {
    return this.#left.size;
  }
  /** Seconds for each song, as they come now, or nothing when it is not known yet. */
  get pace(): number | undefined {
    const [first] = this.#times;
    const last = this.#times.at(-1);
    if (!first || !last || this.#times.length < 5) return undefined;
    return (last - first) / 1000 / (this.#times.length - 1);
  }

  /** The songs that are still to do, in this order. */
  setWork(songs: readonly Song[]): void {
    this.#rest = [...songs];
    this.#left = new Set(songs.map(({ id }) => id));
    this.#sooner = this.#sooner.filter(({ id }) => this.#left.has(id));
    this.#steps.changed();
    this.#pump();
  }
  /** Songs that go before the others, since a station could use them. */
  prefer(songs: readonly Song[]): void {
    this.#sooner = songs.filter(({ id }) => this.#left.has(id));
  }
  start(): void {
    if (this.#running) return;
    this.#running = true;
    this.#times = [];
    this.#steps.changed();
    this.#pump();
  }
  /** Stops after the songs that are on their way. */
  pause(): void {
    this.#running = false;
    this.#steps.changed();
  }
  /** Stops at once, for good. */
  stop(): void {
    this.#running = false;
    this.#quit.abort();
    for (const { promise } of this.#wanted.values()) promise.reject(this.#quit.signal.reason);
    this.#wanted.clear();
  }
  /** Listens to a song now, also when it is paused. */
  hear(song: Song): Promise<void> {
    const busy = this.#busy.get(song.id);
    if (busy) return busy;
    let wanted = this.#wanted.get(song.id);
    if (!wanted) {
      wanted = { song, promise: Promise.withResolvers<void>() };
      this.#wanted.set(song.id, wanted);
      this.#pump();
    }
    return wanted.promise.promise;
  }

  #take(): { readonly song: Song; readonly promise?: PromiseWithResolvers<void> } | undefined {
    for (const [id, wanted] of this.#wanted) {
      this.#wanted.delete(id);
      return wanted;
    }
    if (!this.#running) return undefined;
    // Every third song is from the rest, so that it also gets to know the whole library.
    const first = this.#turn++ % 3 < 2 ? this.#sooner : this.#rest;
    for (const songs of [first, this.#rest, this.#sooner]) {
      for (let song = songs.shift(); song; song = songs.shift()) {
        if (this.#left.has(song.id) && !this.#busy.has(song.id)) return { song };
      }
    }
    return undefined;
  }
  #pump(): void {
    while (this.#busy.size < AT_ONCE && !this.#problem && !this.#quit.signal.aborted) {
      const job = this.#take();
      if (!job) return;
      const { song, promise } = job;
      const work = this.#one(song).finally(() => {
        this.#busy.delete(song.id);
        this.#pump();
      });
      this.#busy.set(song.id, work);
      work.then(promise?.resolve, promise ? promise.reject : () => {});
    }
  }
  async #one(song: Song): Promise<void> {
    const now = this.#steps.now ?? (() => performance.now());
    try {
      await this.#steps.listen(song, this.#quit.signal);
      this.#left.delete(song.id);
      this.#times = [...this.#times, now()].slice(-MEASURED);
    } catch (error) {
      if (this.#quit.signal.aborted) throw error;
      if (isOffline(error) || error instanceof NotNow) {
        this.#rest.unshift(song);
        void this.#tryAgain(error instanceof NotNow ? error.message : "Jellyfin does not answer.");
      } else {
        this.#left.delete(song.id);
        this.#steps.failed(song, error instanceof Error ? error.message : String(error));
      }
      throw error;
    } finally {
      this.#steps.changed();
    }
  }
  async #tryAgain(problem: string): Promise<void> {
    if (this.#problem) return;
    this.#problem = problem;
    this.#times = [];
    const wait =
      this.#steps.wait ?? ((time: number) => new Promise((resolve) => setTimeout(resolve, time)));
    await wait(TRY_AGAIN);
    this.#problem = undefined;
    this.#steps.changed();
    this.#pump();
  }
}
