/** The page of the trial: sign in, listen to songs, try themes, and count what fits. */
import "cuttle-ui/alert.js";
import "cuttle-ui/app-bar.js";
import "cuttle-ui/button.js";
import "cuttle-ui/card.js";
import "cuttle-ui/chip.js";
import "cuttle-ui/progress.js";
import "cuttle-ui/slider.js";
import "cuttle-ui/text-field.js";
import "cuttle-ui/toggle-group.js";
import { setStyleTheme } from "cuttle-ui/theme.js";
import { material3 } from "cuttle-ui/themes/material-3.js";

import * as clap from "./clap.ts";
import { faster, index, type Measured, NOTHING, perSong, TRIED, type Way } from "./indexer.ts";
import * as jellyfin from "./jellyfin.ts";
import type { Session, Song } from "./jellyfin.ts";
import { average, type Choice, choose, type IndexedSong } from "./ranking.ts";
import { isDone, type Judged, type Kind, LIMIT, ofTen, result, ROUND, WANTED } from "./score.ts";
import { decode, mono, PART_SECONDS, partStarts, sameSound } from "./sound.ts";
import * as store from "./store.ts";
import {
  type Artist,
  countGenres,
  genreFit,
  understand,
  type Understood,
  yearFit,
} from "./understand.ts";

setStyleTheme(material3);

const SONGS = 1000;
/** Ideas about how music sounds, which is what the model knows. */
const IDEAS = [
  "calm piano",
  "heavy distorted guitar riffs",
  "upbeat dance music with a strong beat",
  "slow sad song with a female singer",
  "acoustic guitar and a soft voice",
  "fast drums and shouting",
  "jazz with a saxophone",
  "orchestra, epic and dramatic",
  "dreamy synthesizers",
  "funky bass line",
  "rap over a heavy beat",
  "country song with a banjo or fiddle",
  "relaxing background music",
  "happy song with clapping",
  "dark and slow electronic music",
  "choir singing",
  "blues guitar solo",
  "reggae rhythm",
  "punk rock",
  "romantic ballad",
];

interface Chosen {
  readonly songs: readonly Song[];
  readonly total: number;
}
interface Cuttle extends HTMLElement {
  value: string | number;
  max: string | number;
  label: string;
  disabled: boolean;
}

const find = <T extends HTMLElement = Cuttle>(selector: string): T => {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`${selector} is missing`);
  return element;
};
/** Makes an element. Text is never read as HTML, since names of songs can hold anything. */
const make = (
  tag: string,
  attributes: Readonly<Record<string, string>> = {},
  ...children: readonly (Node | string)[]
): HTMLElement => {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  element.append(...children);
  return element;
};
const number = (value: number, digits = 0): string =>
  value.toLocaleString("en", { maximumFractionDigits: digits });

const problem = find("#problem");
const tell = (error: unknown): void => {
  problem.hidden = false;
  const message = error instanceof Error ? error.message : String(error);
  // This is all that a browser says when it cannot reach a server.
  problem.textContent = /failed to fetch/i.test(message)
    ? "Jellyfin cannot be reached. Check the address, and that it is on."
    : message;
};
/** Runs something that can go wrong, and shows when it does. */
const attempt = async (work: () => Promise<void>): Promise<void> => {
  problem.hidden = true;
  try {
    await work();
  } catch (error) {
    console.error(error);
    tell(error);
  }
};

let session: Session | undefined;
let chosen: Chosen | undefined;
let measured: Measured = NOTHING;
const indexed = new Map<string, IndexedSong>();
const failed = new Map<string, string>();
const judged = new Map<string, Judged>();

// --- The player ---

const audio = new Audio();
let current: Song | undefined;

const showPlaying = (): void => {
  find("#player").hidden = !current;
  find("#pause").textContent = audio.paused ? "Play" : "Pause";
  if (current) find("#playing").textContent = `${current.name} – ${current.artist}`;
  for (const button of document.querySelectorAll<HTMLElement>("#matches [data-play]")) {
    const on = button.dataset["play"] === current?.id && !audio.paused;
    button.textContent = on ? "Pause" : "Play";
  }
};
const play = (song: Song): void => {
  if (current?.id === song.id) {
    void (audio.paused ? audio.play().catch(tell) : audio.pause());
    return;
  }
  if (!session) return;
  current = song;
  audio.src = jellyfin.playAddress(session, song);
  // Not from the start, which says little about a song.
  audio.addEventListener("loadedmetadata", () => (audio.currentTime = song.seconds * 0.3), {
    once: true,
  });
  audio.play().catch((error: unknown) => {
    if (!(error instanceof DOMException && error.name === "AbortError")) tell(error);
  });
};
for (const name of ["play", "pause", "ended"]) audio.addEventListener(name, showPlaying);
audio.addEventListener("timeupdate", () => {
  const position = find("#position");
  position.max = Math.max(1, Math.round(current?.seconds ?? 1));
  position.value = Math.round(audio.currentTime);
});
find("#position").addEventListener("change", ({ target }) => {
  audio.currentTime = Number((target as Cuttle).value);
});
find("#pause").addEventListener("click", () => current && play(current));

// --- The result ---

const latest = (): readonly Judged[] => [...judged.values()].filter(({ round }) => round === ROUND);
const showResult = (): void => {
  find("#result").hidden = judged.size === 0;
  const line = (kind: Kind, name: string): HTMLElement => {
    const { done, average: mean } = result([...judged.values()], kind);
    const score = mean === undefined ? "nothing yet" : `${number(mean, 1)} of 10 fit`;
    return make("p", {}, `${name}: ${score} (${done} of ${WANTED[kind]} done)`);
  };
  const { average: mean } = result([...judged.values()]);
  const verdict =
    mean === undefined
      ? "Judge all songs of a search to see a result."
      : `Together: ${number(mean, 1)} of 10. The plan wants ${LIMIT} or more.`;
  const before = result([...judged.values()], undefined, 1);
  const earlier =
    before.average === undefined
      ? []
      : [
          make(
            "p",
            { class: "muted" },
            `First round, only by sound: ${number(before.average, 1)} of 10 (${before.done} done)`,
          ),
        ];
  find("#averages").replaceChildren(
    ...earlier,
    line("theme", "Themes"),
    line("song", "Songs"),
    make("p", {}, make("strong", {}, verdict)),
  );
  find("#searches").replaceChildren(
    ...latest().map((one) => {
      const good = isDone(one) && ofTen(one) >= LIMIT;
      const intent = isDone(one) ? (good ? "success" : "warning") : "neutral";
      const score = isDone(one) ? number(ofTen(one), 1) : "not done";
      const button = make(
        "cuttle-button",
        { size: "small", variant: "soft", intent },
        `${one.label}${one.plain ? " (only sound)" : ""}: ${score}`,
      );
      button.addEventListener("click", () => showMatches(one));
      return button;
    }),
  );
};
find("#save").addEventListener("click", () => {
  const searches = [...judged.values()].map((one) => ({
    from: one.kind,
    round: one.round ?? 1,
    plain: one.plain ?? false,
    understood: one.understood ?? "",
    label: one.label,
    songs: one.matches.map(({ song, closeness }) => ({
      song: `${song.artist} – ${song.name}`,
      genres: song.genres,
      closeness: Number(closeness.toFixed(3)),
      fits: one.fits[song.id] ?? null,
    })),
  }));
  const report = { measured, songs: indexed.size, failed: [...failed.values()], searches };
  const file = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
  const href = URL.createObjectURL(file);
  make("a", { href, download: "finsong-trial.json" }).click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
});

// --- Trying themes and songs ---

const showMatches = (search: Judged): void => {
  find("#wanted").textContent =
    search.kind === "theme" ? `“${search.label}”` : `Like ${search.label}`;
  const note = find("#understood");
  note.replaceChildren(search.understood ?? "");
  if (search.understood && !search.plain) {
    const plain = make("cuttle-button", { size: "small", variant: "text" }, "Only use the sound");
    plain.addEventListener("click", () => void searchTheme(search.label, true));
    note.append(" ", plain);
  }
  find("#matches").replaceChildren(
    ...search.matches.map(({ song }) => {
      const listen = make("cuttle-button", { size: "small", "data-play": song.id }, "Play");
      listen.addEventListener("click", () => play(song));
      const fits = search.fits[song.id];
      const choice = make(
        "cuttle-toggle-group",
        {
          size: "small",
          "aria-label": `Does ${song.name} fit?`,
          value: fits === undefined ? "" : fits ? "yes" : "no",
        },
        make("cuttle-toggle", { value: "yes" }, "Fits"),
        make("cuttle-toggle", { value: "no" }, "Does not"),
      );
      choice.addEventListener("change", () => {
        const { [song.id]: _, ...others } = judged.get(search.id)?.fits ?? {};
        const { value } = choice as Cuttle;
        const changed = {
          ...search,
          fits: value ? { ...others, [song.id]: value === "yes" } : others,
        };
        judged.set(search.id, changed);
        showResult();
        void store.put("judged", search.id, changed).catch(tell);
      });
      const about = [song.artist, song.album, song.year].filter(Boolean).join(" · ");
      return make("li", {}, listen, make("div", {}, song.name, make("small", {}, about)), choice);
    }),
  );
  showPlaying();
};

interface Found {
  readonly kind: Kind;
  readonly label: string;
  readonly points: readonly Float32Array[];
  readonly choice?: Choice;
  readonly understood?: string;
  readonly plain?: boolean;
}
const search = async ({
  kind: from,
  label,
  points,
  choice,
  understood,
  plain,
}: Found): Promise<void> => {
  const key = `${from}:${choice?.without?.id ?? label.toLowerCase()}`;
  const id = `${ROUND}:${key}${plain ? ":sound" : ""}`;
  // What was judged stays as it is, also when there are more songs now.
  let found = judged.get(id);
  if (!found) {
    const matches = choose(points, [...indexed.values()], choice);
    // The same song for the same words does not have to be judged twice.
    const said = Object.assign(
      {},
      ...[key, `${ROUND}:${key}`, `${ROUND}:${key}:sound`].map((one) => judged.get(one)?.fits),
    );
    const fits = Object.fromEntries(
      matches.flatMap(({ song }) => (song.id in said ? [[song.id, said[song.id]]] : [])),
    );
    found = {
      id,
      kind: from,
      label,
      round: ROUND,
      matches,
      fits,
      ...(understood && { understood }),
      ...(plain && { plain }),
    };
  }
  judged.set(id, found);
  await store.put("judged", id, found);
  showMatches(found);
  showResult();
  showIdeas();
};
const field = find("#search cuttle-text-field");
const findButton = find("#search cuttle-button");
const kind = (): Kind => (find("#kind").value === "song" ? "song" : "theme");

let artists: Promise<readonly Artist[]> | undefined;
const artistsOf = (login: Session): Promise<readonly Artist[]> =>
  (artists ??= jellyfin.allArtists(login).catch((error: unknown) => {
    artists = undefined;
    throw error;
  }));

/** How many songs of an artist say how the artist sounds. */
const ARTIST_SONGS = 6;
/** Has the model listen to some songs of an artist now, where it did not before. */
const hear = async (login: Session, { id, name }: Artist): Promise<readonly IndexedSong[]> => {
  const songs = await jellyfin.songsOfArtist(login, id, ARTIST_SONGS);
  const heard: IndexedSong[] = [];
  for (const [n, song] of songs.entries()) {
    findButton.textContent = `${name}: ${n + 1} of ${songs.length}`;
    let one = indexed.get(song.id);
    try {
      if (!one) {
        const sound = await soundOf(login, song, "whole", new AbortController().signal);
        one = { song, vectors: await clap.ofSound(sound) };
        indexed.set(song.id, one);
        await store.put("songs", song.id, one);
      }
      heard.push(one);
    } catch (error) {
      console.warn(`Not read: ${song.name}.`, error);
    }
  }
  return heard;
};

/** How much names of genres and years weigh. What the sound says is mostly between -3 and 3. */
const GENRE = 3;
const YEARS = 4;
/** The genres of an artist only help a little, since the sound says more. */
const ARTIST_GENRE = 1;

const byNames = async (
  theme: string,
  login: Session,
  { artist, genres, years }: Understood,
): Promise<Found> => {
  const counted = countGenres([...indexed.values()].map(({ song }) => song));
  if (artist) {
    const heard = await hear(login, artist);
    if (heard.length) {
      const own = countGenres(heard.map(({ song }) => song)).counts;
      const usual = [...own].filter(([, songs]) => songs * 2 >= heard.length).map(([word]) => word);
      return {
        kind: "theme",
        label: theme,
        points: heard.map(({ vectors }) => average(vectors)),
        choice: { extra: (song) => ARTIST_GENRE * genreFit(song, usual, counted) },
        understood: `Understood as the artist ${artist.name}, from ${heard.length} songs.`,
      };
    }
  }
  const parts = [
    ...(genres.length ? [`genre ${genres.join(" ")}`] : []),
    ...(years ? [`years ${years.from} to ${years.to}`] : []),
  ];
  return {
    kind: "theme",
    label: theme,
    points: [await clap.ofText(theme)],
    choice: {
      extra: (song) =>
        GENRE * genreFit(song, genres, counted) + (years ? YEARS * yearFit(song, years) : 0),
    },
    ...(parts.length && { understood: `Understood as ${parts.join(" and ")}, next to the sound.` }),
  };
};
const searchTheme = (theme: string, plain = false): Promise<void> =>
  attempt(async () => {
    if (!session) return;
    field.value = theme;
    findButton.disabled = true;
    findButton.textContent = "Searching…";
    try {
      if (plain) {
        const points = [await clap.ofText(theme)];
        const understood = "Only by the sound of the words. This one does not count.";
        await search({ kind: "theme", label: theme, points, understood, plain });
        return;
      }
      const counted = countGenres([...indexed.values()].map(({ song }) => song));
      const named = understand(theme, await artistsOf(session), counted);
      await search(await byNames(theme, session, named));
    } finally {
      findButton.disabled = false;
      findButton.textContent = "Find";
    }
  });
const searchSong = ({ song, vectors }: IndexedSong): Promise<void> =>
  attempt(() =>
    search({
      kind: "song",
      label: `${song.name} – ${song.artist}`,
      points: [average(vectors)],
      choice: { without: song },
    }),
  );

const chip = (text: string, pressed: () => void): HTMLElement => {
  const button = make("cuttle-button", { size: "small", variant: "outline" }, text);
  button.addEventListener("click", pressed);
  return button;
};
const showIdeas = (songs?: readonly IndexedSong[]): void => {
  if (kind() === "theme") {
    // First what was tried in the round before, to compare.
    const again = [...judged.values()]
      .filter((one) => one.kind === "theme" && !one.round && !judged.has(`${ROUND}:${one.id}`))
      .map(({ label }) => label);
    find("#ideas").replaceChildren(
      ...again.map((label) => {
        const button = chip(`Again: ${label}`, () => void searchTheme(label));
        button.setAttribute("intent", "primary");
        return button;
      }),
      ...IDEAS.map((idea) => chip(idea, () => void searchTheme(idea))),
    );
    return;
  }
  const some = songs ?? [...indexed.values()].toSorted(() => Math.random() - 0.5).slice(0, 8);
  find("#ideas").replaceChildren(
    ...(some.length ? [] : ["No song that it has listened to has these words."]),
    ...some.map((one) => chip(`${one.song.name} – ${one.song.artist}`, () => void searchSong(one))),
  );
};
find("#kind").addEventListener("change", () => {
  field.label = kind() === "theme" ? "Theme" : "Words from a title or artist";
  field.value = "";
  showIdeas();
});
find("#search").addEventListener("submit", (event) => {
  event.preventDefault();
  const typed = String(field.value).trim();
  if (!typed) return;
  if (kind() === "theme") return void searchTheme(typed);
  const words = typed.toLowerCase().split(/\s+/);
  const has = ({ song }: IndexedSong): boolean => {
    const text = `${song.name} ${song.artist}`.toLowerCase();
    return words.every((word) => text.includes(word));
  };
  showIdeas([...indexed.values()].filter(has).slice(0, 12));
});

// --- Listening to the songs ---

let running: AbortController | undefined;

const showProgress = (): void => {
  const all = chosen?.songs.length ?? SONGS;
  // Songs of artists that were asked for are not among those that were drawn.
  const heard = chosen?.songs.filter(({ id }) => indexed.has(id)).length ?? 0;
  const done = heard + failed.size;
  const bar = find("#progress");
  bar.max = all;
  bar.value = done;
  const errors = failed.size ? `, ${number(failed.size)} could not be read` : "";
  find("#count").textContent = `${number(heard)} of ${number(all)} songs${errors}`;
  find("#start").textContent = running ? "Stop" : done ? "Go on" : "Start";
  find("#start").disabled = done >= all;
  // Enough to choose from. Before that, a theme cannot have ten good matches.
  const ready = indexed.size >= 50;
  if (ready && find("#try").hidden) {
    find("#try").hidden = false;
    showIdeas();
  }
  const way = faster(measured);
  const each = perSong(measured[way]);
  if (each === undefined || !chosen) return;
  const told = (one: Way, name: string): string => {
    const seconds = perSong(measured[one]);
    return seconds === undefined ? "" : `${name}: ${number(seconds, 2)} seconds a song. `;
  };
  const hours = number((each * chosen.total) / 3600, 1);
  const early = measured.parts.songs < TRIED ? "Still comparing two ways. " : "";
  find("#speed").textContent =
    `${early}${told("whole", "Whole files")}${told("parts", "Short parts")}` +
    `All ${number(chosen.total)} songs would take about ${hours} hours.`;
};

const soundOf = async (
  login: Session,
  song: Song,
  way: Way,
  signal: AbortSignal,
): Promise<readonly Float32Array<ArrayBuffer>[]> => {
  if (way === "whole") {
    const sound = await decode(await jellyfin.wholeFile(login, song, signal));
    return partStarts(sound.duration).map((start) => mono(sound, start));
  }
  const parts: Float32Array<ArrayBuffer>[] = [];
  // One after the other, since Jellyfin starts a program for each.
  for (const start of partStarts(song.seconds)) {
    const file = await jellyfin.shortPart(login, song, start, PART_SECONDS, signal);
    parts.push(mono(await decode(file)));
  }
  const [first, second] = parts;
  if (first && second && sameSound(first, second)) {
    throw new Error("Jellyfin sent the same part twice.");
  }
  return parts;
};

const listen = async (login: Session, { signal }: AbortController): Promise<void> => {
  const count = find("#count");
  clap.whenDownloading((loaded, total) => {
    count.textContent = `Getting the model: ${number(loaded / 1e6)} of ${number(total / 1e6)} MB`;
  });
  count.textContent = "Getting the model ready…";
  if (!chosen) {
    chosen = await jellyfin.drawSongs(login, SONGS);
    await store.put("state", "chosen", chosen);
  }
  const device = await clap.loadSound();
  clap.whenDownloading(() => {});
  find("#listen [slot=description]").textContent =
    `The model runs on the ${device === "webgpu" ? "graphics card" : "processor"}. ` +
    "You can stop and go on at any time.";
  showProgress();
  const left = chosen.songs.filter(({ id }) => !indexed.has(id) && !failed.has(id));
  await index(
    left,
    {
      get: (song, way) => soundOf(login, song, way, signal),
      listen: clap.ofSound,
      save: async (song, vectors) => {
        indexed.set(song.id, { song, vectors });
        await store.put("songs", song.id, { song, vectors });
      },
      failed: async (song, reason) => {
        failed.set(song.id, reason);
        console.warn(`Not read: ${song.name}. ${reason}`);
        // Many in a row are not about the songs. Stop, rather than skip a whole library.
        if (failed.size >= 10 && indexed.size === 0) {
          running?.abort();
          tell(new Error(`No song could be read. ${reason}`));
        }
      },
      measured: (now) => {
        measured = now;
        showProgress();
        void store.put("state", "measured", now);
      },
    },
    signal,
    measured,
  );
};
find("#start").addEventListener("click", () => {
  if (running) return running.abort();
  void attempt(async () => {
    if (!session) return;
    const mine = new AbortController();
    running = mine;
    showProgress();
    // So that the computer does not go to sleep. Not all browsers can, and it is not needed.
    const awake = await navigator.wakeLock?.request("screen").catch(() => undefined);
    try {
      await listen(session, mine);
    } finally {
      running = undefined;
      await awake?.release();
      showProgress();
    }
  });
});

// --- Signing in ---

const showSession = (): void => {
  find("#sign-in").hidden = Boolean(session);
  find("#signed-in").hidden = !session;
  find("#listen").hidden = !session;
  find("#signed-in span").textContent = session ? `Signed in to ${session.address}` : "";
  if (session) showProgress();
  else find("#try").hidden = true;
  showResult();
};
find<HTMLFormElement>("#sign-in").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.target as HTMLFormElement;
  const data = new FormData(form);
  void attempt(async () => {
    const address = jellyfin.cleanAddress(String(data.get("address")));
    session = await jellyfin.signIn(
      address,
      String(data.get("name")),
      String(data.get("password") ?? ""),
    );
    find("#sign-in [name=password]").value = "";
    await store.put("state", "session", session);
    showSession();
  });
});
find("#signed-in cuttle-button").addEventListener("click", () => {
  void attempt(async () => {
    running?.abort();
    audio.pause();
    session = undefined;
    artists = undefined;
    await store.put("state", "session", undefined);
    showSession();
  });
});

void attempt(async () => {
  const [login, songs, times, listened, searches] = await Promise.all([
    store.get<Session>("state", "session"),
    store.get<Chosen>("state", "chosen"),
    store.get<Measured>("state", "measured"),
    store.all<IndexedSong>("songs"),
    store.all<Judged>("judged"),
  ]);
  session = login;
  chosen = songs;
  measured = times ?? NOTHING;
  for (const one of listened) indexed.set(one.song.id, one);
  for (const one of searches) judged.set(one.id, one);
  showSession();
});
