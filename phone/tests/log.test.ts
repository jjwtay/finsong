import { describe, expect, it } from "vitest";

import { type Entry, runsIn, SONGS, summary, type What } from "../src/log.ts";
import { startOf } from "../src/player.ts";

/** A test run of songs that take 40 seconds, with a silence before each. */
const run = (songs: number, { hiddenFrom = 1, gap = 300, done = true } = {}): readonly Entry[] => {
  const entries: Entry[] = [];
  let at = 0;
  const add = (what: What, hidden: boolean, song?: number): void =>
    void entries.push({ at, what, hidden, ...(song !== undefined && { song }) });
  add("begin", false);
  for (let song = 0; song < songs; song++) {
    const hidden = song >= hiddenFrom;
    add("playing", hidden, song);
    at += 20_000;
    if (song === hiddenFrom - 1) add("hidden", true);
    at += 20_000;
    add("ended", hidden, song);
    at += gap;
  }
  if (done) add("done", true);
  return entries;
};

describe("the result of the test", () => {
  it("is good when all songs played, and all but the first began while locked", () => {
    const result = summary(run(SONGS));
    expect(result).toMatchObject({ good: true, finished: true, played: 10, lockedStarts: 9 });
    expect(result.longestGap).toBeCloseTo(0.3);
    expect(result.lockedMinutes).toBeCloseTo((9 * 40.3 + 20.3) / 60, 1);
  });
  it("is not good when it stopped, or when the phone was not locked", () => {
    expect(summary(run(4, { done: false }))).toMatchObject({ good: false, played: 4 });
    expect(summary(run(SONGS, { hiddenFrom: 99 }))).toMatchObject({ good: false, lockedStarts: 0 });
  });
  it("counts a song once when it was paused, and not the pause as a silence between songs", () => {
    const entries: readonly Entry[] = [
      { at: 0, what: "playing", hidden: false, song: 0 },
      { at: 1000, what: "pause", hidden: false, song: 0 },
      { at: 60_000, what: "playing", hidden: false, song: 0 },
    ];
    expect(summary(entries)).toMatchObject({ played: 1, longestGap: 0 });
  });
  it("measures a silence until the sound goes on, also within a song", () => {
    const entries: readonly Entry[] = [
      { at: 0, what: "playing", hidden: false, song: 0 },
      { at: 5000, what: "ended", hidden: true, song: 0 },
      { at: 5200, what: "resumed", hidden: true, song: 0 },
      { at: 40_000, what: "playing", hidden: true, song: 1 },
    ];
    expect(summary(entries).longestGap).toBeCloseTo(0.2);
  });
  it("has nothing to say about an empty test", () => {
    expect(summary([])).toMatchObject({ good: false, played: 0, lockedMinutes: 0, errors: [] });
  });
});

describe("the saved tests", () => {
  const one = { kind: "quick", way: "direct", installed: true, entries: run(1) } as const;
  it("keeps the one test that the first version of the page saved", () => {
    expect(runsIn(one)).toEqual([one]);
    expect(runsIn([one, one])).toHaveLength(2);
  });
  it("is empty when nothing was saved, or nothing was played", () => {
    expect(runsIn(null)).toEqual([]);
    expect(runsIn([])).toEqual([]);
    expect(runsIn({ ...one, entries: [] })).toEqual([]);
  });
});

describe("the start of a song", () => {
  it("is near the end in the quick test, and never before the song", () => {
    expect(startOf(240, 40)).toBe(200);
    expect(startOf(30, 40)).toBe(0);
    expect(startOf(240)).toBe(0);
    expect(startOf(Infinity, 40)).toBe(0);
  });
});
