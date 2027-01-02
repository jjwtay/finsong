import { describe, expect, it, vi } from "vitest";

import {
  allSongs,
  authorization,
  cleanAddress,
  coverAddress,
  libraryMark,
  playAddress,
  readUpTo,
  type Session,
  SignedOut,
  songOf,
} from "../src/core/jellyfin.ts";
import { Library } from "../src/core/library.ts";
import { average, closeness, pack, SIZE, Sounds, unit } from "../src/stations/vectors.ts";
import { between, row, song } from "./helpers.ts";

const session: Session = {
  address: "http://a",
  token: "t&1",
  userId: "u",
  userName: "Me",
  deviceId: "d",
  serverId: "s",
};
const answers = (answer: (url: URL) => unknown) =>
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const given = answer(new URL(String(input)));
    return given instanceof Response ? given : Response.json(given);
  });

describe("Jellyfin", () => {
  it("cleans the address that someone types", () => {
    expect(cleanAddress(" 192.168.1.50:8096 ")).toBe("http://192.168.1.50:8096");
    expect(cleanAddress("http://192.168.1.50:8096/web/#/home")).toBe("http://192.168.1.50:8096");
    expect(cleanAddress("https://example.org/jellyfin/")).toBe("https://example.org/jellyfin");
    expect(() => cleanAddress("my server")).toThrow("not an address");
  });
  it("sends the login only when there is one", () => {
    expect(authorization("d")).not.toContain("Token");
    expect(authorization("d", "abc")).toContain('Token="abc"');
    expect(new URL(playAddress(session, song("1"))).searchParams.get("ApiKey")).toBe("t&1");
  });
  it("takes the picture of the album, or else of the song", () => {
    const album = { Id: "1", AlbumId: "al", AlbumPrimaryImageTag: "x" };
    expect(songOf({ ...album, ImageTags: { Primary: "y" } }).cover).toEqual({
      item: "al",
      tag: "x",
    });
    expect(songOf({ Id: "1", ImageTags: { Primary: "y" } }).cover).toEqual({ item: "1", tag: "y" });
    expect(songOf({ Id: "1" }).cover).toBeUndefined();
    expect(coverAddress(session, songOf(album), 300)).toContain("/Items/al/Images/Primary?");
    expect(coverAddress(session, songOf(album), 300)).not.toContain("t%261");
  });
  it("gets all pages of the library", async () => {
    const fetched = answers(({ searchParams }) => {
      const start = Number(searchParams.get("startIndex"));
      const length = Math.min(Number(searchParams.get("limit")), 4500 - start);
      const Items = Array.from({ length }, (_, n) => ({ Id: String(start + n) }));
      return { Items, TotalRecordCount: 4500 };
    });
    const tell = vi.fn();
    expect(await allSongs(session, tell)).toHaveLength(4500);
    expect(fetched).toHaveBeenCalledTimes(3);
    expect(tell).toHaveBeenLastCalledWith(4500, 4500);
    fetched.mockRestore();
  });
  it("says when the login is not valid any more", async () => {
    const fetched = answers(() => new Response("", { status: 401 }));
    await expect(libraryMark(session)).rejects.toBeInstanceOf(SignedOut);
    fetched.mockRestore();
  });
  it("stops reading when there is enough", async () => {
    const cancel = vi.fn();
    const pull = (to: ReadableStreamDefaultController<Uint8Array>) =>
      to.enqueue(new Uint8Array(100).fill(7));
    const bytes = await readUpTo(new ReadableStream({ pull, cancel }), 250);
    expect(new Uint8Array(bytes)).toEqual(new Uint8Array(250).fill(7));
    expect(cancel).toHaveBeenCalled();
  });
});

describe("the library", () => {
  const library = new Library([
    song("1", { name: "Blue Lantern", artist: "Ada Moss" }),
    song("2", { name: "Blue Lantern (Remastered)", artist: "Ada Moss & The Ferns" }),
    song("3", { name: "Under a Blue Lantern", artist: "Cleo" }),
    song("4", { name: "Café del Río", artist: "Dan" }),
  ]);
  it("finds songs from unfinished words, and each only once", () => {
    expect(library.find("blue lan", 5).map(({ id }) => id)).toEqual(["1", "3"]);
    expect(library.find("lantern ada", 5).map(({ id }) => id)).toEqual(["1"]);
    expect(library.find("cafe rio", 5).map(({ id }) => id)).toEqual(["4"]);
    expect(library.find("  ", 5)).toEqual([]);
  });
  it("knows a band and its guests as one artist", () => {
    expect(library.artists.map(({ name }) => name)).toEqual(["Ada Moss", "Cleo", "Dan"]);
    expect(library.songsOf("ada moss")).toHaveLength(2);
  });
});

describe("the index", () => {
  it("keeps the direction in one byte for each number", () => {
    const vector = unit(Float32Array.from({ length: SIZE }, (_, n) => Math.sin(n * 1.7)));
    const sounds = new Sounds();
    sounds.add("a", pack(vector));
    expect(closeness(sounds.vector("a") as Float32Array, vector)).toBeGreaterThan(0.9999);
  });
  it("gives the parts of a song the same weight", () => {
    const loud = between(0).map((value) => value * 9);
    const both = new Float32Array(SIZE * 2);
    both.set(loud);
    both.set(between(1), SIZE);
    expect(closeness(average(both), between(0.5))).toBeCloseTo(1);
  });
  it("compares with the other songs, and includes songs that are added later", () => {
    const { sounds } = row(100);
    const close = sounds.closeToSong("s0");
    expect(close?.("s1")).toBeGreaterThan(0.9);
    expect(close?.("s99")).toBeLessThan(-1);
    expect(close?.("new")).toBeUndefined();
    sounds.add("new", pack(between(0)));
    expect(sounds.closeToSong("s0")?.("new")).toBeGreaterThan(0.9);
    expect(sounds.closeToSong("missing")).toBeUndefined();
  });
});
