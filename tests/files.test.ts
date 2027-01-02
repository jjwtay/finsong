import { describe, expect, it } from "vitest";

import { accentOf, drawnCover } from "../src/app/covers.ts";
import { fromFile, toFile } from "../src/stations/backup.ts";
import type { Kept } from "../src/stations/merge.ts";
import type { Station } from "../src/stations/station.ts";
import { closeness, SIZE, unit } from "../src/stations/vectors.ts";
import { row, song } from "./helpers.ts";

const sound = Float32Array.from({ length: SIZE }, (_, n) => Math.sin(n) / 20);
const kept: Kept = {
  stations: [
    { id: "a", also: ["b"], name: "Ada", start: { kind: "song", song: "s1" }, playedAt: 5 },
    {
      id: "c",
      name: "Calm",
      start: {
        kind: "words",
        text: "calm",
        genres: ["Jazz"],
        years: { from: 1990, to: 1999 },
        sound,
      },
      face: "s2",
      playedAt: 4,
      changedAt: 3,
    },
  ],
  removed: new Map([["z", 9]]),
  events: [
    { id: "1", at: 1, station: "a", song: "s1", what: "up" },
    { id: "2", at: 2, station: "a", song: "s2", what: "skip", part: 0.25 },
  ],
};
/** A file with another first line, and the same numbers. */
const withHead = async (file: Blob, change: (head: Record<string, unknown>) => void) => {
  const [line = ""] = (await file.text()).split("\n", 1);
  const head = JSON.parse(line) as Record<string, unknown>;
  change(head);
  const numbers = file.slice(new TextEncoder().encode(line).length + 1);
  return new Blob([`${JSON.stringify(head)}\n`, numbers]);
};

describe("a backup in a file", () => {
  const { sounds } = row(50);
  it("is the same after saving and opening it", async () => {
    const opened = await fromFile(toFile(kept, sounds, "home"), "home");
    expect([...opened.sounds.keys()]).toEqual([...sounds.ids]);
    expect(opened.sounds.get("s33")).toEqual(sounds.packed("s33"));
    expect(opened.removed).toEqual(kept.removed);
    expect(opened.events).toEqual(kept.events);
    expect(opened.stations[0]).toEqual(kept.stations[0]);
    const { start, ...calm } = opened.stations[1] as Station;
    expect({ ...calm, start: {} }).toEqual({ ...kept.stations[1], start: {} });
    if (start.kind !== "words" || !start.sound) throw new Error("The sound is missing.");
    expect(closeness(unit(start.sound), unit(sound))).toBeCloseTo(1, 5);
  });
  it("opens the older files, which only have the index", async () => {
    const old = await withHead(toFile(kept, sounds, "home"), (head) => {
      head.finsong = "index";
      for (const name of ["stations", "removed", "events"]) delete head[name];
    });
    const opened = await fromFile(old, "home");
    expect(opened.sounds.size).toBe(50);
    expect(opened).toMatchObject({ stations: [], events: [] });
  });
  it("keeps stations and thumbs when the numbers are from another model", async () => {
    const other = await withHead(toFile(kept, sounds, "home"), (head) => (head.model = "new"));
    const opened = await fromFile(other, "home");
    expect(opened.sounds.size).toBe(0);
    expect(opened.events).toHaveLength(2);
    expect(opened.stations[1]?.start).not.toHaveProperty("sound");
  });
  it("leaves out what is damaged", async () => {
    const bad = await withHead(toFile(kept, sounds, "home"), (head) => {
      head.stations = [null, 3, { id: "x" }, { id: 1, name: "n", playedAt: 1, start: {} }];
      head.events = [null, { id: "1" }, { ...kept.events[0], what: "other" }, kept.events[1]];
      head.removed = [null, ["a"], ["a", "b"], ["a", 1]];
    });
    const opened = await fromFile(bad, "home");
    expect(opened.stations).toEqual([]);
    expect(opened.events).toEqual([kept.events[1]]);
    expect([...opened.removed]).toEqual([["a", 1]]);
  });
  it("says what is wrong with a file", async () => {
    const file = toFile(kept, sounds, "home");
    await expect(fromFile(file, "other")).rejects.toThrow("another Jellyfin");
    await expect(fromFile(file.slice(0, file.size - 9), "home")).rejects.toThrow("not complete");
    await expect(fromFile(new Blob(["hello"]), "home")).rejects.toThrow("not a backup");
    await expect(fromFile(new Blob(['{"a":1}\n']), "home")).rejects.toThrow("not a backup");
    const newer = await withHead(file, (head) => (head.version = 2));
    await expect(fromFile(newer, "home")).rejects.toThrow("newer Finsong");
  });
});

describe("the color of a cover", () => {
  const picture = (...colors: readonly (readonly [number, number, number])[]) =>
    Uint8ClampedArray.from(
      Array.from({ length: 1000 }, (_, n) => [
        ...(colors[n % colors.length] ?? [0, 0, 0]),
        255,
      ]).flat(),
    );
  const hueOf = (accent: string): number => Number(/ (\d+)\)$/.exec(accent)?.[1]);
  it("is the strongest one, and always light", () => {
    const blue = accentOf(picture([10, 10, 12], [20, 60, 200], [20, 60, 200], [240, 240, 240]));
    expect(hueOf(blue)).toBeGreaterThan(240);
    expect(hueOf(blue)).toBeLessThan(285);
    expect(blue).toMatch(/^oklch\(0\.83 /);
    expect(hueOf(accentOf(picture([200, 30, 30])))).toBeLessThan(45);
  });
  it("is calm for black and white", () => {
    expect(accentOf(picture([0, 0, 0], [255, 255, 255], [128, 128, 128]))).toBe(
      "oklch(0.85 0.03 240)",
    );
  });
  it("is drawn for a song without a cover, the same for each song of an artist", () => {
    const [one, other] = ["1", "2"].map((id) => drawnCover(song(id, { artist: "Ada" })));
    expect(one).toBe(other);
    expect(one).not.toBe(drawnCover(song("3", { artist: "Cleo" })));
  });
});
