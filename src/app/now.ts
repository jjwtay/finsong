/** What is playing, with its buttons and what comes next. */
import { html, nothing, type TemplateResult } from "lit";
import { repeat } from "lit/directives/repeat.js";

import type { Entry } from "../stations/radio.ts";
import { about, type Page } from "./listen.ts";
import { type IconName, icon } from "./icons.ts";

const clock = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

const round = (name: IconName, label: string, act: () => void, active?: boolean): TemplateResult =>
  html`<cuttle-button
    icon-only
    size="large"
    class="round"
    variant=${active ? "soft" : "text"}
    intent=${active ? "primary" : "neutral"}
    aria-label=${label}
    aria-pressed=${active === undefined ? nothing : String(active)}
    .active=${active ?? false}
    @click=${act}
    >${icon(name)}</cuttle-button
  >`;

const row = ({ app }: Page, entry: Entry, place: number): TemplateResult => {
  const { song, why } = entry;
  const choose = ({ detail }: CustomEvent<{ value: string }>): void => {
    if (detail.value === "next") app.playNext(entry);
    else app.removeFromQueue(entry);
  };
  return html`<cuttle-swipe mouse more-label=${`More for ${song.name}`} @cuttle-select=${choose}>
    <cuttle-list-item>
      <cuttle-avatar
        slot="start"
        shape="square"
        src=${app.picture(song, 120)}
        name=${song.name}
      ></cuttle-avatar>
      ${song.name}
      <span slot="description">${song.artist} · ${why}</span>
    </cuttle-list-item>
    ${
      place > 0
        ? html`<cuttle-swipe-action slot="start" value="next" intent="primary" full-swipe
            >${icon("next", "start")}Play next</cuttle-swipe-action
          >`
        : nothing
    }
    <cuttle-swipe-action slot="end" value="remove" intent="danger" full-swipe
      >${icon("remove", "start")}Remove</cuttle-swipe-action
    >
  </cuttle-swipe>`;
};
export const queueList = (page: Page): TemplateResult =>
  html`<cuttle-list label="Up next">
    ${repeat(
      page.app.radio.queue,
      ({ id }) => id,
      (entry, place) => row(page, entry, place),
    )}
  </cuttle-list>`;

/** While somebody drags the position, the song does not move it. */
let dragged: number | undefined;

export const nowPage = (
  page: Page & { readonly close: () => void; readonly wide: boolean; readonly large: boolean },
) => {
  const { app, close, open, wide, large, changed } = page;
  const { radio, player, cover, thumb } = app;
  const { station, current } = radio;
  if (!station || !current) {
    return html`<p class="empty">What you play shows up here.</p>`;
  }
  const { song, why } = current;
  const { playing } = player;
  // Before the first tap, the player does not know the song yet.
  const duration = player.song === song ? player.duration : song.seconds;
  const seconds = Math.min(dragged ?? player.seconds, duration);
  const words = station.start.kind === "words" ? station.start : undefined;
  const choose = ({ detail }: CustomEvent<{ value: string }>): void => {
    if (detail.value === "station") void app.startSong(song);
    else if (detail.value === "sound") app.setSoundOnly(station, !words?.soundOnly);
    else app.again();
  };
  return html`<div class="player">
      <header>
        ${
          wide && !large
            ? nothing
            : html`<cuttle-button icon-only variant="text" aria-label="Back" @click=${close}
                >${icon(wide ? "back" : "close")}</cuttle-button
              >`
        }
        <p>
          <small>${about(station)}</small>
          <strong>${station.name}</strong>
        </p>
        ${
          wide && !large && app.started
            ? html`<cuttle-button
                icon-only
                variant="text"
                aria-label="Show the station large"
                @click=${open}
                >${icon("large")}</cuttle-button
              >`
            : nothing
        }
        <cuttle-menu align="end" from-bottom="phone" @cuttle-select=${choose}>
          <cuttle-button slot="trigger" icon-only variant="text" aria-label="More"
            >${icon("more")}</cuttle-button
          >
          <cuttle-menu-item value="station"
            >${icon("listen", "start")}Start a station from this song</cuttle-menu-item
          >
          ${
            words && (words.genres.length || words.years)
              ? html`<cuttle-menu-item value="sound"
                  >${icon("spark", "start")}${
                    words.soundOnly ? "Use genre and years too" : "Only use the sound"
                  }</cuttle-menu-item
                >`
              : nothing
          }
          <cuttle-menu-item value="again"
            >${icon("again", "start")}Play from the beginning</cuttle-menu-item
          >
        </cuttle-menu>
      </header>
      <img class="art" src=${cover?.address ?? app.picture(song, 600)} alt="" />
      <div class="about">
        <h2>${song.name}</h2>
        <p class="artist">
          ${song.artist}${song.album ? ` · ${song.album}` : ""}${song.year ? `, ${song.year}` : ""}
        </p>
        <p class="why">${icon("spark")}<span>${player.loading ? "Loading…" : why}</span></p>
      </div>
      <div class="time">
        <cuttle-slider
          aria-label="Position"
          min="0"
          .max=${Math.max(1, Math.round(duration))}
          .value=${Math.round(seconds)}
          @input=${({ target }: Event) => {
            dragged = Number((target as HTMLInputElement).value);
            changed();
          }}
          @change=${({ target }: Event) => {
            dragged = undefined;
            player.seek(Number((target as HTMLInputElement).value));
          }}
        ></cuttle-slider>
        <div>
          <span>${clock(seconds)}</span><span>-${clock(Math.max(0, duration - seconds))}</span>
        </div>
      </div>
      <div class="controls">
        ${round("down", "Not in this station", () => app.judge("down"), thumb === "down")}
        ${round("again", "Play from the beginning", () => app.again())}
        <cuttle-button
          icon-only
          intent="primary"
          class="play"
          aria-label=${playing ? "Pause" : "Play"}
          @click=${() => app.toggle()}
          >${icon(playing ? "pause" : "play")}</cuttle-button
        >
        ${round("skip", "Skip", () => app.skip())}
        ${round("up", "More like this", () => app.judge("up"), thumb === "up")}
      </div>
    </div>
    ${
      wide
        ? html`<div class="panel-queue">
            <h3>Up next</h3>
            ${queueList(page)}
          </div>`
        : nothing
    }
    <cuttle-sheet stops="84px 78" height="84px">
      <span slot="title">Up next</span>
      ${wide ? nothing : queueList(page)}
    </cuttle-sheet>`;
};

export const miniPlayer = ({ app, open }: Page): TemplateResult | typeof nothing => {
  const { current } = app.radio;
  const { player } = app;
  if (!app.started || !current) return nothing;
  const { song } = current;
  const { playing, seconds, duration } = player;
  return html`<cuttle-list-item interactive @click=${open}>
      <cuttle-avatar
        slot="start"
        shape="square"
        src=${app.cover?.address ?? app.picture(song, 120)}
        name=${song.name}
      ></cuttle-avatar>
      ${song.name}
      <span slot="description">${song.artist}</span>
      <div slot="end" class="buttons" @click=${(event: Event) => event.stopPropagation()}>
        <cuttle-button
          icon-only
          variant="text"
          aria-label=${playing ? "Pause" : "Play"}
          @click=${() => app.toggle()}
          >${icon(playing ? "pause" : "play")}</cuttle-button
        >
        <cuttle-button icon-only variant="text" aria-label="Skip" @click=${() => app.skip()}
          >${icon("skip")}</cuttle-button
        >
      </div>
    </cuttle-list-item>
    <cuttle-progress
      size="small"
      label="Position"
      .value=${duration ? (100 * seconds) / duration : 0}
    ></cuttle-progress>`;
};
