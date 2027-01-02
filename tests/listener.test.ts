import { describe, expect, it, vi } from "vitest";

import { NotNow } from "../src/core/offline.ts";
import type { Song } from "../src/core/song.ts";
import { Listener, type Steps } from "../src/stations/listener.ts";
import { song } from "./helpers.ts";

const settle = async (): Promise<void> => {
  for (let n = 0; n < 200; n++) await Promise.resolve();
};
const make = (listen: Steps["listen"] = async () => {}) => {
  const done: string[] = [];
  let clock = 0;
  const failed = vi.fn();
  const wait = Promise.withResolvers<void>();
  const listener = new Listener({
    listen: async (one, signal) => {
      await listen(one, signal);
      done.push(one.id);
    },
    changed: () => {},
    failed,
    now: () => (clock += 2000),
    wait: () => wait.promise,
  });
  return { listener, done, failed, wait };
};
const songs = (count: number): readonly Song[] =>
  Array.from({ length: count }, (_, n) => song(String(n)));

describe("listening to the library", () => {
  it("does all songs once, and knows how fast it is", async () => {
    const { listener, done } = make();
    listener.setWork(songs(40));
    expect(done).toEqual([]);
    listener.start();
    await settle();
    expect(new Set(done).size).toBe(40);
    expect(done).toHaveLength(40);
    expect(listener.left).toBe(0);
    expect(listener.pace).toBeCloseTo(2);
  });
  it("does a song that is wanted now, also while it is paused", async () => {
    const { listener, done } = make();
    listener.setWork(songs(9));
    await Promise.all([listener.hear(song("7")), listener.hear(song("7"))]);
    expect(done).toEqual(["7"]);
    expect(listener.left).toBe(8);
  });
  it("prefers what the station could use, and still does others", async () => {
    const { listener, done } = make();
    listener.setWork(songs(100));
    listener.prefer(songs(100).slice(80));
    listener.start();
    await settle();
    expect(done.slice(0, 21).filter((id) => Number(id) >= 80).length).toBe(14);
  });
  it("stops when it is paused, and goes on", async () => {
    const gate = Promise.withResolvers<void>();
    const { listener, done } = make(() => gate.promise);
    listener.setWork(songs(20));
    listener.start();
    listener.pause();
    gate.resolve();
    await settle();
    expect(done).toHaveLength(3);
    listener.start();
    await settle();
    expect(done).toHaveLength(20);
  });
  it("goes on after a song that cannot be read", async () => {
    const { listener, done, failed } = make(async ({ id }) => {
      if (id === "2") throw new Error("broken");
    });
    listener.setWork(songs(6));
    listener.start();
    await settle();
    expect(failed).toHaveBeenCalledExactlyOnceWith(song("2"), "broken");
    expect(done).toHaveLength(5);
    await expect(listener.hear(song("2"))).rejects.toThrow("broken");
  });
  it("does not blame the songs when the model or the login is missing", async () => {
    const { listener, failed } = make(async () => {
      throw new NotNow("The model is missing.");
    });
    listener.setWork(songs(10));
    listener.start();
    await settle();
    expect(listener.problem).toBe("The model is missing.");
    expect(listener.left).toBe(10);
    expect(failed).not.toHaveBeenCalled();
  });
  it("waits while Jellyfin cannot be reached, and loses no song", async () => {
    let online = false;
    const { listener, done, failed, wait } = make(async () => {
      if (!online) throw new TypeError("Failed to fetch");
    });
    listener.setWork(songs(10));
    listener.start();
    await settle();
    expect(listener.problem).toBe("Jellyfin does not answer.");
    expect(listener.left).toBe(10);
    online = true;
    wait.resolve();
    await settle();
    expect(new Set(done).size).toBe(10);
    expect(failed).not.toHaveBeenCalled();
  });
});
