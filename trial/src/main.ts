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
import { average, closest, type IndexedSong } from "./ranking.ts";
import { isDone, type Judged, type Kind, LIMIT, ofTen, result, WANTED } from "./score.ts";
import { decode, mono, PART_SECONDS, partStarts, sameSound } from "./sound.ts";
import * as store from "./store.ts";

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
  find("#averages").replaceChildren(
    line("theme", "Themes"),
    line("song", "Songs"),
    make("p", {}, make("strong", {}, verdict)),
  );
  find("#searches").replaceChildren(
    ...[...judged.values()].map((one) => {
      const good = isDone(one) && ofTen(one) >= LIMIT;
      const intent = isDone(one) ? (good ? "success" : "warning") : "neutral";
      const score = isDone(one) ? number(ofTen(one), 1) : "not done";
      const button = make(
        "cuttle-button",
        { size: "small", variant: "soft", intent },
        `${one.label}: ${score}`,
      );
      button.addEventListener("click", () => showMatches(one));
      return button;
    }),
  );
};
find("#save").addEventListener("click", () => {
  const searches = [...judged.values()].map((one) => ({
    from: one.kind,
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
const search = async (
  kind: Kind,
  label: string,
  wanted: Float32Array,
  without?: Song,
): Promise<void> => {
  const id = `${kind}:${without?.id ?? label.toLowerCase()}`;
  // What was judged stays as it is, also when there are more songs now.
  const matches = closest(wanted, [...indexed.values()], without ? { without } : {});
  const found: Judged = judged.get(id) ?? { id, kind, label, matches, fits: {} };
  judged.set(id, found);
  await store.put("judged", id, found);
  showMatches(found);
  showResult();
};
const field = find("#search cuttle-text-field");
const findButton = find("#search cuttle-button");
const kind = (): Kind => (find("#kind").value === "song" ? "song" : "theme");

const searchTheme = (theme: string): Promise<void> =>
  attempt(async () => {
    field.value = theme;
    findButton.disabled = true;
    findButton.textContent = "Searching…";
    try {
      await search("theme", theme, await clap.ofText(theme));
    } finally {
      findButton.disabled = false;
      findButton.textContent = "Find";
    }
  });
const searchSong = ({ song, vectors }: IndexedSong): Promise<void> =>
  attempt(() => search("song", `${song.name} – ${song.artist}`, average(vectors), song));

const chip = (text: string, pressed: () => void): HTMLElement => {
  const button = make("cuttle-button", { size: "small", variant: "outline" }, text);
  button.addEventListener("click", pressed);
  return button;
};
const showIdeas = (songs?: readonly IndexedSong[]): void => {
  if (kind() === "theme") {
    find("#ideas").replaceChildren(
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
  const done = indexed.size + failed.size;
  const bar = find("#progress");
  bar.max = all;
  bar.value = done;
  const errors = failed.size ? `, ${number(failed.size)} could not be read` : "";
  find("#count").textContent = `${number(indexed.size)} of ${number(all)} songs${errors}`;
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
