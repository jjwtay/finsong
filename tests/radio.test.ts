import { describe, expect, it } from "vitest";

import type { Song } from "../src/core/song.ts";
import { AHEAD, Radio } from "../src/stations/radio.ts";
import type { Happened, Start, Station, What } from "../src/stations/station.ts";
import { pack, Sounds } from "../src/stations/vectors.ts";
import { between, chance, numberOf, row, song } from "./helpers.ts";

const make = (ears: ReturnType<typeof row>, start: Start, seed = 1) => {
  const events: Happened[] = [];
  let now = 0;
  const radio = new Radio({
    ears: () => ears,
    events: () => events,
    record: (station: Station, { id }: Song, what: What, part?: number) =>
      void events.push({
        id: String(events.length),
        at: now,
        station: station.id,
        song: id,
        what,
        ...(part !== undefined && { part }),
      }),
    random: chance(seed),
    now: () => (now += 200_000),
  });
  const station: Station = { id: "a", name: "A", start, playedAt: 0 };
  const play = (count: number): readonly Song[] =>
    Array.from({ length: count }, () => {
      const entry = radio.next();
      radio.record("play");
      return entry?.song as Song;
    });
  return { radio, station, events, play };
};
const mean = (songs: readonly Song[]): number =>
  songs.reduce((sum, one) => sum + numberOf(one), 0) / songs.length;
const queued = (radio: Radio): readonly Song[] => radio.queue.map((entry) => entry.song);

describe("a station", () => {
  it("starts with the song, and goes on with songs that sound like it", () => {
    const { radio, station } = make(row(200), { kind: "song", song: "s0" });
    radio.start(station, { song: row(200).songs[0] as Song, why: "" });
    expect(radio.current?.song.id).toBe("s0");
    expect(radio.queue).toHaveLength(AHEAD);
    expect(mean(queued(radio))).toBeLessThan(50);
  });
  it("never ends, and does not repeat a song soon", () => {
    const { radio, station, play } = make(row(60), { kind: "song", song: "s0" });
    radio.start(station);
    const songs = play(300);
    expect(songs.every(Boolean)).toBe(true);
    for (let n = 0; n < songs.length; n++) {
      expect(songs.slice(Math.max(0, n - 25), n)).not.toContain(songs[n]);
    }
  });
  it("still plays when there is only one song", () => {
    const { radio, station, play } = make(row(2), { kind: "song", song: "s0" });
    radio.start(station);
    expect(play(10).every(Boolean)).toBe(true);
  });
  it("is not the same each time", () => {
    const [one, other] = [1, 99].map((seed) => {
      const { radio, station } = make(row(200), { kind: "song", song: "s0" }, seed);
      radio.start(station);
      return queued(radio).map(({ id }) => id);
    });
    expect(one).not.toEqual(other);
  });
  it("leaves room between songs of the same artist, also with a guest", () => {
    const names = ["Ada Moss", "Ada Moss feat. Bo", "Cleo", "Dan", "Eve", "Finn", "Gus"];
    const ears = row(210, (n) => ({ artist: names[n % 7] as string }));
    const { radio, station, play } = make(ears, { kind: "song", song: "s0" });
    radio.start(station);
    const artists = play(60).map(({ artist }) => artist.replace(/ feat.*/, ""));
    artists.forEach((artist, n) => {
      expect(artists.slice(Math.max(0, n - 4), n)).not.toContain(artist);
    });
  });
});

describe("what the listener says", () => {
  it("pulls the station closer to what was liked", () => {
    const { radio, station, play } = make(row(400), { kind: "song", song: "s100" });
    radio.start(station);
    const before = mean(play(20));
    for (const id of ["s180", "s185", "s190"]) radio.record("up", song(id));
    radio.retune();
    play(1);
    expect(mean(play(20))).toBeGreaterThan(before + 15);
    expect(radio.queue.some(({ why }) => why.startsWith("Because you liked song s1"))).toBe(true);
  });
  it("pushes the station away from what was disliked, and never plays it again", () => {
    const { radio, station, play } = make(row(100), { kind: "song", song: "s50" });
    radio.start(station);
    for (const id of ["s60", "s62", "s64"]) radio.record("down", song(id));
    radio.retune();
    const songs = play(150);
    expect(songs.map(({ id }) => id)).not.toContain("s62");
    expect(mean(songs.slice(0, 15))).toBeLessThan(50);
  });
  it("changes what comes at once, except the next song and what the listener chose", () => {
    const { radio, station } = make(row(400), { kind: "song", song: "s100" });
    radio.start(station);
    const chosen = radio.queue[4];
    radio.playNext(chosen?.id ?? -1);
    const [first, second, ...others] = radio.queue;
    expect(first?.song).toBe(chosen?.song);
    radio.record("up", song("s300"));
    radio.retune();
    expect(radio.queue[0]).toBe(first);
    expect(radio.queue).not.toContain(second);
    expect(radio.queue).not.toContain(others[0]);
    expect(radio.queue).toHaveLength(AHEAD);
  });
  it("takes the next song away when it is the one that was disliked", () => {
    const { radio, station } = make(row(50), { kind: "song", song: "s0" });
    radio.start(station);
    const first = radio.queue[0]?.song as Song;
    radio.record("down", first);
    radio.retune();
    expect(queued(radio)).not.toContain(first);
  });
  it("knows the thumb of the song that plays, and takes it back", () => {
    const { radio, station } = make(row(50), { kind: "song", song: "s0" });
    radio.start(station);
    expect(radio.thumb).toBeUndefined();
    radio.record("up");
    expect(radio.thumb).toBe("up");
    radio.record("none");
    expect(radio.thumb).toBeUndefined();
  });
  it("fills the queue again when a song is removed", () => {
    const { radio, station } = make(row(50), { kind: "song", song: "s0" });
    radio.start(station);
    const gone = radio.queue[2];
    radio.remove(gone?.id ?? -1);
    expect(radio.queue).toHaveLength(AHEAD);
    expect(radio.queue).not.toContain(gone);
  });
});

describe("a station from words", () => {
  const genre = (n: number) => ({ genres: [n % 4 ? "Rock" : "Punk Rock"], year: 1970 + (n % 50) });
  it("prefers the genre and the years, next to the sound", () => {
    const words = { kind: "words", text: "90s punk", genres: ["punk"] } as const;
    const start = { ...words, years: { from: 1990, to: 1999 }, sound: between(0) };
    const { radio, station, play } = make(row(800, genre), start);
    radio.start(station);
    const songs = play(20);
    const good = songs.filter(
      ({ genres: [one], year = 0 }) => one === "Punk Rock" && year >= 1990 && year < 2000,
    );
    expect(good.length).toBeGreaterThan(14);
    const plain = make(row(800, genre), { ...start, soundOnly: true });
    plain.radio.start(plain.station);
    expect(mean(plain.play(20))).toBeLessThan(mean(songs));
  });
  it("plays from genres alone before any song was listened to", () => {
    const ears = { ...row(100, genre), sounds: new Sounds() };
    const { radio, station, play } = make(ears, { kind: "words", text: "punk", genres: ["punk"] });
    radio.start(station);
    expect(play(10).every(({ genres: [one] }) => one === "Punk Rock")).toBe(true);
  });
  it("prefers songs that were listened to over a guess", () => {
    const ears = row(100, () => ({ genres: ["Rock"] }));
    const sounds = new Sounds();
    for (let n = 0; n < 60; n++) sounds.add(`s${n}`, pack(between(n / 59)));
    const { radio, station } = make({ ...ears, sounds }, { kind: "song", song: "s0" });
    radio.start(station);
    expect(queued(radio).filter((one) => sounds.has(one.id)).length).toBeGreaterThanOrEqual(4);
  });
});

it("is fast enough for a phone with a large library", () => {
  const ears = row(30_000, (n) => ({ genres: [`Genre ${n % 40}`], artist: `artist ${n % 3000}` }));
  const { radio, station, events } = make(ears, { kind: "song", song: "s0" });
  for (let n = 0; n < 60; n++) {
    const what = (["up", "down", "skip", "end"] as const)[n % 4] as What;
    events.push({ id: `${n}`, at: 0, station: "a", song: `s${n * 300}`, what });
  }
  const begin = performance.now();
  radio.start(station);
  const first = performance.now() - begin;
  const again = performance.now();
  radio.retune();
  const second = performance.now() - again;
  console.log(`30,000 songs: first ${first.toFixed(0)} ms, then ${second.toFixed(0)} ms`);
  expect(second).toBeLessThan(1000);
});
