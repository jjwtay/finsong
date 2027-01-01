import { describe, expect, it, vi } from "vitest";

import { faster, index, type Measured, NOTHING, type Steps, TRIED } from "../src/indexer.ts";
import { authorization, cleanAddress, playAddress, readUpTo, songOf } from "../src/jellyfin.ts";
import { average, choose, type IndexedSong, SIZE } from "../src/ranking.ts";
import { type Judged, result } from "../src/score.ts";
import { mono, partStarts, RATE, sameSound } from "../src/sound.ts";

const song = (id: string, artist = `artist ${id}`, seconds = 200) => ({
  ...songOf({ Id: id, Name: `song ${id}`, Artists: [artist], RunTimeTicks: seconds * 1e7 }),
});
/** A direction that points at one of the numbers, and a bit at another. */
const towards = (at: number, other = 1, little = 0): Float32Array => {
  const vector = new Float32Array(SIZE);
  vector[at] = 1;
  vector[other] = (vector[other] ?? 0) + little;
  return vector;
};

describe("Jellyfin", () => {
  it("cleans the address that someone types", () => {
    expect(cleanAddress(" 192.168.1.50:8096 ")).toBe("http://192.168.1.50:8096");
    expect(cleanAddress("http://192.168.1.50:8096/web/#/home")).toBe("http://192.168.1.50:8096");
    expect(cleanAddress("https://example.org/jellyfin/")).toBe("https://example.org/jellyfin");
  });
  it("sends the login only when there is one", () => {
    expect(authorization("d")).not.toContain("Token");
    expect(authorization("d", "abc")).toContain('Token="abc"');
  });
  it("gives the player an address with the login", () => {
    const session = { address: "http://a", token: "t&1", userId: "u", deviceId: "d" };
    expect(new URL(playAddress(session, song("1"))).searchParams.get("ApiKey")).toBe("t&1");
  });
  it("stops reading when there is enough", async () => {
    const cancel = vi.fn();
    const pull = (to: ReadableStreamDefaultController<Uint8Array>) =>
      to.enqueue(new Uint8Array(100).fill(7));
    const bytes = await readUpTo(new ReadableStream({ pull, cancel }), 250);
    expect(new Uint8Array(bytes)).toEqual(new Uint8Array(250).fill(7));
    expect(cancel).toHaveBeenCalled();
  });
  it("keeps a file that ends sooner as short as it is", async () => {
    expect((await readUpTo(new Blob(["abc"]).stream(), 250)).byteLength).toBe(3);
  });
});

describe("the sound of a song", () => {
  it("takes three parts inside of it, or one from a short song", () => {
    expect(partStarts(210).map(Math.round)).toEqual([40, 100, 160]);
    expect(partStarts(20)).toEqual([5]);
    expect(partStarts(4)).toEqual([0]);
  });
  it("mixes the channels of one part", () => {
    const channels = [new Float32Array(RATE * 20).fill(1), new Float32Array(RATE * 20).fill(0)];
    const sound = {
      length: RATE * 20,
      numberOfChannels: 2,
      getChannelData: (at: number) => channels[at] ?? new Float32Array(),
    };
    const part = mono(sound, 15);
    expect(part).toHaveLength(RATE * 5);
    expect(part[0]).toBe(0.5);
  });
  it("sees when two parts are the same, but not when both are silent", () => {
    expect(sameSound(Float32Array.of(1, 2), Float32Array.of(1, 2))).toBe(true);
    expect(sameSound(Float32Array.of(1, 2), Float32Array.of(1, 3))).toBe(false);
    expect(sameSound(new Float32Array(2), new Float32Array(2))).toBe(false);
  });
});

describe("finding songs", () => {
  const indexed = (id: string, little: number, artist?: string): IndexedSong => ({
    song: song(id, artist),
    vectors: towards(0, 1, little),
  });
  it("puts the closest first", () => {
    const found = choose([towards(0)], [indexed("b", 0.9), indexed("a", 0.1), indexed("c", 2)]);
    expect(found.map((one) => one.song.id)).toEqual(["a", "b", "c"]);
  });
  it("has two of an artist at most, and leaves out where it started", () => {
    const songs = [0, 1, 2, 3].map((n) => indexed(`${n}`, n / 10, "same"));
    const found = choose([towards(0)], songs, { without: song("0", "same") });
    expect(found.map((one) => one.song.id)).toEqual(["1", "2"]);
  });
  it("knows an artist with a band or a guest as the same artist", () => {
    const names = [
      "Ada Moss",
      "Ada Moss & The Ferns",
      "Ada Moss And The Ferns",
      "ada moss feat. Bo",
    ];
    const songs = names.map((name, n) => indexed(`${n}`, n / 10, name));
    const found = choose([towards(0)], [...songs, indexed("other", 3, "Adam Moss")]);
    expect(found.map((one) => one.song.id)).toEqual(["0", "1", "other"]);
  });
  it("gives every part of a song the same weight", () => {
    const parts = new Float32Array([...towards(0).map((n) => n * 9), ...towards(1)]);
    const mean = average(parts);
    expect(mean[0]).toBeCloseTo(Math.SQRT1_2);
    expect(mean[1]).toBeCloseTo(Math.SQRT1_2);
  });
});

describe("the score", () => {
  const judged = (id: string, kind: Judged["kind"], answers: readonly (boolean | null)[]) => ({
    id,
    kind,
    label: id,
    round: 2,
    matches: answers.map((_, n) => ({ song: song(`${n}`), closeness: 0 })),
    fits: Object.fromEntries(answers.flatMap((fits, n) => (fits === null ? [] : [[n, fits]]))),
  });
  it("only counts searches where every song was judged", () => {
    const all = [
      judged("a", "theme", [true, true, true, false]),
      judged("b", "song", [false, true]),
      judged("c", "theme", [true, null]),
    ];
    expect(result(all, "theme")).toEqual({ done: 1, average: 7.5 });
    expect(result(all)).toEqual({ done: 2, average: 6.25 });
    expect(result([])).toEqual({ done: 0, average: undefined });
  });
  it("counts each round by itself, and not what was only done to compare", () => {
    const { round: _, ...first } = judged("a", "theme", [false, false]);
    const all = [
      first,
      judged("b", "theme", [true]),
      { ...judged("c", "theme", [false]), plain: true },
    ];
    expect(result(all)).toEqual({ done: 1, average: 10 });
    expect(result(all, undefined, 1)).toEqual({ done: 1, average: 0 });
  });
});

describe("going through the songs", () => {
  /** Steps with a clock that only moves when a song is fetched. */
  const fake = (cost: Readonly<Record<string, number>>, broken: readonly string[] = []) => {
    let time = 0;
    let measured: Measured = NOTHING;
    const ways: string[] = [];
    const saved: string[] = [];
    const failures: string[] = [];
    const steps: Steps = {
      get: async ({ id }, way) => {
        time += (cost[way] ?? 0) * 1000;
        ways.push(way);
        if (broken.includes(way) || broken.includes(id)) throw new Error("broken");
        return [];
      },
      listen: async () => new Float32Array(SIZE),
      save: async ({ id }) => void saved.push(id),
      failed: async ({ id }) => void failures.push(id),
      measured: (now) => (measured = now),
      now: () => time,
    };
    return { steps, ways, saved, failures, measured: () => measured };
  };
  const songs = (count: number) => Array.from({ length: count }, (_, n) => song(`${n}`));
  const go = new AbortController().signal;

  it("tries both ways, and goes on with the faster one", async () => {
    const { steps, ways, saved, measured } = fake({ whole: 3, parts: 1 });
    await index(songs(40), steps, go);
    expect(saved).toHaveLength(40);
    expect(ways.filter((way) => way === "whole")).toHaveLength(TRIED);
    expect(faster(measured())).toBe("parts");
    expect(measured().parts).toEqual({ songs: 28, seconds: 28 });
  });
  it("uses the other way for a song that fails, and goes on after one that never works", async () => {
    const { steps, saved, failures } = fake({ whole: 1, parts: 1 }, ["parts", "5"]);
    await index(songs(30), steps, go);
    expect(saved).toHaveLength(29);
    expect(failures).toEqual(["5"]);
  });
  it("never decodes a very long song as a whole", async () => {
    const { steps, ways } = fake({});
    await index([song("long", "a", 3600)], steps, go);
    expect(ways).toEqual(["parts"]);
  });
  it("stops when it is asked to", async () => {
    const stop = new AbortController();
    const { steps, saved } = fake({});
    const save = async (one: Parameters<Steps["save"]>[0], numbers: Float32Array) => {
      await steps.save(one, numbers);
      if (saved.length >= 5) stop.abort();
    };
    await index(songs(40), { ...steps, save }, stop.signal);
    expect(saved.length).toBeLessThan(10);
  });
});
