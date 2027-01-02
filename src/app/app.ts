/** Everything that the app does, without how it looks. The pages read it, and call it. */
import * as jellyfin from "../core/jellyfin.ts";
import type { Session } from "../core/jellyfin.ts";
import type { Folder } from "../core/folder.ts";
import { Library } from "../core/library.ts";
import { showOnLockScreen, showStateOnLockScreen } from "../core/lockscreen.ts";
import { isOffline, NotNow } from "../core/offline.ts";
import { Player } from "../core/player.ts";
import type { Song } from "../core/song.ts";
import { openStore, type Store } from "../core/store.ts";
import { fromFile, toFile } from "../stations/backup.ts";
import { type Download, loadSound, ofText, whenDownloading } from "../stations/clap.ts";
import { hear } from "../stations/hear.ts";
import { Listener } from "../stations/listener.ts";
import { idsOf, inOrder, type Kept, merge } from "../stations/merge.ts";
import { type Entry, Radio } from "../stations/radio.ts";
import type { Happened, Start, Station, What } from "../stations/station.ts";
import { countGenres, type GenreWords, understand } from "../stations/understand.ts";
import { Sounds } from "../stations/vectors.ts";
import { Backups, type Counts, type Noted } from "./backups.ts";
import { type Cover, drawnAccent, drawnCover, loadCover } from "./covers.ts";

type Name = "state" | "sounds" | "events" | "stations" | "failed";
const NAMES: readonly Name[] = ["state", "sounds", "events", "stations", "failed"];

/** Where the listener was when the app was closed. */
interface Last {
  readonly station: string;
  readonly song: string;
  readonly why: string;
  readonly seconds: number;
  readonly queue: readonly {
    readonly song: string;
    readonly why: string;
    readonly by: Entry["by"];
  }[];
}
/** What was new in a file. */
export interface Added {
  readonly stations: number;
  readonly thumbs: number;
  readonly songs: number;
}
export interface Tell {
  /** Something that is shown has changed. */
  readonly changed: () => void;
  readonly say: (text: string, more?: { bad?: boolean; undo?: () => void }) => void;
}

const HOUR = 3_600_000;
/** How many songs say how an artist sounds. */
const ARTIST_SONGS = 6;
/** How many songs after the one that plays are kept in memory. */
const LOADED = 2;
/** With fewer songs in the index, a mood is mostly a guess. */
export const FEW_SONGS = 300;

const NO_MODEL =
  "The AI model could not be loaded. It comes from huggingface.co, so this needs the internet.";

const shuffled = <T>(all: readonly T[]): readonly T[] => {
  const mixed = [...all];
  for (let n = mixed.length - 1; n > 0; n--) {
    const other = Math.floor(Math.random() * (n + 1));
    [mixed[n], mixed[other]] = [mixed[other] as T, mixed[n] as T];
  }
  return mixed;
};
const messageOf = (error: unknown): string => {
  const text = error instanceof Error ? error.message : String(error);
  return isOffline(error)
    ? "Jellyfin cannot be reached. Check the address and the network, and that the browser may reach devices at home."
    : text;
};
/** A phone is too slow and too small for the whole library, but can do a few songs. */
export const isPhone = (): boolean =>
  /android|iphone|ipad|mobile/i.test(navigator.userAgent) ||
  (/macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

export class App {
  readonly #tell: Tell;
  #login: Store<"state"> | undefined;
  #store: Store<Name> | undefined;
  #events: Happened[] = [];
  #removed: ReadonlyMap<string, number> = new Map();
  #mark = "";
  #checkedAt = 0;
  #stale = new Set<string>();
  #covers = new Map<string, Promise<Cover>>();
  #reported: { readonly song: Song; at: number } | undefined;
  #savedAt = 0;
  #problems = 0;
  #request = 0;
  /** Waits for the first songs of the library. */
  #songs = Promise.withResolvers<void>();

  status: "opening" | "signed-out" | "ready" = "opening";
  session: Session | undefined;
  library = new Library([]);
  genres: GenreWords = { songs: 0, counts: new Map() };
  sounds = new Sounds();
  stations: readonly Station[] = [];
  /** How far reading the list of songs is. */
  reading: { readonly done: number; readonly total: number } | undefined;
  /** Why there are no songs, which stays until it is solved. */
  libraryProblem: string | undefined;
  /** How much of each half of the model is downloaded, while it is. */
  downloads: { readonly sound?: Download; readonly text?: Download } = {};
  /** A station that is being made, which can take a while the first time. */
  making: string | undefined;
  failed = 0;
  /** Whether something played since the app was opened. */
  started = false;
  cover: Cover | undefined;
  readonly radio: Radio;
  readonly player: Player;
  listener: Listener;
  backups: Backups | undefined;

  constructor(tell: Tell) {
    this.#tell = tell;
    this.radio = new Radio({
      ears: () => ({ library: this.library, sounds: this.sounds, genres: this.genres }),
      events: () => this.#events,
      record: (station, song, what, part) => this.#record(station, song, what, part),
    });
    const login = (): Session => {
      if (!this.session) throw new jellyfin.SignedOut();
      return this.session;
    };
    this.player = new Player(
      {
        address: (song) => jellyfin.playAddress(login(), song),
        file: async (song, signal) => jellyfin.wholeFile(login(), song, signal),
        converted: async (song, signal) =>
          jellyfin.converted(login(), song, 0, song.seconds || 600, signal),
      },
      {
        onEnd: () => this.#advance("end"),
        onChange: () => this.#played(),
        onFail: (song, error) => this.#cannotPlay(song, error),
      },
    );
    this.listener = this.#makeListener();
    whenDownloading((download) => {
      const { [download.half]: _, ...others } = this.downloads;
      const done = download.loaded >= download.total;
      this.downloads = done ? others : { ...others, [download.half]: download };
      tell.changed();
    });
  }

  // --- Opening, signing in, and signing out ---

  async open(): Promise<void> {
    this.#login = await openStore<"state">("finsong", ["state"]);
    const session = await this.#login.get<Session>("state", "session");
    if (session) await this.#enter(session);
    else this.status = "signed-out";
    this.#tell.changed();
  }
  async signIn(address: string, name: string, password: string): Promise<void> {
    try {
      const session = await jellyfin.signIn(jellyfin.cleanAddress(address), name, password);
      await this.#login?.put("state", [["session", session]]);
      await this.#enter(session);
      // Without it, the browser may delete the index when the disk is full.
      void navigator.storage?.persist?.();
    } catch (error) {
      throw new Error(messageOf(error), { cause: error });
    }
  }
  /** Forgets the login. The stations and the index stay for the next time. */
  async signOut(): Promise<void> {
    this.#keepPlace();
    this.#report("stop");
    this.player.stop();
    this.listener.stop();
    this.backups?.close();
    this.backups = undefined;
    this.#request++;
    this.making = undefined;
    await this.#login?.remove("state", ["session"]);
    this.session = undefined;
    this.#store = undefined;
    this.status = "signed-out";
    this.#tell.changed();
  }
  async #enter(session: Session): Promise<void> {
    const store = await openStore<Name>(`finsong-${session.serverId}`, NAMES);
    const [saved, sounds, events, stations, failed, last, listening, removed, folder, noted] =
      await Promise.all([
        store.get<{ mark: string; songs: readonly Song[] }>("state", "library"),
        store.all<Int8Array>("sounds"),
        store.all<Happened>("events"),
        store.all<Station>("stations"),
        store.all<string>("failed"),
        store.get<Last>("state", "last"),
        store.get<boolean>("state", "listening"),
        store.get<ReadonlyMap<string, number>>("state", "removed"),
        store.get<Folder>("state", "folder"),
        store.get<Noted>("state", "backup"),
      ]);
    this.#store = store;
    this.session = session;
    this.sounds = new Sounds();
    this.sounds.reserve(sounds.size);
    for (const [id, packed] of sounds) this.sounds.add(id, packed);
    this.#events = [...inOrder(events.values())];
    this.#removed = removed ?? new Map();
    this.stations = [...stations.values()].toSorted((a, b) => b.playedAt - a.playedAt);
    this.failed = failed.size;
    this.started = false;
    this.cover = undefined;
    this.#stale.clear();
    this.#mark = saved?.mark ?? "";
    this.#checkedAt = 0;
    this.libraryProblem = undefined;
    this.#songs = Promise.withResolvers<void>();
    this.listener = this.#makeListener();
    this.backups?.close();
    this.backups = this.#makeBackups(session, store, folder, noted);
    this.#setLibrary(saved?.songs ?? [], new Set(failed.keys()));
    if (last) this.#restore(last);
    this.status = "ready";
    if (listening ?? !isPhone()) this.listener.start();
    void this.checkLibrary();
    void this.backups.tick();
  }
  #restore({ station: id, song, why, queue }: Last): void {
    const station = this.#stationOf(id);
    const current = this.library.get(song);
    if (!station || !current) return;
    const entries = queue.flatMap((one) => {
      const known = this.library.get(one.song);
      return known ? [{ ...one, song: known }] : [];
    });
    this.radio.restore(station, current, why, entries);
    void this.#showCover();
  }

  // --- The library and the index ---

  #setLibrary(songs: readonly Song[], failed: ReadonlySet<string>): void {
    this.library = new Library(songs);
    this.genres = countGenres(songs);
    if (songs.length) this.#songs.resolve();
    const work = songs.filter(
      ({ id }) => !failed.has(id) && (!this.sounds.has(id) || this.#stale.has(id)),
    );
    this.listener.setWork(shuffled(work));
  }
  /** Asks what is new in the library: when the app opens, and then about once an hour. */
  async checkLibrary({ now = false } = {}): Promise<void> {
    const { session } = this;
    const store = this.#store;
    if (!session || !store || this.reading) return;
    if (!now && Date.now() - this.#checkedAt < HOUR / 2) return;
    this.#checkedAt = Date.now();
    this.libraryProblem = undefined;
    // The first answer can take a while, and somebody waits for it when there are no songs yet.
    if (!this.library.songs.length) this.reading = { done: 0, total: 0 };
    this.#tell.changed();
    try {
      const mark = await jellyfin.libraryMark(session);
      if (mark === this.#mark) return;
      this.reading = { done: 0, total: 0 };
      const songs = await jellyfin.allSongs(session, (done, total) => {
        this.reading = { done, total };
        this.#tell.changed();
      });
      if (this.session !== session) return;
      const before = this.library;
      const ids = new Set(songs.map(({ id }) => id));
      // Another length means that it is another file now.
      const changed = songs.filter(({ id, seconds }) => {
        const old = before.get(id);
        return old && Math.abs(old.seconds - seconds) > 1;
      });
      for (const { id } of changed) this.#stale.add(id);
      const gone = [...this.sounds.ids].filter((id) => !ids.has(id));
      await store.remove("sounds", [...gone, ...changed.map(({ id }) => id)]);
      await store.put("state", [["library", { mark, songs }]]);
      this.#mark = mark;
      this.#setLibrary(songs, new Set((await store.all("failed")).keys()));
      if (!songs.length) {
        this.libraryProblem = "Jellyfin has no music that this user can see.";
        this.#mark = "";
        this.#stopMaking();
      }
    } catch (error) {
      if (this.session !== session) return;
      this.#checkedAt = 0;
      if (this.library.songs.length || error instanceof jellyfin.SignedOut) {
        await this.#problem(error);
      } else {
        console.warn("The library could not be read.", error);
        this.libraryProblem = messageOf(error);
      }
    } finally {
      this.reading = undefined;
      this.#tell.changed();
    }
  }
  #makeListener(): Listener {
    return new Listener({
      listen: async (song, signal) => {
        const { session } = this;
        const store = this.#store;
        if (!session || !store) throw new NotNow("You are signed out.");
        try {
          await loadSound();
        } catch (error) {
          console.warn("The model for sounds did not load.", error);
          throw new NotNow(NO_MODEL, { cause: error });
        }
        const packed = await hear(session, song, signal).catch((error: unknown) => {
          if (!(error instanceof jellyfin.SignedOut)) throw error;
          if (this.session === session) void this.#problem(error);
          throw new NotNow(error.message, { cause: error });
        });
        signal.throwIfAborted();
        this.sounds.add(song.id, packed);
        this.#stale.delete(song.id);
        await store.put("sounds", [[song.id, packed]]);
      },
      failed: (song, reason) => {
        this.failed += 1;
        void this.#store?.put("failed", [[song.id, reason]]);
      },
      changed: () => this.#tell.changed(),
    });
  }
  /** How many songs of the library are in the index. */
  get heard(): number {
    return Math.max(0, this.library.songs.length - this.listener.left - this.failed);
  }
  setListening(on: boolean): void {
    if (on) this.listener.start();
    else this.listener.pause();
    void this.#store?.put("state", [["listening", on]]);
  }
  async tryFailedAgain(): Promise<void> {
    const store = this.#store;
    if (!store) return;
    await store.remove("failed", (await store.all("failed")).keys());
    this.failed = 0;
    this.#setLibrary(this.library.songs, new Set());
  }

  // --- Backups ---

  get #kept(): Kept {
    return { stations: this.stations, removed: this.#removed, events: this.#events };
  }
  #counts(): Counts {
    const thumbs = this.#events.filter(({ what }) => what === "up" || what === "down").length;
    return { thumbs, events: this.#events.length, songs: this.sounds.size };
  }
  #makeBackups(session: Session, store: Store<Name>, folder?: Folder, noted?: Noted): Backups {
    return new Backups({
      // Two servers can share a folder.
      name: `finsong-backup-${session.serverId.slice(0, 8)}.finsong`,
      folder,
      noted,
      counts: () => this.#counts(),
      make: () => this.backupFile(),
      add: async (file) => this.#add(file),
      keep: (what) => {
        const entry = "noted" in what ? ["backup", what.noted] : ["folder", what.folder];
        store.put("state", [entry as [string, unknown]]).catch((error: unknown) => {
          console.warn("It is not remembered for the next visit.", error);
        });
      },
      changed: () => this.#tell.changed(),
    });
  }
  backupFile(): Blob {
    return toFile(this.#kept, this.sounds, this.session?.serverId ?? "");
  }
  /** Adds what is in a file to what is here, and says what was new. */
  async openBackup(file: Blob): Promise<Added> {
    const before = this.#counts();
    const added = await this.#add(file);
    this.backups?.opened(before);
    return added;
  }
  async #add(file: Blob): Promise<Added> {
    const { session } = this;
    const theirs = await fromFile(file, session?.serverId ?? "");
    const store = this.#store;
    if (!session || this.session !== session || !store) throw new jellyfin.SignedOut();

    const before = this.#kept;
    const playing = this.started ? this.radio.station?.id : undefined;
    const after = merge(
      {
        ...before,
        // What plays now was not deleted elsewhere after that.
        stations: before.stations.map((station) =>
          station.id === playing ? { ...station, playedAt: Date.now() } : station,
        ),
      },
      theirs,
    );
    const knownEvents = new Map(before.events.map((event) => [event.id, event]));
    const newEvents = after.events.filter((event) => knownEvents.get(event.id) !== event);
    const knownIds = new Set(before.stations.flatMap(idsOf));
    const left = new Set(after.stations.map(({ id }) => id));
    // A song whose file has changed has to be listened to again.
    const sounds = [...theirs.sounds].filter(
      ([id]) => !this.sounds.has(id) && !this.#stale.has(id),
    );

    this.#events = [...after.events];
    this.#removed = after.removed;
    this.stations = after.stations;
    const current = this.radio.station && this.#stationOf(this.radio.station.id);
    if (current) this.radio.station = current;
    this.sounds.reserve(this.sounds.size + sounds.length);
    for (const [id, packed] of sounds) this.sounds.add(id, packed);

    await store.put(
      "stations",
      after.stations.map((station) => [station.id, station]),
    );
    await store.put(
      "events",
      newEvents.map((event) => [event.id, event]),
    );
    await store.remove(
      "stations",
      before.stations.flatMap(({ id }) => (left.has(id) ? [] : [id])),
    );
    // Another one may have been deleted meanwhile.
    await store.put("state", [["removed", this.#removed]]);
    await store.put("sounds", sounds);
    await store.remove(
      "failed",
      sounds.map(([id]) => id),
    );
    if (this.#store !== store) throw new jellyfin.SignedOut();
    if (sounds.length) {
      const failed = new Set((await store.all("failed")).keys());
      this.failed = failed.size;
      this.#setLibrary(this.library.songs, failed);
    }
    if (newEvents.length || sounds.length) this.#learned();
    this.#keepPlace();
    this.#tell.changed();
    return {
      stations: after.stations.filter((one) => !idsOf(one).some((id) => knownIds.has(id))).length,
      thumbs: newEvents.filter(
        ({ id, what }) => !knownEvents.has(id) && (what === "up" || what === "down"),
      ).length,
      songs: sounds.length,
    };
  }

  // --- Stations ---

  /** Starts a station from what someone typed. */
  async startWords(text: string): Promise<void> {
    const words = text.trim();
    if (!words) return;
    const request = ++this.#request;
    this.making = words;
    this.#tell.changed();
    if (!this.library.songs.length) {
      // It starts by itself when the songs are there.
      void this.checkLibrary({ now: true });
      await this.#songs.promise;
      if (request !== this.#request) return;
    }
    const { artist, genres, years } = understand(words, this.library.artists, this.genres);
    if (artist) return this.startArtist(artist.id, artist.name);
    const same = (one: Station): boolean =>
      one.start.kind === "words" && one.start.text.toLowerCase() === words.toLowerCase();
    const known = this.stations.find(same);
    let station =
      known ??
      this.#newStation(words, { kind: "words", text: words, genres, ...(years && { years }) });
    if (station.start.kind === "words" && !station.start.sound) {
      const made = station;
      const sounds = ofText(words).catch((error: unknown) => {
        throw new Error(NO_MODEL, { cause: error });
      });
      const understood = sounds.then((sound) => {
        const now = this.stations.find(({ id }) => id === made.id);
        const start = { ...(now ?? made).start, sound } as Start;
        // It may play already, or it may be gone.
        if (now) this.#change({ ...now, start });
        if (this.radio.station?.id === made.id) this.#learned();
        return { ...(now ?? made), start };
      });
      // Genres and years are enough to begin. A mood needs the model.
      if (genres.length || years) {
        understood.catch((error: unknown) => this.#problem(error));
      } else {
        try {
          station = await understood;
        } catch (error) {
          if (request !== this.#request) return;
          this.#stopMaking();
          await this.#problem(error);
          return;
        }
        if (request !== this.#request) return;
      }
    }
    this.play(station);
  }
  async startArtist(id: string, name: string): Promise<void> {
    const all = this.library.songsOf(id);
    const songs = shuffled(all)
      .toSorted((a, b) => Number(this.sounds.has(b.id)) - Number(this.sounds.has(a.id)))
      .slice(0, ARTIST_SONGS);
    const known = this.stations.find(
      ({ start }) => start.kind === "artist" && start.artist === name,
    );
    const station =
      known ??
      this.#newStation(name, { kind: "artist", artist: name, songs: songs.map((song) => song.id) });
    const [first] = shuffled(songs);
    this.play(station, first && { song: first, why: "The artist of this station" });
  }
  async startSong(song: Song): Promise<void> {
    const known = this.stations.find(
      ({ start }) => start.kind === "song" && start.song === song.id,
    );
    const station = known ?? this.#newStation(`Like ${song.name}`, { kind: "song", song: song.id });
    this.play(station, { song, why: "You started from this song" });
  }
  #stopMaking(): void {
    this.making = undefined;
    this.#tell.changed();
  }
  #newStation(name: string, start: Start): Station {
    return { id: crypto.randomUUID(), name, start, playedAt: Date.now() };
  }
  play(station: Station, first?: { readonly song: Song; readonly why: string }): void {
    this.#request++;
    this.making = undefined;
    this.radio.start(station, first);
    if (!this.radio.current) {
      this.#tell.say("There is no song for this station yet.", { bad: true });
      return;
    }
    this.#change({
      ...station,
      playedAt: Date.now(),
      face: station.face ?? this.radio.current.song.id,
    });
    this.#hearStart();
    void this.#play();
  }
  /** Goes on with the last station, where it was. */
  async goOn(): Promise<void> {
    const last = await this.#store?.get<Last>("state", "last");
    const current = this.radio.current?.song;
    this.#hearStart();
    await this.#play(last && last.song === current?.id ? last.seconds : 0);
  }
  rename(station: Station, name: string): void {
    if (name.trim()) this.#change({ ...station, name: name.trim(), changedAt: Date.now() });
  }
  /** Whether only the sound counts, and not genres and years. */
  setSoundOnly(station: Station, soundOnly: boolean): void {
    if (station.start.kind !== "words") return;
    const start = { ...station.start, soundOnly };
    this.#change({ ...station, start, changedAt: Date.now() });
    this.#learned();
  }
  remove(station: Station): void {
    this.stations = this.stations.filter(({ id }) => id !== station.id);
    void this.#store?.remove("stations", [station.id]);
    const now = Date.now();
    this.#setRemoved([...this.#removed, ...idsOf(station).map((id) => [id, now] as const)]);
    this.#tell.changed();
    this.#tell.say(`${station.name} is gone`, {
      undo: () => {
        const ids = new Set(idsOf(station));
        this.#setRemoved([...this.#removed].filter(([id]) => !ids.has(id)));
        this.#change({ ...station, changedAt: Date.now() });
      },
    });
  }
  likes(station: Station): number {
    const liked = new Set<string>();
    for (const { station: id, song, what } of this.#events) {
      if (id !== station.id) continue;
      if (what === "up") liked.add(song);
      else if (what === "down" || what === "none") liked.delete(song);
    }
    return liked.size;
  }
  #stationOf(id: string): Station | undefined {
    return this.stations.find((station) => idsOf(station).includes(id));
  }
  #setRemoved(removed: Iterable<readonly [string, number]>): void {
    this.#removed = new Map(removed);
    void this.#store?.put("state", [["removed", this.#removed]]);
    this.backups?.touch();
  }
  /** Saves a station, and keeps what plays up to date with it. */
  #change(station: Station): void {
    const others = this.stations.filter(({ id }) => id !== station.id);
    this.stations = [station, ...others].toSorted((a, b) => b.playedAt - a.playedAt);
    if (this.radio.station?.id === station.id) this.radio.station = station;
    void this.#store?.put("stations", [[station.id, station]]);
    this.#tell.changed();
  }
  /** Listens now to the songs that a station starts from, and uses what it heard. */
  #hearStart(): void {
    const { station } = this.radio;
    if (!station || station.start.kind === "words") return;
    const ids = station.start.kind === "song" ? [station.start.song] : station.start.songs;
    for (const id of ids) {
      const song = this.library.get(id);
      if (!song || this.sounds.has(id)) continue;
      this.listener.hear(song).then(
        () => this.radio.station?.id === station.id && this.#learned(),
        () => {},
      );
    }
  }
  /** Chooses the next songs again. */
  #learned(): void {
    if (!this.radio.station || !this.radio.current) return;
    this.radio.retune();
    this.#queueChanged();
  }

  // --- Playing ---

  toggle(): void {
    if (this.player.playing) this.player.pause();
    else if (this.player.broken) void this.#play();
    else if (this.player.song) void this.player.resume();
    else void this.goOn();
  }
  skip(): void {
    this.#advance("skip");
  }
  again(): void {
    this.player.seek(0);
  }
  /** The buttons for thumbs. The same one again takes it back. */
  judge(thumb: "up" | "down"): void {
    const { radio } = this;
    const { current, station } = radio;
    if (!current || !station) return;
    if (radio.thumb === thumb) {
      radio.record("none");
      this.#learned();
      return;
    }
    radio.record(thumb);
    radio.retune();
    if (thumb === "up") {
      this.#queueChanged();
      this.#tell.say(`More like this in ${station.name}`);
      return;
    }
    this.#advance("down");
    this.#tell.say(`${current.song.name} will not play here again`, {
      undo: () => {
        this.#record(station, current.song, "none");
        this.#learned();
      },
    });
  }
  removeFromQueue(entry: Entry): void {
    this.radio.remove(entry.id);
    this.#queueChanged();
  }
  playNext(entry: Entry): void {
    this.radio.playNext(entry.id);
    this.#queueChanged();
  }
  get thumb(): "up" | "down" | undefined {
    return this.radio.thumb;
  }

  /** Writes down how the song ended that plays now. */
  #left(how: "end" | "skip" | "down"): void {
    const { player, radio } = this;
    if (!this.started || !player.song || player.song.id !== radio.current?.song.id) return;
    const part = player.duration ? Math.min(1, player.seconds / player.duration) : 0;
    if (how === "end") radio.record("end");
    else if (how === "skip") radio.record("skip", player.song, part);
  }
  #advance(how: "end" | "skip" | "down"): void {
    this.#left(how);
    if (this.radio.next()) void this.#play();
  }
  async #play(from = 0): Promise<void> {
    const { radio, player } = this;
    const entry = radio.current;
    if (!entry) return;
    this.started = true;
    radio.record("play");
    this.#report("stop");
    void this.#showCover();
    this.#keepPlace();
    await player.play(entry.song, from);
    if (radio.current !== entry || player.song !== entry.song || player.loading) return;
    this.#report("start");
    this.#queueChanged();
  }
  #queueChanged(): void {
    const { radio, player } = this;
    if (this.started && !player.loading) {
      player.prepare(radio.queue.slice(0, LOADED).map(({ song }) => song));
    }
    this.listener.prefer(this.#useful());
    this.#keepPlace();
    this.#tell.changed();
  }
  /** Songs that were not listened to, and that the station could use. */
  #useful(): readonly Song[] {
    const { station } = this.radio;
    if (!station || this.listener.left === 0) return [];
    const genres = new Set(
      [this.radio.current, ...this.radio.queue].flatMap((entry) => entry?.song.genres ?? []),
    );
    return shuffled(
      this.library.songs.filter(
        (song) => !this.sounds.has(song.id) && song.genres.some((genre) => genres.has(genre)),
      ),
    );
  }
  #cannotPlay(song: Song, error: unknown): void {
    this.#problems += 1;
    // When nothing answers, other songs do not play either. This one is tried again with "Play".
    if (this.#problems >= 3 || error instanceof jellyfin.SignedOut || isOffline(error)) {
      this.#problems = 0;
      this.#tell.changed();
      void this.#problem(error);
      return;
    }
    this.#tell.say(`${song.name} cannot be played, so here is the next one.`, { bad: true });
    if (this.radio.next()) void this.#play();
  }
  #played(): void {
    const { player } = this;
    const { song, playing, seconds, duration, loading } = player;
    if (song && !loading) {
      if (seconds > 1) this.#problems = 0;
      showStateOnLockScreen(playing, seconds, duration);
      const since = Date.now() - (this.#reported?.at ?? 0);
      if (this.#reported?.song === song && since > 10_000) this.#report("progress");
      if (Date.now() - this.#savedAt > 5000) this.#keepPlace();
    }
    this.#tell.changed();
  }
  /** Play counts are nice to have, so a problem with them is not shown. */
  #report(what: "start" | "progress" | "stop"): void {
    const { session, player } = this;
    const song = what === "start" ? player.song : this.#reported?.song;
    if (!session || !song) return;
    this.#reported = what === "stop" ? undefined : { song, at: Date.now() };
    const seconds = player.song === song ? player.seconds : song.seconds;
    jellyfin.report(session, what, song, seconds, !player.playing).catch(() => {});
  }
  /** Saves where the listener is, to go on there when the app opens again. */
  #keepPlace(): void {
    const { station, current, queue } = this.radio;
    if (!this.started || !station || !current) return;
    this.#savedAt = Date.now();
    const last: Last = {
      station: station.id,
      song: current.song.id,
      why: current.why,
      seconds: this.player.song === current.song ? this.player.seconds : 0,
      queue: queue.map(({ song, why, by }) => ({ song: song.id, why, by })),
    };
    void this.#store?.put("state", [["last", last]]);
  }
  /** The page is closed or hidden, which may be the last chance to save something. */
  leaving(): void {
    this.#keepPlace();
  }
  #record(station: Station, song: Song, what: What, part?: number): void {
    const event: Happened = {
      id: crypto.randomUUID(),
      at: Date.now(),
      station: station.id,
      song: song.id,
      what,
      ...(part !== undefined && { part }),
    };
    this.#events.push(event);
    void this.#store?.put("events", [[event.id, event]]);
  }

  // --- Pictures and problems ---

  /** The address of a small picture, for lists. */
  picture(song: Song | undefined, size = 300): string {
    const own = song && this.session && jellyfin.coverAddress(this.session, song, size);
    return own ?? drawnCover(song ?? { artist: "" });
  }
  async #showCover(): Promise<void> {
    const song = this.radio.current?.song;
    if (!song || !this.session) return;
    const onLockScreen = (picture?: string): void =>
      showOnLockScreen(song, picture, {
        play: () => this.toggle(),
        pause: () => this.player.pause(),
        next: () => this.skip(),
        again: () => this.again(),
        seek: (seconds) => this.player.seek(seconds),
      });
    // The buttons do not wait for the picture.
    if (this.started) onLockScreen();
    const address = this.picture(song, 600);
    let loading = this.#covers.get(address);
    if (!loading) {
      loading = loadCover(address);
      this.#covers.set(address, loading);
      loading.catch(() => this.#covers.delete(address));
      const [oldest] = this.#covers.keys();
      if (this.#covers.size > 12 && oldest) {
        void this.#covers.get(oldest)?.then(
          (cover) => URL.revokeObjectURL(cover.address),
          () => {},
        );
        this.#covers.delete(oldest);
      }
    }
    const cover = await loading.catch(() => undefined);
    if (this.radio.current?.song !== song) return;
    // The color of a drawn cover is known without looking at it.
    this.cover =
      cover && song.cover ? cover : { address: drawnCover(song), accent: drawnAccent(song) };
    if (this.started) onLockScreen(this.cover.address);
    this.#tell.changed();
  }
  async #problem(error: unknown): Promise<void> {
    if (error instanceof DOMException && error.name === "AbortError") return;
    console.warn("Finsong:", error);
    if (error instanceof jellyfin.SignedOut && this.session) await this.signOut();
    this.#tell.say(messageOf(error), { bad: true });
  }
}
