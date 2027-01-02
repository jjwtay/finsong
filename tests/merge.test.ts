import { describe, expect, it } from "vitest";

import { type Kept, merge } from "../src/stations/merge.ts";
import type { Happened, Start, Station, What } from "../src/stations/station.ts";

const artist = (name: string): Start => ({ kind: "artist", artist: name, songs: ["s1"] });
const station = (id: string, name: string, more: Partial<Station> = {}): Station => ({
  id,
  name,
  start: artist(name),
  playedAt: 10,
  ...more,
});
const event = (id: string, at: number, of: string, what: What = "up"): Happened => ({
  id,
  at,
  station: of,
  song: `song of ${id}`,
  what,
});
const kept = (
  stations: readonly Station[],
  events: readonly Happened[] = [],
  removed: readonly (readonly [string, number])[] = [],
): Kept => ({ stations, events, removed: new Map(removed) });
const plain = ({ stations, removed, events }: Kept) => ({
  stations,
  events,
  removed: [...removed].toSorted(),
});

describe("bringing two devices together", () => {
  const phone = kept(
    [station("b", "Ada", { playedAt: 30 }), station("p", "Only here")],
    [event("1", 5, "b"), event("3", 20, "b", "down")],
  );
  const desktop = kept(
    [station("a", "Ada", { playedAt: 20, face: "s7" }), station("d", "Cleo", { playedAt: 15 })],
    [event("2", 10, "a")],
  );

  it("keeps everything, in the order in which it happened", () => {
    const { stations, events } = merge(phone, desktop);
    expect(stations.map(({ name }) => name)).toEqual(["Ada", "Cleo", "Only here"]);
    expect(events.map(({ id }) => id)).toEqual(["1", "2", "3"]);
  });
  it("makes one station out of two that start the same, with the thumbs of both", () => {
    const { stations, events } = merge(phone, desktop);
    expect(stations[0]).toMatchObject({ id: "a", also: ["b"], playedAt: 30, face: "s7" });
    expect(events.map((one) => one.station)).toEqual(["a", "a", "a"]);
  });
  it("is the same in both directions, and when it is done again", () => {
    const one = merge(phone, desktop);
    expect(plain(merge(desktop, phone))).toEqual(plain(one));
    expect(plain(merge(one, desktop))).toEqual(plain(one));
    expect(plain(merge(phone, one))).toEqual(plain(one));
  });
  it("is the same for three devices in any order", () => {
    const third = kept([station("0", "Ada", { playedAt: 5 })], [event("4", 7, "0")], [["d", 99]]);
    const all = merge(merge(phone, desktop), third);
    expect(all.stations[0]).toMatchObject({ id: "0", also: ["a", "b"] });
    expect(plain(merge(phone, merge(third, desktop)))).toEqual(plain(all));
    expect(plain(merge(merge(third, phone), desktop))).toEqual(plain(all));
  });
  it("does not change what it was given, and keeps events that did not change", () => {
    const before = structuredClone(desktop);
    const { events } = merge(desktop, phone);
    expect(desktop).toEqual(before);
    expect(events[1]).toBe(desktop.events[0]);
  });
  it("does not bring a deleted station back", () => {
    const deleted = kept([], [], [["a", 25]]);
    expect(merge(deleted, desktop).stations.map(({ name }) => name)).toEqual(["Cleo"]);
    expect(merge(desktop, deleted).stations.map(({ name }) => name)).toEqual(["Cleo"]);
  });
  it("keeps a station that was used after it was deleted elsewhere", () => {
    const deleted = kept([], [], [["a", 25]]);
    const played = kept([station("a", "Ada", { playedAt: 26 })]);
    expect(merge(deleted, played).stations).toHaveLength(1);
    const restored = kept([station("a", "Ada", { playedAt: 20, changedAt: 26 })]);
    expect(merge(deleted, restored).stations).toHaveLength(1);
  });
  it("takes the last name, also when the other device played it later", () => {
    const named = kept([station("a", "Ada", { name: "Sunday", changedAt: 12, playedAt: 11 })]);
    const played = kept([station("a", "Ada", { playedAt: 50 })]);
    for (const { stations } of [merge(named, played), merge(played, named)]) {
      expect(stations).toMatchObject([{ name: "Sunday", playedAt: 50 }]);
    }
  });
  it("knows a mood in any spelling, and keeps how it sounds", () => {
    const words = (text: string, more = {}): Start => ({
      kind: "words",
      text,
      genres: [],
      ...more,
    });
    const sound = Float32Array.of(1, 2);
    const { stations } = merge(
      kept([station("a", "Calm piano", { start: words("Calm piano"), playedAt: 99 })]),
      kept([station("b", "calm piano", { start: words("calm piano", { sound }) })]),
    );
    expect(stations).toMatchObject([{ name: "Calm piano", start: { text: "Calm piano", sound } }]);
  });
});
