/** When a backup is made: by itself in a folder, or with a reminder where that is not possible. */
import {
  askToWrite,
  canUseFolders,
  chooseFolder,
  type Folder,
  mayWrite,
  readFrom,
  writeTo,
} from "../core/folder.ts";

/** How much there is to save. Each of them only grows. */
export interface Counts {
  readonly thumbs: number;
  readonly events: number;
  readonly songs: number;
}
/** What is remembered between visits. */
export interface Noted {
  /** When the last backup was made. */
  readonly savedAt?: number;
  /** What the listener does not have to be reminded of. */
  readonly known: Counts;
  /** What is in the file in the folder, and how to see that another device changed it. */
  readonly written?: Counts & { readonly size: number; readonly modified: number };
}
export interface BackupsOptions {
  readonly name: string;
  readonly folder: Folder | undefined;
  readonly noted: Noted | undefined;
  readonly counts: () => Counts;
  readonly make: () => Blob;
  /** Adds what is in a file to what is here. */
  readonly add: (file: Blob) => Promise<unknown>;
  readonly keep: (what: { folder: Folder | undefined } | { noted: Noted }) => void;
  readonly changed: () => void;
  readonly now?: () => number;
}

const MINUTE = 60_000;
/** Thumbs are saved soon. */
const SOON = 15 * MINUTE;
/** What played, and new songs in the index, can wait a little. */
const LATER = 60 * MINUTE;
/** The reminder comes after this many. */
export const MANY_THUMBS = 50;
export const MANY_SONGS = 5000;
const NOTHING: Counts = { thumbs: 0, events: 0, songs: 0 };

export class Backups {
  readonly #options: BackupsOptions;
  #noted: Noted;
  #important = false;
  #busy = false;
  #closed = false;
  folder: Folder | undefined;
  /** The browser wants to be asked again before the app may write. */
  paused = false;
  problem: string | undefined;
  readonly canUseFolders = canUseFolders();

  constructor(options: BackupsOptions) {
    this.#options = options;
    this.#noted = options.noted ?? { known: NOTHING };
    this.folder = options.folder;
  }
  get savedAt(): number | undefined {
    return this.#noted.savedAt;
  }
  /** What is new since the last backup, when it is time for a reminder. */
  get due(): { readonly thumbs: number; readonly songs: number } | undefined {
    if (this.folder && !this.problem) return undefined;
    const { thumbs, songs } = this.#options.counts();
    const { known } = this.#noted;
    const fresh = { thumbs: thumbs - known.thumbs, songs: songs - known.songs };
    return fresh.thumbs >= MANY_THUMBS || fresh.songs >= MANY_SONGS ? fresh : undefined;
  }
  /** A station was changed or deleted, which the counts do not show. */
  touch(): void {
    this.#important = true;
  }
  later(): void {
    this.#note({ ...this.#noted, known: this.#options.counts() });
  }
  /** The listener has saved a file. */
  saved(): void {
    const { counts, now = Date.now } = this.#options;
    this.#note({ ...this.#noted, savedAt: now(), known: counts() });
  }
  /** What came out of a file is in that file, so it needs no reminder. */
  opened(before: Counts): void {
    const after = this.#options.counts();
    const { known } = this.#noted;
    this.#note({
      ...this.#noted,
      known: {
        thumbs: known.thumbs + after.thumbs - before.thumbs,
        events: known.events + after.events - before.events,
        songs: known.songs + after.songs - before.songs,
      },
    });
  }

  // --- The folder ---

  async choose(): Promise<boolean> {
    const folder = await chooseFolder();
    if (!folder) return false;
    this.folder = folder;
    const { written: _, ...noted } = this.#noted;
    this.#noted = noted;
    this.#options.keep({ folder });
    await this.write();
    return !this.problem;
  }
  async allow(): Promise<void> {
    if (this.folder && (await askToWrite(this.folder))) await this.write();
    this.#options.changed();
  }
  forget(): void {
    this.folder = undefined;
    this.paused = false;
    this.problem = undefined;
    this.#options.keep({ folder: undefined });
    this.#options.changed();
  }
  close(): void {
    this.#closed = true;
  }
  /** Writes when it is time. Called about once a minute. */
  async tick(): Promise<void> {
    const { folder } = this;
    if (!folder || this.#busy || this.#closed) return;
    const { counts, now = Date.now } = this.#options;
    const { written, savedAt = 0 } = this.#noted;
    const { thumbs, events, songs } = counts();
    const since = now() - savedAt;
    const soon = this.#important || thumbs !== written?.thumbs;
    const some = events !== written?.events || songs !== written?.songs;
    if (written && !(soon && since >= SOON) && !(some && since >= LATER)) {
      const paused = !(await mayWrite(folder));
      if (paused === this.paused) return;
      this.paused = paused;
      this.#options.changed();
      return;
    }
    await this.write();
  }
  /** First takes what another device wrote into the same file, so that nothing is replaced. */
  async write(): Promise<void> {
    const { folder } = this;
    const { name, counts, make, add, changed, now = Date.now } = this.#options;
    if (!folder || this.#busy || this.#closed) return;
    this.#busy = true;
    try {
      this.paused = !(await mayWrite(folder));
      if (this.paused) return;
      const there = await readFrom(folder, name);
      const { written } = this.#noted;
      const isOurs = there?.size === written?.size && there?.lastModified === written?.modified;
      if (there?.size && !isOurs) await add(there);
      // Signing out, or another folder, can come in between.
      if (this.#closed || this.folder !== folder) return;
      const before = counts();
      this.#important = false;
      const { size, lastModified: modified } = await writeTo(folder, name, make());
      this.problem = undefined;
      this.#note({ savedAt: now(), known: before, written: { ...before, size, modified } });
    } catch (error) {
      console.warn("The backup could not be written.", error);
      this.#important = true;
      this.problem = error instanceof Error ? error.message : String(error);
    } finally {
      this.#busy = false;
      changed();
    }
  }
  #note(noted: Noted): void {
    this.#noted = noted;
    if (!this.#closed) this.#options.keep({ noted });
    this.#options.changed();
  }
}
