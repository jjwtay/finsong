/** The phone test: does music go on with a locked screen, and can this page reach the servers? */
import "cuttle-ui/alert.js";
import "cuttle-ui/button.js";
import "cuttle-ui/card.js";
import "cuttle-ui/text-field.js";
import { setStyleTheme } from "cuttle-ui/theme.js";
import { material3 } from "cuttle-ui/themes/material-3.js";

import * as jellyfin from "../../trial/src/jellyfin.ts";
import type { Session, Song } from "../../trial/src/jellyfin.ts";
import { type Entry, SONGS, summary, type What } from "./log.ts";

setStyleTheme(material3);

const QUICK_SECONDS = 40;
const SAVED = "finsong-phone-test";

const find = <T extends HTMLElement = HTMLElement>(selector: string): T => {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`${selector} is missing`);
  return element;
};
const problem = find("#problem");
const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
const tell = (error: unknown): void => {
  problem.hidden = false;
  problem.textContent = /failed to fetch/i.test(messageOf(error))
    ? "It cannot be reached. Check the address and the Wi-Fi, and that Chrome may reach devices on your network (the icon beside the address of this page)."
    : messageOf(error);
};

// --- The log. It is saved at once, so that it survives when Chrome closes the page. ---

let entries: Entry[] = [];
let installed = false;
let way: "direct" | "file" = "direct";
let kind: "quick" | "full" = "quick";
let running = false;

const report = (): string => {
  const { errors, ...numbers } = summary(entries);
  const since = entries[0]?.at ?? 0;
  const lines = entries.map(({ at, what, hidden, song, note }) =>
    [((at - since) / 1000).toFixed(1), what, song ?? "", hidden ? "locked" : "", note ?? ""].join(
      " ",
    ),
  );
  const facts = { kind, way, installed, ...numbers, errors, browser: navigator.userAgent };
  return `${JSON.stringify(facts)}\n${lines.join("\n")}`;
};
const note = (what: What, song?: number, text?: string): void => {
  entries.push({
    at: Date.now(),
    what,
    hidden: document.visibilityState === "hidden",
    ...(song !== undefined && { song }),
    ...(text && { note: text }),
  });
  try {
    localStorage.setItem(SAVED, JSON.stringify({ entries, installed, way, kind }));
  } catch {
    // Without it, the result is only lost when the page is closed.
  }
  if (document.visibilityState === "visible") showResult();
};
const showResult = (): void => {
  const result = summary(entries);
  find("#result").hidden = entries.length === 0;
  find("#verdict").textContent = result.good
    ? "It works: the music went on while locked."
    : running
      ? "Still going…"
      : result.finished
        ? "All songs played, but the phone was not locked for most of them."
        : "It stopped before the end.";
  const facts = [
    `${result.played} of ${SONGS} songs played`,
    `${result.lockedStarts} of them began while locked`,
    `Locked for ${result.lockedMinutes.toFixed(1)} minutes`,
    `Longest silence between songs: ${result.longestGap.toFixed(1)} seconds`,
    `Next on the lock screen: ${result.nextPresses ? "works" : "not pressed yet"}`,
    `Opened as ${installed ? "an installed app" : "a page in the browser"}`,
    ...result.errors.map((error) => `Problem: ${error}`),
  ];
  find("#facts").replaceChildren(
    ...facts.map((fact) => Object.assign(document.createElement("li"), { textContent: fact })),
  );
};
document.addEventListener("visibilitychange", () => {
  if (running) note(document.visibilityState === "hidden" ? "hidden" : "visible");
  else showResult();
});
document.addEventListener("freeze", () => running && note("frozen"));

// --- The player. One element for all songs, since a new one may not start while locked. ---

const audio = new Audio();
let session: Session | undefined;
let songs: readonly Song[] = [];
let at = 0;
/** The next file, when songs are fetched as files. */
let ahead: { readonly id: string; readonly file: Promise<string> } | undefined;
let quit = new AbortController();

const fileOf = (login: Session, song: Song): Promise<string> => {
  if (ahead?.id === song.id) return ahead.file;
  const file = jellyfin
    .wholeFile(login, song, quit.signal)
    .then((bytes) => URL.createObjectURL(new Blob([bytes])));
  // It is asked for again when it is needed, and fails there.
  file.catch(() => (ahead = undefined));
  ahead = { id: song.id, file };
  return file;
};
const playSong = async (): Promise<void> => {
  const song = songs[at];
  if (!session || !song) return;
  const before = audio.src;
  audio.src = way === "direct" ? jellyfin.playAddress(session, song) : await fileOf(session, song);
  if (before.startsWith("blob:")) URL.revokeObjectURL(before);
  if ("mediaSession" in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: song.name,
      artist: song.artist,
      album: `Song ${at + 1} of ${SONGS}`,
      artwork: [{ src: new URL("icon-512.png", document.baseURI).href, sizes: "512x512" }],
    });
  }
  find("#playing").textContent = `${at + 1} of ${SONGS}: ${song.name} – ${song.artist}`;
  await audio.play();
};
const fail = (error: unknown): void => {
  // A new song that takes the place of one that is loading is not a problem.
  if (!running || (error instanceof DOMException && error.name === "AbortError")) return;
  if (way === "direct") {
    note("error", at, `direct: ${messageOf(error)}`);
    way = "file";
    playSong().catch(fail);
    return;
  }
  note("error", at, `file: ${messageOf(error)}`);
  finish();
};
const finish = (): void => {
  running = false;
  quit.abort();
  audio.pause();
  showButtons();
  showResult();
};
const nextSong = (): void => {
  at += 1;
  if (at < songs.length) {
    playSong().catch(fail);
    return;
  }
  note("done");
  finish();
};

audio.addEventListener("loadedmetadata", () => {
  const { duration } = audio;
  if (kind === "quick" && Number.isFinite(duration) && duration > QUICK_SECONDS) {
    audio.currentTime = duration - QUICK_SECONDS;
  }
});
audio.addEventListener("playing", () => {
  if (!running) return;
  note("playing", at);
  const next = songs[at + 1];
  if (way === "file" && session && next) void fileOf(session, next).catch(() => {});
});
audio.addEventListener("pause", () => {
  if (running && !audio.ended) note("pause", at);
});
audio.addEventListener("ended", () => {
  if (!running) return;
  note("ended", at);
  nextSong();
});
if ("mediaSession" in navigator) {
  navigator.mediaSession.setActionHandler("play", () => void audio.play().catch(fail));
  navigator.mediaSession.setActionHandler("pause", () => audio.pause());
  navigator.mediaSession.setActionHandler("nexttrack", () => {
    if (!running) return;
    note("next", at);
    nextSong();
  });
}

// --- The page ---

const showButtons = (): void => {
  find("#quick").hidden = running;
  find("#full").hidden = running;
  find("#stop").hidden = !running;
  if (!running) find("#playing").textContent = "";
};
const begin = async (chosen: typeof kind): Promise<void> => {
  problem.hidden = true;
  if (!session) return;
  try {
    const { songs: drawn } = await jellyfin.drawSongs(session, 4 * SONGS);
    songs = drawn.filter(({ seconds }) => seconds > 60 && seconds < 480).slice(0, SONGS);
    if (songs.length < SONGS) throw new Error("There are not enough songs of a usual length.");
  } catch (error) {
    tell(error);
    return;
  }
  kind = chosen;
  way = "direct";
  installed = matchMedia("(display-mode: standalone)").matches;
  entries = [];
  at = 0;
  ahead = undefined;
  quit = new AbortController();
  running = true;
  note("begin");
  showButtons();
  playSong().catch(fail);
};
find("#quick").addEventListener("click", () => void begin("quick"));
find("#full").addEventListener("click", () => void begin("full"));
find("#stop").addEventListener("click", finish);
find("#copy").addEventListener("click", () => {
  navigator.clipboard.writeText(report()).then(
    () => (find("#copy").textContent = "Copied"),
    (error: unknown) => tell(error),
  );
});

const showSession = (): void => {
  find("#sign-in").hidden = Boolean(session);
  find("#test").hidden = !session;
  find("#lidarr").hidden = !session;
};
/** Runs a form that asks a server, with its button off meanwhile. */
const onSubmit = (selector: string, work: (data: FormData) => Promise<void>): void => {
  const form = find<HTMLFormElement>(`${selector} form`);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    problem.hidden = true;
    const button = find<HTMLElement & { disabled: boolean }>(`${selector} cuttle-button`);
    button.disabled = true;
    work(new FormData(form))
      .catch(tell)
      .finally(() => (button.disabled = false));
  });
};
onSubmit("#sign-in", async (data) => {
  const address = jellyfin.cleanAddress(String(data.get("address")));
  // The login is only kept in this page, and is gone when it closes.
  session = await jellyfin.signIn(
    address,
    String(data.get("name")),
    String(data.get("password") ?? ""),
  );
  showSession();
});
onSubmit("#lidarr", async (data) => {
  const address = jellyfin.cleanAddress(String(data.get("address")));
  const response = await fetch(`${address}/api/v1/artist`, {
    headers: { "X-Api-Key": String(data.get("key")).trim() },
  });
  if (response.status === 401) throw new Error("Lidarr does not know this key.");
  if (!response.ok) throw new Error(`Lidarr answered with an error (${response.status}).`);
  const artists = (await response.json()) as readonly unknown[];
  find("#lidarr-result").textContent = `It works: Lidarr has ${artists.length} artists.`;
});

// What is left from a test before, which matters most when Chrome closed the page during it.
try {
  const saved = localStorage.getItem(SAVED);
  if (saved) ({ entries, installed, way, kind } = JSON.parse(saved) as never);
} catch {
  entries = [];
}
showResult();
void navigator.serviceWorker?.register("./sw.js", { scope: "./" }).catch(console.warn);
