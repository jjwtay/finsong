/** The home page: start something new, or go on with a station. */
import { html, nothing, type TemplateResult } from "lit";
import { repeat } from "lit/directives/repeat.js";

import type { Song } from "../core/song.ts";
import { type Station, yearsText } from "../stations/station.ts";
import { artistIn } from "../stations/understand.ts";
import { type App, FEW_SONGS } from "./app.ts";
import { icon } from "./icons.ts";

export interface Page {
  readonly app: App;
  readonly changed: () => void;
  /** Shows what is playing. */
  readonly open: () => void;
}

export const megabytes = (bytes: number): string => (bytes / 1e6).toFixed(0);
export const count = (songs: number): string => songs.toLocaleString("en-US");

/** What a station starts from, in words. */
export const about = ({ start }: Station): string => {
  if (start.kind === "song") return "From a song";
  if (start.kind === "artist") return "Sounds like this artist";
  const { genres, years, soundOnly } = start;
  if (soundOnly || (!genres.length && !years)) return "From how it sounds";
  return [genres.length ? `Genre ${genres.join(" ")}` : "", years ? yearsText(years) : ""]
    .filter(Boolean)
    .join(", ");
};

let typed = "";
/** What was started from the list, which is closed then. */
let chosen = "";

const startText = async ({ app, open, changed }: Page, text: string): Promise<void> => {
  if (!text.trim()) return;
  // The words stay where they are until the station plays, and only the list closes.
  typed = text;
  chosen = text;
  changed();
  const before = app.radio.current;
  await app.startWords(text);
  if (chosen !== text || app.making || app.radio.current === before) return;
  typed = "";
  changed();
  open();
};
const startSong = (page: Page, song: Song): void => {
  typed = "";
  void page.app.startSong(song);
  page.open();
};

const found = (page: Page): TemplateResult | typeof nothing => {
  const { app } = page;
  const text = typed.trim();
  if (text.length < 2 || typed === chosen) return nothing;
  const artist = artistIn(text, app.library.artists);
  const songs = app.library.find(text, artist ? 3 : 4);
  const [face] = artist ? app.library.songsOf(artist.id) : [];
  return html`<cuttle-list label="Ways to start" class="found">
    ${
      artist
        ? html`<cuttle-list-item interactive @click=${() => startText(page, text)}>
            <cuttle-avatar
              slot="start"
              shape="square"
              src=${app.picture(face, 120)}
              name=${artist.name}
            ></cuttle-avatar>
            ${artist.name}
            <span slot="description">Music that sounds like this artist</span>
          </cuttle-list-item>`
        : html`<cuttle-list-item interactive @click=${() => startText(page, text)}>
            <cuttle-avatar slot="start" shape="square" intent="primary"
              >${icon("spark")}</cuttle-avatar
            >
            “${text}”
            <span slot="description">A station with this feeling</span>
          </cuttle-list-item>`
    }
    ${repeat(
      songs,
      ({ id }) => id,
      (song) =>
        html`<cuttle-list-item interactive @click=${() => startSong(page, song)}>
          <cuttle-avatar
            slot="start"
            shape="square"
            src=${app.picture(song, 120)}
            name=${song.name}
          ></cuttle-avatar>
          ${song.name}
          <span slot="description">${song.artist} · Songs like this one</span>
        </cuttle-list-item>`,
    )}
  </cuttle-list>`;
};

const MOODS = ["Calm piano", "Loud guitars", "Happy dance music"];
/** Ideas that fit the library: its most common genres, next to some moods. */
const ideas = ({ library, genres }: App): readonly string[] => {
  if (!library.songs.length || !genres.songs) return MOODS;
  const counts = new Map<string, number>();
  for (const song of library.songs) {
    for (const genre of song.genres) counts.set(genre, (counts.get(genre) ?? 0) + 1);
  }
  const top = [...counts].toSorted((a, b) => b[1] - a[1]).slice(0, 3);
  return [...top.map(([genre]) => genre), ...MOODS, "90s music"];
};
let ideasOf: { readonly library: App["library"]; readonly ideas: readonly string[] } | undefined;

const search = (page: Page): TemplateResult => {
  const { app, changed } = page;
  if (ideasOf?.library !== app.library) ideasOf = { library: app.library, ideas: ideas(app) };
  return html`<div class="search">
      <form
        @submit=${(event: SubmitEvent) => {
          event.preventDefault();
          void startText(page, typed);
        }}
      >
        <cuttle-text-field
          label="An artist, a mood, a genre or a song"
          type="search"
          autocomplete="off"
          .value=${typed}
          @input=${({ target }: Event) => {
            typed = (target as HTMLInputElement).value;
            chosen = "";
            changed();
          }}
          >${icon("search", "start")}</cuttle-text-field
        >
        <cuttle-button type="submit" intent="primary" size="large"
          >${icon("play", "start")}Play</cuttle-button
        >
      </form>
      ${found(page)}
    </div>
    ${app.making || app.libraryProblem || !app.library.songs.length ? status(app) : nothing}
    <div class="ideas">
      ${ideasOf.ideas.map(
        (idea) =>
          html`<cuttle-button size="small" variant="outline" @click=${() => startText(page, idea)}
            >${idea}</cuttle-button
          >`,
      )}
    </div>`;
};

const waiting = (text: string, done?: number, total?: number): TemplateResult =>
  html`<div class="status" role="status">
    <span>${text}</span>
    <cuttle-progress
      label="Getting ready"
      .value=${total ? (100 * (done ?? 0)) / total : null}
    ></cuttle-progress>
  </div>`;

/** What the app is busy with, when somebody has to wait for it. */
const status = (app: App): TemplateResult => {
  const { reading, making, downloads, library, libraryProblem, listener, sounds } = app;
  const after = making ? ` “${making}” starts right after.` : "";
  if (libraryProblem) {
    return html`<cuttle-alert intent="danger">
      <span slot="title">Your songs could not be read</span>
      ${libraryProblem}${after}
      <cuttle-button
        slot="end"
        size="small"
        variant="text"
        @click=${() => app.checkLibrary({ now: true })}
        >Try again</cuttle-button
      >
    </cuttle-alert>`;
  }
  if (reading && !library.songs.length) {
    const { done, total } = reading;
    const so = total ? `: ${count(done)} of ${count(total)} songs.` : ", which is only slow once.";
    return waiting(`Reading your library${so}${after}`, done, total);
  }
  if (making) {
    const { text } = downloads;
    if (!text) return waiting(`Getting “${making}” ready…`);
    const { loaded, total } = text;
    const size = `${megabytes(loaded)} of ${megabytes(total)} MB, only the first time.`;
    return waiting(`Downloading the part that understands words: ${size}${after}`, loaded, total);
  }
  if (library.songs.length && sounds.size < Math.min(FEW_SONGS, library.songs.length / 2)) {
    return html`<p class="status">
      ${
        listener.running
          ? `Finsong is getting to know your music: ${count(sounds.size)} songs so far. Artists and genres work already, and moods get better with every song.`
          : `Finsong knows ${count(sounds.size)} of your songs here. Artists and genres work already. For moods, go to Settings, and open the index file from your computer or let it listen here.`
      }
    </p>`;
  }
  return html``;
};

const card = (page: Page, station: Station): TemplateResult => {
  const { app, open } = page;
  const likes = app.likes(station);
  const words = station.start.kind === "words" ? station.start : undefined;
  const choose = ({ detail }: CustomEvent<{ value: string }>): void => {
    if (detail.value === "delete") app.remove(station);
    else app.setSoundOnly(station, !words?.soundOnly);
  };
  return html`<cuttle-card class="station">
    <img
      slot="media"
      src=${app.picture(app.library.get(station.face ?? ""))}
      alt=""
      loading="lazy"
    />
    <h3 slot="title">${station.name}</h3>
    <span slot="description">
      ${likes ? `${likes} ${likes === 1 ? "thumb" : "thumbs"} up` : about(station)}
    </span>
    <div slot="actions" class="row">
      <cuttle-button
        intent="primary"
        variant="soft"
        size="small"
        aria-label=${`Play ${station.name}`}
        @click=${() => {
          app.play(station);
          open();
        }}
        >${icon("play", "start")}Play</cuttle-button
      >
      <cuttle-menu align="end" from-bottom="phone" @cuttle-select=${choose}>
        <cuttle-button
          slot="trigger"
          icon-only
          variant="text"
          aria-label=${`More for ${station.name}`}
          >${icon("more")}</cuttle-button
        >
        ${
          words && (words.genres.length || words.years)
            ? html`<cuttle-menu-item value="sound"
                >${icon("listen", "start")}${
                  words.soundOnly ? "Use genre and years too" : "Only use the sound"
                }</cuttle-menu-item
              >`
            : nothing
        }
        <cuttle-menu-item value="delete" intent="danger"
          >${icon("remove", "start")}Delete this station</cuttle-menu-item
        >
      </cuttle-menu>
    </div>
  </cuttle-card>`;
};

const goOn = ({ app, open }: Page): TemplateResult | typeof nothing => {
  const { station, current } = app.radio;
  if (app.started || !station || !current) return nothing;
  return html`<section class="continue">
    <img src=${app.cover?.address ?? app.picture(current.song, 600)} alt="" />
    <div>
      <p>Your last station</p>
      <h2>${station.name}</h2>
      <cuttle-button
        intent="primary"
        size="large"
        @click=${() => {
          void app.goOn();
          open();
        }}
        >${icon("play", "start")}Continue</cuttle-button
      >
    </div>
  </section>`;
};

export const listenPage = (page: Page): TemplateResult => {
  const { app } = page;
  const shown = app.stations.filter(
    ({ id }) => app.started || !app.radio.current || id !== app.radio.station?.id,
  );
  return html`<h1>What do you want to hear?</h1>
    ${search(page)}
    ${app.making || app.libraryProblem || !app.library.songs.length ? nothing : status(app)}
    ${goOn(page)}
    ${
      shown.length
        ? html`<h2>Your stations</h2>
            <div class="stations">
              ${repeat(
                shown,
                ({ id }) => id,
                (station) => card(page, station),
              )}
            </div>`
        : nothing
    }`;
};
