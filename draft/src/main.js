/** The pages of the draft, out of Cuttle components. Nothing here plays or saves anything. */
import "cuttle-ui/alert.js";
import "cuttle-ui/avatar.js";
import "cuttle-ui/badge.js";
import "cuttle-ui/button.js";
import "cuttle-ui/card.js";
import "cuttle-ui/list.js";
import "cuttle-ui/menu.js";
import "cuttle-ui/nav.js";
import "cuttle-ui/progress.js";
import "cuttle-ui/sheet.js";
import "cuttle-ui/slider.js";
import "cuttle-ui/swipe.js";
import "cuttle-ui/switch.js";
import "cuttle-ui/tab-bar.js";
import "cuttle-ui/text-field.js";
import { setStyleTheme } from "cuttle-ui/theme.js";
import { material3 } from "cuttle-ui/themes/material-3.js";
import { toast } from "cuttle-ui/toast.js";

import { icon } from "./icons.js";
import * as radio from "./radio.js";
import { ARTISTS, IDEAS, SONGS } from "./songs.js";

setStyleTheme(material3);
const { state } = radio;

// --- Helpers ---

const $ = (selector) => document.querySelector(selector);
/** Makes an element. What starts with "on" is a listener, and the rest are attributes. */
const h = (tag, attributes = {}, ...children) => {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (name.startsWith("on")) element.addEventListener(name.slice(2), value);
    else if (value === true) element.setAttribute(name, "");
    else if (value !== false && value !== undefined) element.setAttribute(name, value);
  }
  element.append(...children.flat().filter(Boolean));
  return element;
};
const iconButton = (name, label, onclick, more = {}) =>
  h(
    "cuttle-button",
    { "icon-only": true, variant: "text", "aria-label": label, onclick, ...more },
    icon(name),
  );
const clock = (seconds) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
const wide = matchMedia("(min-width: 1000px)");

// --- What the buttons do ---

let page = "listen";
let nowOpen = false;

const openNow = (open) => {
  nowOpen = open;
  document.body.classList.toggle("now-open", open && !wide.matches);
  showNow();
};
const play = (station) => {
  radio.start(station);
  showAll();
  openNow(true);
};
const togglePlaying = () => {
  state.playing = !state.playing;
  if (!state.started) {
    state.started = true;
    showAll();
  }
  showPlaying();
};
const skip = () => {
  radio.next();
  showAll();
};
const judge = (fits) => {
  const { song, station } = state;
  const before = radio.thumb();
  radio.judge(fits);
  if (fits && before !== true) {
    station.likes += 1;
    toast(`More like this in ${station.name}`);
  } else if (!fits && before !== false) {
    radio.next();
    toast(`${song.name} will not play here again`, {
      action: { label: "Undo", onClick: () => state.fits.delete(`${station.id}:${song.id}`) },
    });
  }
  showAll();
};

// --- Now playing ---

const queueRow = ({ song, why }, place) => {
  const row = h(
    "cuttle-swipe",
    { mouse: true, "more-label": `More for ${song.name}` },
    h(
      "cuttle-list-item",
      {},
      h("cuttle-avatar", { slot: "start", shape: "square", src: song.cover, name: song.name }),
      song.name,
      h("span", { slot: "description" }, `${song.artist} · ${why}`),
    ),
    place > 0 &&
      h(
        "cuttle-swipe-action",
        { slot: "start", value: "next", intent: "primary", "full-swipe": true },
        icon("next", "start"),
        "Play next",
      ),
    h(
      "cuttle-swipe-action",
      { slot: "end", value: "remove", intent: "danger", "full-swipe": true },
      icon("remove", "start"),
      "Remove",
    ),
  );
  row.addEventListener("cuttle-select", ({ detail }) => {
    const [taken] = state.queue.splice(place, 1);
    if (detail.value === "next") state.queue.unshift(taken);
    radio.refill();
    showQueue();
  });
  return row;
};
const queue = h("cuttle-list", { label: "Up next" });
const showQueue = () => queue.replaceChildren(...state.queue.map(queueRow));

const position = h("cuttle-slider", {
  "aria-label": "Position",
  min: 0,
  oninput: ({ target }) => {
    state.at = Number(target.value);
    showTime();
  },
});
const passed = h("span");
const left = h("span");
const showTime = () => {
  position.value = Math.floor(state.at);
  passed.textContent = clock(state.at);
  left.textContent = `-${clock(state.song.seconds - state.at)}`;
  const bar = $("#mini cuttle-progress");
  if (bar) bar.value = (100 * state.at) / state.song.seconds;
};

const playButtons = [];
const playButton = (more = {}) => {
  const button = h("cuttle-button", {
    "icon-only": true,
    onclick: (event) => {
      event.stopPropagation();
      togglePlaying();
    },
    ...more,
  });
  playButtons.push(button);
  return button;
};
const showPlaying = () => {
  for (const button of playButtons) {
    button.replaceChildren(icon(state.playing ? "pause" : "play"));
    button.setAttribute("aria-label", state.playing ? "Pause" : "Play");
  }
};

const art = h("img", { class: "art", alt: "" });
const songName = h("h2");
const songArtist = h("p", { class: "artist" });
const why = h("span");
const stationName = h("strong");
const like = iconButton("up", "More like this", () => judge(true), {
  size: "large",
  class: "round",
});
const dislike = iconButton("down", "Not in this station", () => judge(false), {
  size: "large",
  class: "round",
});
const sheet = h(
  "cuttle-sheet",
  { stops: "84px 78", height: "84px" },
  h("span", { slot: "title" }, "Up next"),
);
const inPanel = h("div", { class: "panel-queue" }, h("h3", {}, "Up next"));

const buildNow = () =>
  $("#now").append(
    h(
      "div",
      { class: "player" },
      h(
        "header",
        {},
        iconButton("close", "Back", () => openNow(false), { class: "phone" }),
        h("p", {}, h("small", {}, "Station"), stationName),
        h(
          "cuttle-menu",
          {
            align: "end",
            "from-bottom": "phone",
            "oncuttle-select": ({ detail }) => songMenu(detail.value),
          },
          h(
            "cuttle-button",
            { slot: "trigger", "icon-only": true, variant: "text", "aria-label": "More" },
            icon("more"),
          ),
          h(
            "cuttle-menu-item",
            { value: "station" },
            icon("listen", "start"),
            "Start a station from this song",
          ),
          h(
            "cuttle-menu-item",
            { value: "again" },
            icon("again", "start"),
            "Play from the beginning",
          ),
        ),
      ),
      art,
      h(
        "div",
        { class: "about" },
        songName,
        songArtist,
        h("p", { class: "why" }, icon("spark"), why),
      ),
      h("div", { class: "time" }, position, h("div", {}, passed, left)),
      h(
        "div",
        { class: "controls" },
        dislike,
        iconButton("again", "Play from the beginning", () => songMenu("again"), {
          size: "large",
          class: "round",
        }),
        playButton({ intent: "primary", class: "play" }),
        iconButton("skip", "Skip", skip, { size: "large", class: "round" }),
        like,
      ),
    ),
    inPanel,
    sheet,
  );
const songMenu = (value) => {
  if (value === "station") play(radio.fromSong(state.song));
  else {
    state.at = 0;
    showTime();
  }
};
const showNow = () => {
  const { song, station } = state;
  document.documentElement.style.setProperty("--accent", song.accent);
  art.src = song.cover;
  songName.textContent = song.name;
  songArtist.textContent = `${song.artist} · ${song.album}, ${song.year}`;
  why.textContent = state.why;
  stationName.textContent = station.name;
  position.max = song.seconds;
  const fits = radio.thumb();
  like.active = fits === true;
  like.setAttribute("variant", fits === true ? "soft" : "text");
  like.setAttribute("intent", fits === true ? "primary" : "neutral");
  (wide.matches ? inPanel : sheet).append(queue);
  if (nowOpen && !wide.matches) sheet.show();
  else sheet.close();
  showQueue();
  showTime();
  showPlaying();
};

// --- The bar on the other pages ---

const mini = {
  cover: h("cuttle-avatar", { slot: "start", shape: "square" }),
  name: document.createTextNode(""),
  about: h("span", { slot: "description" }),
};
const buildMini = () =>
  $("#mini").append(
    h(
      "cuttle-list-item",
      { interactive: true, onclick: () => openNow(true) },
      mini.cover,
      mini.name,
      mini.about,
      h(
        "div",
        { slot: "end", class: "buttons", onclick: (event) => event.stopPropagation() },
        playButton({ variant: "text" }),
        iconButton("skip", "Skip", skip),
      ),
    ),
    h("cuttle-progress", { size: "small", label: "Position", value: 0 }),
  );
const showMini = () => {
  const { song } = state;
  mini.cover.setAttribute("src", song.cover);
  mini.cover.setAttribute("name", song.name);
  mini.name.data = song.name;
  mini.about.textContent = song.artist;
  $("#mini").hidden = !state.started;
};

// --- Listen ---

const startText = (text) => text.trim() && play(radio.fromWords(text.trim()));

const searchBox = () => {
  const field = h("cuttle-text-field", {
    label: "A mood, a style or a song",
    type: "search",
    autocomplete: "off",
  });
  field.append(icon("search", "start"));
  const found = h("cuttle-list", { label: "Ways to start", class: "found", hidden: true });
  field.addEventListener("input", () => {
    const text = String(field.value).trim();
    found.hidden = text.length < 2;
    if (found.hidden) return;
    const songs = SONGS.filter(({ name, artist }) =>
      `${name} ${artist}`.toLowerCase().includes(text.toLowerCase()),
    ).slice(0, 4);
    found.replaceChildren(
      h(
        "cuttle-list-item",
        { interactive: true, onclick: () => startText(text) },
        h("cuttle-avatar", { slot: "start", shape: "square", intent: "primary" }, icon("spark")),
        `“${text}”`,
        h("span", { slot: "description" }, "A station with this feeling"),
      ),
      ...songs.map((song) =>
        h(
          "cuttle-list-item",
          { interactive: true, onclick: () => play(radio.fromSong(song)) },
          h("cuttle-avatar", { slot: "start", shape: "square", src: song.cover, name: song.name }),
          song.name,
          h("span", { slot: "description" }, `${song.artist} · Songs like this one`),
        ),
      ),
    );
  });
  const form = h(
    "form",
    {
      onsubmit: (event) => {
        event.preventDefault();
        startText(String(field.value));
      },
    },
    field,
    h(
      "cuttle-button",
      { type: "submit", intent: "primary", size: "large" },
      icon("play", "start"),
      "Play",
    ),
  );
  return h("div", { class: "search" }, form, found);
};
const stationCard = (station) => {
  const card = h(
    "cuttle-card",
    { class: "station" },
    h("img", { slot: "media", src: station.face.cover, alt: "" }),
    h("h3", { slot: "title" }, station.name),
    h("span", { slot: "description" }, station.likes ? `${station.likes} thumbs up` : "New"),
    h(
      "div",
      { slot: "actions", class: "row" },
      h(
        "cuttle-button",
        {
          intent: "primary",
          variant: "soft",
          onclick: () => play(station),
          "aria-label": `Play ${station.name}`,
        },
        icon("play", "start"),
        "Play",
      ),
      h(
        "cuttle-menu",
        {
          align: "end",
          "from-bottom": "phone",
          "oncuttle-select": () => {
            const before = state.stations;
            state.stations = before.filter((one) => one !== station);
            showPage();
            toast(`${station.name} is gone`, {
              action: {
                label: "Undo",
                onClick: () => {
                  state.stations = before;
                  showPage();
                },
              },
            });
          },
        },
        h(
          "cuttle-button",
          {
            slot: "trigger",
            "icon-only": true,
            variant: "text",
            "aria-label": `More for ${station.name}`,
          },
          icon("more"),
        ),
        h(
          "cuttle-menu-item",
          { value: "delete", intent: "danger" },
          icon("remove", "start"),
          "Delete this station",
        ),
      ),
    ),
  );
  return card;
};
const listenPage = () => {
  const { station, song } = state;
  return [
    h("h1", {}, "What do you want to hear?"),
    searchBox(),
    h(
      "div",
      { class: "ideas" },
      IDEAS.map((idea) =>
        h(
          "cuttle-button",
          { size: "small", variant: "outline", onclick: () => startText(idea) },
          idea,
        ),
      ),
    ),
    !state.started &&
      h(
        "section",
        { class: "continue" },
        h("img", { src: song.cover, alt: "" }),
        h(
          "div",
          {},
          h("p", {}, "Your last station"),
          h("h2", {}, station.name),
          h(
            "cuttle-button",
            {
              intent: "primary",
              size: "large",
              onclick: () => {
                Object.assign(state, { playing: true, started: true });
                showAll();
                openNow(true);
              },
            },
            icon("play", "start"),
            "Continue",
          ),
        ),
      ),
    h("h2", {}, "Your stations"),
    h(
      "div",
      { class: "stations" },
      state.stations.filter((one) => state.started || one !== station).map(stationCard),
    ),
  ];
};

// --- New artists ---

const answers = new Map();
const artistCard = (artist) => {
  const answer = (value) => {
    answers.set(artist.name, value);
    showAll();
    toast(value === "added" ? `${artist.name} was added to Lidarr` : `No more ${artist.name}`, {
      action: {
        label: "Undo",
        onClick: () => {
          answers.delete(artist.name);
          showAll();
        },
      },
    });
  };
  const added = answers.get(artist.name) === "added";
  return h(
    "cuttle-card",
    { class: "artist-card" },
    h("img", { slot: "media", src: artist.cover, alt: "" }),
    h("h3", { slot: "title" }, artist.name),
    h("span", { slot: "description" }, artist.about),
    h("p", { class: "why" }, icon("spark"), h("span", {}, `You like ${artist.like}`)),
    h(
      "div",
      { slot: "actions", class: "row" },
      added
        ? h(
            "cuttle-badge",
            { intent: "success", variant: "soft", size: "large" },
            icon("check", "start"),
            "In Lidarr",
          )
        : [
            h(
              "cuttle-button",
              { intent: "primary", onclick: () => answer("added") },
              icon("add", "start"),
              "Add to Lidarr",
            ),
            h("cuttle-button", { variant: "text", onclick: () => answer("no") }, "Not for me"),
          ],
    ),
  );
};
const waiting = () => ARTISTS.filter(({ name }) => !answers.has(name)).length;
const artistsPage = () => {
  const shown = ARTISTS.filter(({ name }) => answers.get(name) !== "no");
  return [
    h("h1", {}, "New artists for you"),
    h("p", { class: "lead" }, "Picked from your thumbs. Nothing is added until you say so."),
    shown.length
      ? h("div", { class: "artists" }, shown.map(artistCard))
      : h("p", {}, "That was all for now. More thumbs bring more artists."),
  ];
};

// --- Settings ---

let saved = false;
let digesting = true;
const settingsPage = () => [
  h("h1", {}, "Settings"),
  !saved &&
    h(
      "cuttle-alert",
      { intent: "info" },
      h("span", { slot: "title" }, "It may be time for a backup"),
      "You gave 52 thumbs since the last one.",
      h(
        "cuttle-button",
        { slot: "end", size: "small", variant: "text", onclick: backUp },
        "Back up",
      ),
    ),
  h(
    "div",
    { class: "settings" },
    h(
      "cuttle-card",
      {},
      h("h3", { slot: "title" }, "Listening to your library"),
      h(
        "span",
        { slot: "description" },
        digesting ? "About 5 hours to go. You can play music meanwhile." : "Paused",
      ),
      h("cuttle-progress", { value: 21480, max: 30000, label: "Songs listened to" }),
      h("p", {}, "21,480 of 30,000 songs"),
      h(
        "cuttle-button",
        {
          slot: "actions",
          variant: "outline",
          onclick: () => {
            digesting = !digesting;
            showPage();
          },
        },
        digesting ? "Pause" : "Go on",
      ),
    ),
    h(
      "cuttle-card",
      {},
      h("h3", { slot: "title" }, "Backups"),
      h("span", { slot: "description" }, saved ? "Saved just now" : "Last one: December 12"),
      h("cuttle-switch", { checked: true }, "Remind me"),
      h("cuttle-button", { slot: "actions", variant: "outline", onclick: backUp }, "Back up now"),
    ),
    h(
      "cuttle-card",
      {},
      h("h3", { slot: "title" }, "Jellyfin"),
      h("span", { slot: "description" }, "Connected at http://192.168.1.50:8096"),
      h("cuttle-button", { slot: "actions", variant: "text" }, "Sign out"),
    ),
    h(
      "cuttle-card",
      {},
      h("h3", { slot: "title" }, "Lidarr"),
      h("span", { slot: "description" }, "Connected. Used for new artists."),
      h("cuttle-switch", { checked: true }, "Suggest new artists"),
    ),
  ),
  h(
    "p",
    { class: "note" },
    "This is a draft: songs, artists and numbers are made up, and nothing plays.",
  ),
];
function backUp() {
  saved = true;
  showPage();
  toast("Your stations and thumbs are saved.", { intent: "success" });
}

// --- All together ---

const PAGES = [
  ["listen", "Listen", listenPage],
  ["artists", "New artists", artistsPage],
  ["settings", "Settings", settingsPage],
];
const go = (to) => {
  page = to;
  openNow(false);
  showPage();
  scrollTo(0, 0);
};
const links = () => {
  const items = (tag) =>
    PAGES.map(([id, name]) =>
      h(
        tag,
        { current: id === page, onclick: () => go(id) },
        icon(id, "start"),
        name,
        id === "artists" &&
          waiting() > 0 &&
          h(
            "cuttle-badge",
            { slot: "end", size: "small", intent: "primary", "aria-label": `${waiting()} new` },
            String(waiting()),
          ),
      ),
    );
  $("#side").replaceChildren(
    h("p", { class: "logo" }, icon("listen"), "Finsong"),
    h("cuttle-nav", { label: "Finsong" }, items("cuttle-nav-item")),
  );
  $("#tabs").replaceChildren(
    h("cuttle-tab-bar", { label: "Finsong" }, items("cuttle-tab-bar-item")),
  );
};
const showPage = () => {
  const [, , build] = PAGES.find(([id]) => id === page);
  $("#page").replaceChildren(...build().filter(Boolean));
  links();
};
const showAll = () => {
  showPage();
  showNow();
  showMini();
};

buildNow();
buildMini();
showAll();
wide.addEventListener("change", () => openNow(nowOpen));
setInterval(() => {
  if (!state.playing) return;
  state.at += 1;
  if (state.at >= state.song.seconds) skip();
  else showTime();
}, 1000);
