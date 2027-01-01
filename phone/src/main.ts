/** The phone test: does music go on with a locked screen, and can this page reach the servers? */
import "cuttle-ui/alert.js";
import "cuttle-ui/button.js";
import "cuttle-ui/card.js";
import "cuttle-ui/text-field.js";
import "cuttle-ui/toggle-group.js";
import { setStyleTheme } from "cuttle-ui/theme.js";
import { material3 } from "cuttle-ui/themes/material-3.js";

import * as jellyfin from "../../trial/src/jellyfin.ts";
import type { Session, Song } from "../../trial/src/jellyfin.ts";
import { type Entry, runsIn, type Run, SONGS, summary, type What } from "./log.ts";
import { oneStream, type Player, twoPlayers, type Way } from "./player.ts";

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

/** How many tests are kept. */
const KEPT = 6;
let runs: Run[] = [];
let running = false;

const report = (): string =>
  [
    ...runs.map(({ entries, ...facts }) => {
      const since = entries[0]?.at ?? 0;
      const lines = entries.map(({ at, what, hidden, song, note }) =>
        [
          ((at - since) / 1000).toFixed(1),
          what,
          song ?? "",
          hidden ? "locked" : "",
          note ?? "",
        ].join(" "),
      );
      return `${JSON.stringify({ ...facts, ...summary(entries) })}\n${lines.join("\n")}`;
    }),
    navigator.userAgent,
  ].join("\n\n");
const note = (what: What, song?: number, text?: string): void => {
  (runs.at(-1)?.entries as Entry[] | undefined)?.push({
    at: Date.now(),
    what,
    hidden: document.visibilityState === "hidden",
    ...(song !== undefined && { song }),
    ...(text && { note: text }),
  });
  try {
    localStorage.setItem(SAVED, JSON.stringify(runs));
  } catch {
    // Without it, the result is only lost when the page is closed.
  }
  if (document.visibilityState === "visible") showResult();
};
const WAYS = { players: "A", stream: "B", direct: "the first version", file: "the first version" };
const showResult = (): void => {
  const run = runs.at(-1);
  find("#result").hidden = !run;
  if (!run) return;
  const result = summary(run.entries);
  find("#verdict").textContent = result.good
    ? "It works: the music went on while locked."
    : running
      ? "Still going…"
      : result.finished
        ? "All songs played, but the phone was not locked for most of them."
        : "It stopped before the end.";
  const facts = [
    `Way: ${WAYS[run.way]}`,
    `${result.played} of ${SONGS} songs played`,
    `${result.lockedStarts} of them began while locked`,
    `Locked for ${result.lockedMinutes.toFixed(1)} minutes`,
    `Longest silence between songs: ${result.longestGap.toFixed(1)} seconds`,
    `Next on the lock screen: ${result.nextPresses ? "works" : "not pressed yet"}`,
    `Opened as ${run.installed ? "an installed app" : "a page in the browser"}`,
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
// A page that sleeps cannot write it down, but it sees afterwards that time is missing.
let awake = Date.now();
setInterval(() => {
  const away = Date.now() - awake;
  awake = Date.now();
  if (running && away > 20_000) note("slept", undefined, `${Math.round(away / 1000)} seconds`);
}, 5000);

// --- The player, and the controls on the lock screen ---

let session: Session | undefined;
let songs: readonly Song[] = [];
let player: Player | undefined;
let at = 0;

const finish = (): void => {
  running = false;
  player?.stop();
  player = undefined;
  if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "none";
  showButtons();
  showResult();
};
const fail = (error: unknown): void => {
  // A song that takes the place of one that is loading is not a problem.
  if (!running || (error instanceof DOMException && error.name === "AbortError")) return;
  note("error", at, messageOf(error));
  finish();
};
const act = (what: "pause" | "playing" | "next", work: (now: Player) => unknown) => (): void => {
  if (!running || !player) return;
  note(what, at, "on the lock screen");
  work(player);
};
/** Set again for each song, since some phones forget the buttons. */
const showOnLockScreen = (song: Song): void => {
  if (!("mediaSession" in navigator)) return;
  const { mediaSession } = navigator;
  mediaSession.metadata = new MediaMetadata({
    title: song.name,
    artist: song.artist,
    album: `Song ${at + 1} of ${SONGS}`,
    artwork: [
      {
        src: new URL("icon-512.png", document.baseURI).href,
        sizes: "512x512",
        type: "image/png",
      },
    ],
  });
  mediaSession.playbackState = "playing";
  mediaSession.setActionHandler(
    "play",
    act("playing", (now) => {
      mediaSession.playbackState = "playing";
      now.play().catch(fail);
    }),
  );
  mediaSession.setActionHandler(
    "pause",
    act("pause", (now) => {
      mediaSession.playbackState = "paused";
      now.pause();
    }),
  );
  mediaSession.setActionHandler(
    "nexttrack",
    act("next", (now) => now.next()),
  );
  // Only so that phones show the usual three buttons.
  mediaSession.setActionHandler("previoustrack", () => {});
};
const showSong = (ready: boolean): void => {
  const song = songs[at];
  if (!song) return;
  const last = at + 1 >= songs.length;
  const more = last ? "" : ready ? " The next song is loaded." : " Loading the next song…";
  find("#playing").textContent = `${at + 1} of ${SONGS}: ${song.name} – ${song.artist}.${more}`;
};

// --- The page ---

const showButtons = (): void => {
  find("#way").toggleAttribute("disabled", running);
  find("#quick").hidden = running;
  find("#full").hidden = running;
  find("#stop").hidden = !running;
  if (!running) find("#playing").textContent = "";
};
const begin = async (kind: Run["kind"]): Promise<void> => {
  problem.hidden = true;
  if (!session || running) return;
  running = true;
  showButtons();
  find("#playing").textContent = "Loading the first song…";
  try {
    const { songs: drawn } = await jellyfin.drawSongs(session, 4 * SONGS);
    songs = drawn.filter(({ seconds }) => seconds > 60 && seconds < 480).slice(0, SONGS);
    if (songs.length < SONGS) throw new Error("There are not enough songs of a usual length.");
  } catch (error) {
    running = false;
    showButtons();
    tell(error);
    return;
  }
  const way = find<HTMLElement & { value: Way }>("#way").value;
  const installed = matchMedia("(display-mode: standalone)").matches;
  runs = [...runs.slice(1 - KEPT), { kind, way, installed, entries: [] }];
  at = 0;
  note("begin");
  player = (way === "stream" ? oneStream : twoPlayers)({
    session,
    songs,
    ...(kind === "quick" && { last: QUICK_SECONDS }),
    onSong: (song) => {
      at = song;
      note("playing", at);
      showOnLockScreen(songs[at] as Song);
      showSong(false);
    },
    onReady: (song) => {
      note("loaded", song);
      showSong(true);
    },
    onSilence: (song) => note("ended", song),
    onResumed: (song) => note("resumed", song),
    onDone: () => {
      note("done");
      finish();
    },
    onError: fail,
  });
  player.play().catch(fail);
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

// What is left from tests before, which matters most when Chrome closed the page during one.
try {
  runs = [...runsIn(JSON.parse(localStorage.getItem(SAVED) ?? "[]"))];
} catch {
  runs = [];
}
showResult();
void navigator.serviceWorker?.register("./sw.js", { scope: "./" }).catch(console.warn);
