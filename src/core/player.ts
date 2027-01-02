/**
 * Plays songs one after another, without a silence between them.
 *
 * In a silence, Android puts a page to sleep when the phone is locked, and then no next song
 * begins. So there are two players that take turns, the next songs are in memory before they are
 * needed, and the next one starts just before the last one ends.
 */
import { isOffline } from "./offline.ts";
import type { Song } from "./song.ts";

/** Where the sound comes from. */
export interface Sources {
  /** An address that starts at once, for a song that was not loaded ahead. */
  readonly address: (song: Song) => string;
  readonly file: (song: Song, signal: AbortSignal) => Promise<ArrayBuffer>;
  /** For files that the browser cannot play. */
  readonly converted: (song: Song, signal: AbortSignal) => Promise<ArrayBuffer>;
}
export interface PlayerEvents {
  /** The song is about to end, or has ended. The next one should play now. */
  readonly onEnd: () => void;
  /** Something that is shown has changed: the time, or whether it plays. */
  readonly onChange: () => void;
  readonly onFail: (song: Song, error: unknown) => void;
}

/** The next song begins this many seconds before the end, so that it is never silent. */
const OVERLAP = 0.6;
/** After this many milliseconds, a song that could not be loaded ahead is tried again. */
const TRY_AGAIN = 5000;

interface Loaded {
  readonly song: Song;
  readonly quit: AbortController;
  readonly file: Promise<ArrayBuffer>;
}

/** Opens an address. Gives an `AbortError` when another one took its place meanwhile. */
const opened = (element: HTMLAudioElement, address: string): Promise<void> =>
  new Promise((resolve, reject) => {
    const quit = new AbortController();
    const { signal } = quit;
    const done = (finish: () => void) => () => {
      quit.abort();
      if (element.src === address) finish();
      else reject(new DOMException("", "AbortError"));
    };
    element.addEventListener("loadedmetadata", done(resolve), { signal });
    element.addEventListener(
      "error",
      done(() => reject(new Error(element.error?.message || "It cannot be played."))),
      { signal },
    );
    element.src = address;
  });

export class Player {
  readonly #sources: Sources;
  readonly #events: PlayerEvents;
  readonly #elements: readonly [HTMLAudioElement, HTMLAudioElement];
  #current = 0;
  #song: Song | undefined;
  /** Counts up with each song, so that an older request notices that it is too late. */
  #turn = 0;
  #loading = false;
  #wanted = false;
  #ending = false;
  /** The song could not be played, and the player still has the one before it. */
  #broken = false;
  #next: readonly Song[] = [];
  #files = new Map<string, Loaded>();
  #prepared: { readonly song: Song; ready: boolean } | undefined;

  constructor(
    sources: Sources,
    events: PlayerEvents,
    make: () => HTMLAudioElement = () => new Audio(),
  ) {
    this.#sources = sources;
    this.#events = events;
    this.#elements = [make(), make()];
    for (const element of this.#elements) this.#watch(element);
  }

  get song(): Song | undefined {
    return this.#song;
  }
  /** The song could not be played. */
  get broken(): boolean {
    return this.#broken;
  }
  get loading(): boolean {
    return this.#loading;
  }
  /** Whether it plays, or will as soon as the song is there. */
  get playing(): boolean {
    return this.#wanted;
  }
  get seconds(): number {
    return this.#loading || this.#broken ? 0 : this.#element.currentTime;
  }
  get duration(): number {
    const { duration } = this.#element;
    return !this.#loading && !this.#broken && Number.isFinite(duration) && duration > 0
      ? duration
      : (this.#song?.seconds ?? 0);
  }

  /** Plays a song now. What played before goes on until the new song is there. */
  async play(song: Song, from = 0): Promise<void> {
    const turn = ++this.#turn;
    this.#song = song;
    this.#loading = true;
    this.#broken = false;
    this.#wanted = true;
    this.#events.onChange();
    const before = this.#element;
    const element = this.#other;
    try {
      const prepared = this.#prepared;
      this.#prepared = undefined;
      if (!(prepared?.ready && prepared.song.id === song.id)) await this.#open(element, song, turn);
      if (turn !== this.#turn) return;
      if (from > 0) element.currentTime = from;
      // Somebody may have pressed pause while it was loading.
      if (this.#wanted) await element.play();
      if (turn !== this.#turn) return;
      before.pause();
      this.#current = 1 - this.#current;
      this.#loading = false;
      this.#ending = false;
      this.#forget(song.id);
      this.#events.onChange();
    } catch (error) {
      if (turn !== this.#turn) return;
      this.#loading = false;
      before.pause();
      if (error instanceof DOMException && error.name === "NotAllowedError") {
        // The browser wants a tap first. The song is ready for it.
        this.#current = 1 - this.#current;
        this.#ending = false;
        this.#wanted = false;
        this.#events.onChange();
        return;
      }
      this.#broken = true;
      this.#wanted = false;
      this.#events.onFail(song, error);
    }
  }

  /** Loads the songs that come next, the first of them ready to start. */
  prepare(next: readonly Song[]): void {
    this.#next = next;
    const wanted = new Set(next.map(({ id }) => id));
    for (const [id, { quit }] of this.#files) {
      if (!wanted.has(id)) {
        quit.abort();
        this.#files.delete(id);
      }
    }
    for (const song of next) void this.#file(song).catch(() => {});
    const [first] = next;
    if (this.#loading || !first || this.#prepared?.song.id === first.id) return;
    const prepared = { song: first, ready: false };
    this.#prepared = prepared;
    const element = this.#other;
    this.#fromFile(element, first, () => this.#prepared === prepared).then(
      () => {
        prepared.ready = true;
      },
      () => {
        // It is tried again when its turn comes.
        if (this.#prepared === prepared) this.#prepared = undefined;
        setTimeout(() => {
          if (this.#next === next && !this.#loading) this.prepare(next);
        }, TRY_AGAIN);
      },
    );
  }

  pause(): void {
    this.#wanted = false;
    if (!this.#loading) this.#element.pause();
    else for (const element of this.#elements) element.pause();
    this.#events.onChange();
  }
  async resume(): Promise<void> {
    if (this.#broken && this.#song) return this.play(this.#song);
    this.#wanted = true;
    this.#events.onChange();
    if (this.#loading) return;
    try {
      await this.#element.play();
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      this.#wanted = false;
      this.#events.onChange();
    }
  }
  seek(seconds: number): void {
    if (this.#loading || this.#broken) return;
    this.#ending = false;
    this.#element.currentTime = seconds;
    this.#events.onChange();
  }
  stop(): void {
    this.#turn++;
    this.#wanted = false;
    this.#loading = false;
    this.#broken = false;
    this.#song = undefined;
    this.#prepared = undefined;
    this.prepare([]);
    for (const element of this.#elements) element.pause();
    this.#events.onChange();
  }

  get #element(): HTMLAudioElement {
    return this.#elements[this.#current] as HTMLAudioElement;
  }
  get #other(): HTMLAudioElement {
    return this.#elements[1 - this.#current] as HTMLAudioElement;
  }
  #file(song: Song): Promise<ArrayBuffer> {
    const known = this.#files.get(song.id);
    if (known) return known.file;
    const quit = new AbortController();
    const file = this.#sources.file(song, quit.signal);
    const entry = { song, quit, file };
    this.#files.set(song.id, entry);
    file.catch(() => {
      if (this.#files.get(song.id) === entry) this.#files.delete(song.id);
    });
    return file;
  }
  #forget(id: string): void {
    this.#files.delete(id);
  }
  async #set(element: HTMLAudioElement, address: string): Promise<void> {
    if (element.src.startsWith("blob:")) URL.revokeObjectURL(element.src);
    await opened(element, address);
  }
  async #fromFile(
    element: HTMLAudioElement,
    song: Song,
    stillWanted: () => boolean,
  ): Promise<void> {
    const set = async (bytes: ArrayBuffer): Promise<void> => {
      if (!stillWanted()) throw new DOMException("", "AbortError");
      await this.#set(element, URL.createObjectURL(new Blob([bytes])));
    };
    try {
      await set(await this.#file(song));
    } catch (error) {
      if (!stillWanted() || isOffline(error)) throw error;
      const { signal } = this.#files.get(song.id)?.quit ?? new AbortController();
      await set(await this.#sources.converted(song, signal));
    }
  }
  /** Opens a song that was not prepared: from its address, which starts at once, or else its file. */
  async #open(element: HTMLAudioElement, song: Song, turn: number): Promise<void> {
    try {
      await this.#set(element, this.#sources.address(song));
    } catch (error) {
      if (turn !== this.#turn) throw error;
      await this.#fromFile(element, song, () => turn === this.#turn);
    }
  }
  #watch(element: HTMLAudioElement): void {
    const isCurrent = (): boolean => element === this.#element && !this.#loading && !this.#broken;
    const end = (): void => {
      if (this.#ending) return;
      this.#ending = true;
      this.#events.onEnd();
    };
    element.addEventListener("timeupdate", () => {
      if (!isCurrent()) return;
      this.#events.onChange();
      const left = element.duration - element.currentTime;
      if (this.#prepared?.ready && !element.paused && left < OVERLAP) end();
    });
    element.addEventListener("ended", () => isCurrent() && end());
    // Android pauses for a phone call, and headphones have buttons of their own.
    element.addEventListener("pause", () => {
      if (!isCurrent() || element.ended || !this.#wanted) return;
      this.#wanted = false;
      this.#events.onChange();
    });
    element.addEventListener("play", () => {
      if (!isCurrent() || this.#wanted) return;
      this.#wanted = true;
      this.#events.onChange();
    });
  }
}
