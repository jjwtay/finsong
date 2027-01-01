/**
 * Two ways to play songs one after another without a silence between them.
 * In a silence, Android may put the page to sleep, and then no next song begins.
 * In both, the next songs are in memory before they are needed.
 */
import { type Session, shortPart, type Song, wholeFile } from "../../trial/src/jellyfin.ts";

/** `players`: two players that take turns. `stream`: all songs become one long sound. */
export type Way = "players" | "stream";
export interface Options {
  readonly session: Session;
  readonly songs: readonly Song[];
  /** Plays only the last seconds of each song. */
  readonly last?: number;
  readonly onSong: (song: number) => void;
  /** The song after the one that plays is in memory. */
  readonly onReady: (song: number) => void;
  /** The sound stopped, since the next song was not there in time. */
  readonly onSilence: (song: number) => void;
  /** The sound goes on after a silence within the long sound. */
  readonly onResumed: (song: number) => void;
  readonly onDone: () => void;
  readonly onError: (error: unknown) => void;
}
export interface Player {
  play(): Promise<void>;
  pause(): void;
  next(): void;
  stop(): void;
}

/** How many songs are loaded before they are needed. */
const AHEAD = 2;
/** The next song begins this many seconds before the end, so that it is never silent. */
const OVERLAP = 0.6;
/** How many bytes are added to the long sound at once. */
const CHUNK = 128 * 1024;

const once = (target: EventTarget, good: string): Promise<void> =>
  new Promise((resolve, reject) => {
    const quit = new AbortController();
    const { signal } = quit;
    target.addEventListener(good, () => (quit.abort(), resolve()), { signal });
    target.addEventListener(
      "error",
      () => {
        quit.abort();
        reject(new Error((target as HTMLAudioElement).error?.message || "The sound has an error."));
      },
      { signal },
    );
  });

/** The time at which a song starts, when only its last seconds are played. */
export const startOf = (seconds: number, last?: number): number =>
  last && Number.isFinite(seconds) ? Math.max(0, seconds - last) : 0;

export function twoPlayers(options: Options): Player {
  const { session, songs, last, onSong, onReady, onSilence, onDone, onError } = options;
  const quit = new AbortController();
  const { signal } = quit;
  const players = [new Audio(), new Audio()] as const;
  const files = new Map<number, Promise<ArrayBuffer>>();
  let at = 0;
  let changing = false;
  let prepared: { readonly song: number; readonly ready: Promise<HTMLAudioElement> } | undefined;

  const playerOf = (song: number): HTMLAudioElement => (song % 2 ? players[1] : players[0]);
  const load = (n: number): Promise<ArrayBuffer> | undefined => {
    const song = songs[n];
    if (!song) return undefined;
    let file = files.get(n);
    if (!file) {
      file = wholeFile(session, song, signal);
      files.set(n, file);
      // It is asked for again when it is needed.
      file.catch(() => files.delete(n));
    }
    return file;
  };
  const open = async (player: HTMLAudioElement, bytes: ArrayBuffer): Promise<void> => {
    if (player.src) URL.revokeObjectURL(player.src);
    player.src = URL.createObjectURL(new Blob([bytes]));
    await once(player, "loadedmetadata");
  };
  /** Puts a song in the player that is not in use, at the right place. */
  const prepare = (n: number): Promise<HTMLAudioElement> => {
    if (prepared?.song === n) return prepared.ready;
    const ready = (async () => {
      const song = songs[n];
      const player = playerOf(n);
      const bytes = await load(n);
      if (!song || !bytes) throw new Error("There is no such song.");
      try {
        await open(player, bytes);
      } catch {
        // The browser does not know this kind of file, so Jellyfin has to convert it.
        await open(player, await shortPart(session, song, 0, song.seconds, signal));
      }
      const start = startOf(player.duration, last);
      if (start) player.currentTime = start;
      return player;
    })();
    prepared = { song: n, ready };
    ready.then(
      () => n > 0 && !signal.aborted && onReady(n),
      () => {
        if (prepared?.song === n) prepared = undefined;
      },
    );
    return ready;
  };
  const go = async (n: number): Promise<void> => {
    if (changing || signal.aborted) return;
    if (n >= songs.length) {
      onDone();
      return;
    }
    changing = true;
    try {
      const player = await prepare(n);
      await player.play();
      if (n > 0) playerOf(n - 1).pause();
      at = n;
      files.delete(n - 1);
      onSong(n);
    } finally {
      changing = false;
    }
    if (n + 1 < songs.length) void prepare(n + 1).catch(() => {});
    for (let more = 2; more <= AHEAD; more++) void load(n + more)?.catch(() => {});
  };
  const change = (): void =>
    void go(at + 1).catch((error: unknown) => {
      if (!signal.aborted) onError(error);
    });
  for (const player of players) {
    const isCurrent = (): boolean => player === playerOf(at);
    player.addEventListener("timeupdate", () => {
      const left = player.duration - player.currentTime;
      // The last song plays to its end.
      if (isCurrent() && !player.paused && left < OVERLAP && at + 1 < songs.length) change();
    });
    player.addEventListener("ended", () => {
      if (signal.aborted || !isCurrent()) return;
      if (at + 1 < songs.length) onSilence(at);
      change();
    });
  }
  return {
    play: () => (prepared ? playerOf(at).play() : go(0)),
    pause: () => playerOf(at).pause(),
    next: change,
    stop: () => {
      quit.abort();
      for (const player of players) player.pause();
    },
  };
}

export function oneStream(options: Options): Player {
  const { session, songs, last, onSong, onReady, onSilence, onResumed, onDone, onError } = options;
  const quit = new AbortController();
  const { signal } = quit;
  const audio = new Audio();
  const source = new MediaSource();
  /** Where each song begins in the long sound, in seconds. */
  const starts: number[] = [];
  const files = new Map<number, Promise<ArrayBuffer>>();
  let buffer: SourceBuffer | undefined;
  let adding = 0;
  let offset = 0;
  let bytes: ArrayBuffer | undefined;
  let at = -1;
  let wantsNext = false;
  let asking = false;
  let silent = false;

  const fail = (error: unknown): void => {
    if (!signal.aborted) onError(error);
  };
  const load = (n: number): Promise<ArrayBuffer> | undefined => {
    const song = songs[n];
    if (!song) return undefined;
    let file = files.get(n);
    if (!file) {
      const start = startOf(song.seconds, last);
      file = shortPart(session, song, start, song.seconds - start, signal);
      files.set(n, file);
      file.catch(() => files.delete(n));
    }
    return file;
  };
  const end = (): number =>
    buffer?.buffered.length ? buffer.buffered.end(buffer.buffered.length - 1) : 0;
  /** Adds more sound, when there is less than a minute and a half left. */
  const fill = async (): Promise<void> => {
    if (!buffer || buffer.updating || asking || signal.aborted || source.readyState !== "open")
      return;
    if (end() - audio.currentTime > 90) return;
    if (adding >= songs.length) {
      source.endOfStream();
      return;
    }
    if (!bytes) {
      asking = true;
      try {
        bytes = await load(adding);
      } finally {
        asking = false;
      }
      for (let more = 1; more <= AHEAD; more++) void load(adding + more)?.catch(() => {});
      if (!bytes || signal.aborted) return;
    }
    if (offset === 0) starts[adding] = end();
    try {
      buffer.appendBuffer(bytes.slice(offset, offset + CHUNK));
    } catch (error) {
      // The memory for sound is full. It is tried again when more was played.
      if (error instanceof DOMException && error.name === "QuotaExceededError") return;
      throw error;
    }
    offset += CHUNK;
    if (offset < bytes.byteLength) return;
    files.delete(adding);
    adding += 1;
    offset = 0;
    bytes = undefined;
  };
  const follow = (): void => {
    if (signal.aborted) return;
    fill().catch(fail);
    const start = starts[at + 1];
    if (start === undefined || end() <= start) return;
    if (wantsNext) {
      wantsNext = false;
      audio.currentTime = start + 0.01;
    }
    if (audio.currentTime >= start && !audio.paused) {
      at += 1;
      onSong(at);
      if (starts[at + 1] !== undefined) onReady(at + 1);
    }
  };
  source.addEventListener("sourceopen", () => {
    if (buffer) return;
    try {
      buffer = source.addSourceBuffer("audio/mpeg");
    } catch (error) {
      fail(error);
      return;
    }
    buffer.addEventListener("updateend", () => {
      const next = starts[at + 1];
      if (at >= 0 && offset === 0 && adding === at + 2 && next !== undefined) onReady(at + 1);
      follow();
    });
    follow();
  });
  audio.addEventListener("timeupdate", follow);
  audio.addEventListener("playing", () => {
    if (silent && !signal.aborted) onResumed(at);
    silent = false;
    follow();
  });
  audio.addEventListener("waiting", () => {
    // Going to the next song is also a short wait, but not a silence that somebody has to wait for.
    if (at >= 0 && !audio.seeking && !signal.aborted) {
      silent = true;
      onSilence(at);
    }
    follow();
  });
  audio.addEventListener("ended", () => !signal.aborted && onDone());
  audio.src = URL.createObjectURL(source);
  return {
    play: () => audio.play(),
    pause: () => audio.pause(),
    next: () => {
      if (at + 1 >= songs.length) {
        onDone();
        return;
      }
      wantsNext = true;
      follow();
    },
    stop: () => {
      quit.abort();
      audio.pause();
      URL.revokeObjectURL(audio.src);
    },
  };
}
