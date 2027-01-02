import { describe, expect, it } from "vitest";

import { accentOf, drawnCover } from "../src/app/covers.ts";
import { fromFile, toFile } from "../src/stations/file.ts";
import { row, song } from "./helpers.ts";

describe("the index as a file", () => {
  it("is the same after saving and opening it", async () => {
    const { sounds } = row(50);
    const opened = await fromFile(toFile(sounds, "home"), "home");
    expect([...opened.keys()]).toEqual([...sounds.ids]);
    expect(opened.get("s33")).toEqual(sounds.packed("s33"));
  });
  it("says what is wrong with a file", async () => {
    const file = toFile(row(5).sounds, "home");
    await expect(fromFile(file, "other")).rejects.toThrow("another Jellyfin");
    await expect(fromFile(file.slice(0, file.size - 9), "home")).rejects.toThrow("not complete");
    await expect(fromFile(new Blob(["hello"]), "home")).rejects.toThrow("not an index file");
    await expect(fromFile(new Blob(['{"a":1}\n']), "home")).rejects.toThrow("not an index file");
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
