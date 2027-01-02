import { describe, expect, it } from "vitest";

import { songOf } from "../src/core/jellyfin.ts";
import { wordsOf } from "../src/core/words.ts";
import {
  artistIn,
  countGenres,
  distance,
  genreFit,
  understand,
  yearFit,
  yearsIn,
} from "../src/stations/understand.ts";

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
