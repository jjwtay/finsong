import { describe, expect, it } from "vitest";

import { songOf } from "../src/jellyfin.ts";
import { choose, type IndexedSong, SIZE } from "../src/ranking.ts";
import {
  artistIn,
  countGenres,
  distance,
  genreFit,
  understand,
  wordsOf,
  yearFit,
  yearsIn,
} from "../src/understand.ts";

const song = (id: string, genres: readonly string[] = [], year?: number) =>
  songOf({
    Id: id,
    Name: `song ${id}`,
    Artists: [`artist ${id}`],
    Genres: genres,
    ...(year && { ProductionYear: year }),
  });
const ARTISTS = [
  "Silver Larkspur",
  "The Iron Wolves",
  "Björk Tidemand",
  "Rock",
  "Ash",
  "Ember & Oak",
].map((name, n) => ({ id: `${n}`, name }));
const GENRES = countGenres([
  ...Array.from({ length: 8 }, (_, n) => song(`r${n}`, ["Rock"])),
  song("p", ["Punk"]),
  song("h", ["Hip-Hop", "R&B"]),
  song("a", ["Hard Rock, Alternative Rock"]),
]);
const nameIn = (text: string) => artistIn(text, ARTISTS)?.name;

describe("names of artists", () => {
  it("finds them with small mistakes, other signs and without 'the'", () => {
    expect(nameIn("silver larkspur")).toBe("Silver Larkspur");
    expect(nameIn("sliver larkspr")).toBe("Silver Larkspur");
    expect(nameIn("iron wolves")).toBe("The Iron Wolves");
    expect(nameIn("bjork tidemand")).toBe("Björk Tidemand");
    expect(nameIn("ember and oak")).toBe("Ember & Oak");
    expect(nameIn("songs like Silver Larkspur")).toBe("Silver Larkspur");
    expect(nameIn("iron wolves radio")).toBe("The Iron Wolves");
  });
  it("does not guess for a short or another name", () => {
    expect(nameIn("ask")).toBeUndefined();
    expect(nameIn("calm piano")).toBeUndefined();
    expect(nameIn("")).toBeUndefined();
  });
  it("counts letters that changed places as one mistake", () => {
    expect(distance("wolves", "wovles")).toBe(1);
    expect(distance("abc", "")).toBe(3);
    expect(distance("zepplin", "zeppelin")).toBe(1);
  });
});

describe("years", () => {
  it("knows the ways to write a decade", () => {
    for (const text of ["90's music", "90s", "the nineties", "1990s rock", "90’s"]) {
      expect(yearsIn(text)).toEqual({ from: 1990, to: 1999 });
    }
    expect(yearsIn("2000s pop")).toEqual({ from: 2000, to: 2009 });
    expect(yearsIn("10s")).toEqual({ from: 2010, to: 2019 });
    expect(yearsIn("summer of 1969")).toEqual({ from: 1969, to: 1969 });
    expect(yearsIn("99 red balloons")).toBeUndefined();
  });
  it("prefers songs from the years, and then those close to them", () => {
    const nineties = { from: 1990, to: 1999 };
    const fits = [1995, 2001, 2010, undefined].map((year) =>
      yearFit(song("1", [], year), nineties),
    );
    expect(fits).toEqual([1, 0.4, 0, 0]);
  });
});

describe("genres", () => {
  it("reads the different ways to write them", () => {
    expect(wordsOf("R&B, Hip-Hop / Rock 'n' Roll")).toEqual(["rnb", "hiphop", "rock", "n", "roll"]);
    expect(wordsOf("r and b hip hop")).toEqual(["rnb", "hiphop"]);
  });
  it("lets the rare word decide", () => {
    const punk = genreFit(song("1", ["Punk"]), ["punk", "rock"], GENRES);
    const rock = genreFit(song("2", ["Rock"]), ["punk", "rock"], GENRES);
    expect(punk).toBeGreaterThan(2 * rock);
    expect(genreFit(song("3", ["Punk Rock"]), ["punk", "rock"], GENRES)).toBe(1);
    expect(genreFit(song("4"), ["punk"], GENRES)).toBe(0);
  });
  it("takes the genre before an artist of that name, and years with it", () => {
    expect(understand("rock", ARTISTS, GENRES)).toEqual({ genres: ["rock"] });
    expect(understand("90s punk rock music", ARTISTS, GENRES)).toEqual({
      genres: ["punk", "rock"],
      years: { from: 1990, to: 1999 },
    });
  });
  it("leaves a word such as hard alone without a genre beside it", () => {
    expect(understand("hard drums", ARTISTS, GENRES).genres).toEqual([]);
    expect(understand("hard rock", ARTISTS, GENRES).genres).toEqual(["hard", "rock"]);
  });
  it("understands an artist, or nothing in a theme about sound", () => {
    expect(understand("iron wolvse", ARTISTS, GENRES).artist?.name).toBe("The Iron Wolves");
    expect(understand("calm piano", ARTISTS, GENRES)).toEqual({ genres: [] });
  });
});

describe("choosing with more than the sound", () => {
  const at = (id: string, little: number): IndexedSong => {
    const vectors = new Float32Array(SIZE);
    vectors[0] = 1;
    vectors[1] = little;
    return { song: song(id), vectors };
  };
  const wanted = new Float32Array(SIZE);
  wanted[0] = 1;
  const songs = [at("a", 0.1), at("b", 0.5), at("c", 4)];
  const ids = (extra?: (id: string) => number) =>
    choose([wanted], songs, extra ? { extra: ({ id }) => extra(id) } : {}).map(
      (one) => one.song.id,
    );
  it("only looks at the sound without anything else", () => {
    expect(ids()).toEqual(["a", "b", "c"]);
  });
  it("lets something else weigh against the sound", () => {
    expect(ids((id) => (id === "c" ? 3 : 0))).toEqual(["c", "a", "b"]);
  });
  it("finds songs that are close to one of several", () => {
    const other = new Float32Array(SIZE);
    other[1] = 1;
    const found = choose([wanted, wanted, other, other], songs).map((one) => one.song.id);
    expect(found.at(-1)).toBe("b");
  });
});
