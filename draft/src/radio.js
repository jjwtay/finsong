/** A pretend radio: chooses songs by the words that describe them, and learns from thumbs. */
import { SONGS, STATIONS } from "./songs.js";

const AHEAD = 6;

export const state = {
  stations: [...STATIONS],
  station: STATIONS[0],
  song: STATIONS[0].face,
  why: "",
  queue: [],
  at: 62,
  playing: false,
  /** Whether something played since the app was opened. */
  started: false,
  fits: new Map(),
};

const key = (song) => `${state.station.id}:${song.id}`;
export const thumb = (song = state.song) => state.fits.get(key(song));

/** Why a song is here, in words for the listener. */
const reason = (song) => {
  const liked = SONGS.find(
    (one) =>
      one !== song && thumb(one) === true && one.words.some((word) => song.words.includes(word)),
  );
  if (liked) return `Because you liked ${liked.name}`;
  const shared = song.words.filter((word) => state.station.words.includes(word));
  if (shared.length) return `Matches ${shared.slice(0, 2).join(" and ")}`;
  return "Something a little different";
};

const score = (song) => {
  const { words } = state.station;
  let sum = song.words.filter((word) => words.includes(word)).length * 2;
  for (const one of SONGS) {
    const fits = thumb(one);
    if (fits === undefined) continue;
    const same = one.words.filter((word) => song.words.includes(word)).length;
    sum += fits ? same : -same;
  }
  return sum + Math.random();
};

/** Keeps a few songs ahead, so that it never ends. */
export const refill = () => {
  const taken = new Set([state.song, ...state.queue.map(({ song }) => song)]);
  const ranked = SONGS.filter((song) => !taken.has(song) && thumb(song) !== false)
    .map((song) => ({ song, score: score(song) }))
    .toSorted((a, b) => b.score - a.score);
  while (state.queue.length < AHEAD && ranked.length) {
    const { song } = ranked.shift();
    state.queue.push({ song, why: reason(song) });
  }
};

export const next = () => {
  refill();
  const { song, why } = state.queue.shift();
  Object.assign(state, { song, why, at: 0 });
  refill();
};

/** A thumb changes what comes next, except the song that is next already. */
export const judge = (fits) => {
  if (thumb() === fits) state.fits.delete(key(state.song));
  else state.fits.set(key(state.song), fits);
  state.queue.splice(1);
  refill();
};

export const start = (station) => {
  const face = station.from === "song" ? station.face : undefined;
  Object.assign(state, { station, queue: [], at: 0, playing: true, started: true });
  state.stations = [station, ...state.stations.filter((one) => one !== station)];
  state.song = undefined;
  if (face) Object.assign(state, { song: face, why: "You started from this song" });
  else next();
  refill();
};

const KNOWN = new Set(SONGS.flatMap(({ words }) => words));
const ALSO = {
  guitars: "guitar",
  synths: "synth",
  party: "dance",
  relaxing: "calm",
  quiet: "calm",
  sad: "soft",
  heavy: "metal",
  night: "night",
};

/** A station from words. The real one understands any words; this one only knows a few. */
export const fromWords = (text) => {
  const words = text.toLowerCase().split(/[^a-z]+/);
  const known = words.map((word) => ALSO[word] ?? word).filter((word) => KNOWN.has(word));
  const station = { id: Date.now(), name: text, from: "theme", words: known, likes: 0 };
  const best = SONGS.toSorted(
    (a, b) =>
      b.words.filter((word) => known.includes(word)).length -
      a.words.filter((word) => known.includes(word)).length,
  );
  return { ...station, face: known.length ? best[0] : SONGS[(text.length * 7) % SONGS.length] };
};
export const fromSong = (song) => ({
  id: Date.now(),
  name: `Like ${song.name}`,
  from: "song",
  words: song.words,
  likes: 0,
  face: song,
});

state.why = reason(state.song);
refill();
