import { describe, expect, it, vi } from "vitest";

import { Player } from "../src/core/player.ts";
import type { Song } from "../src/core/song.ts";
import { song } from "./helpers.ts";

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 2));
/** Behaves like an audio element, where `broken` addresses do not open. */
class Sound extends EventTarget {
  #src = "";
  currentTime = 0;
  duration = Number.NaN;
  paused = true;
  ended = false;
  error: { message: string } | null = null;
  static broken: (address: string) => boolean = () => false;
  get src(): string {
    return this.#src;
  }
  set src(address: string) {
    this.#src = address;
    Object.assign(this, { currentTime: 0, duration: Number.NaN, ended: false, paused: true });
    setTimeout(() => {
      if (this.#src !== address) return;
      if (Sound.broken(address)) {
        this.error = { message: "broken" };
        this.dispatchEvent(new Event("error"));
      } else {
        this.duration = 200;
        this.dispatchEvent(new Event("loadedmetadata"));
      }
    }, 0);
  }
  async play(): Promise<void> {
    this.paused = false;
    this.dispatchEvent(new Event("play"));
  }
  pause(): void {
    if (this.paused) return;
    this.paused = true;
    this.dispatchEvent(new Event("pause"));
  }
  at(seconds: number): void {
    this.currentTime = seconds;
    this.dispatchEvent(new Event("timeupdate"));
  }
  end(): void {
    Object.assign(this, { currentTime: 200, ended: true, paused: true });
    this.dispatchEvent(new Event("pause"));
    this.dispatchEvent(new Event("ended"));
  }
}
const make = (broken: (address: string) => boolean = () => false) => {
  Sound.broken = broken;
  const elements: Sound[] = [];
  const files = vi.fn(async (_: Song, signal: AbortSignal) => {
    signal.throwIfAborted();
    return new ArrayBuffer(8);
  });
  const converted = vi.fn(async () => new ArrayBuffer(8));
  const onEnd = vi.fn();
  const onFail = vi.fn();
  const player = new Player(
    { address: ({ id }) => `http://a/${id}`, file: files, converted },
    { onEnd, onFail, onChange: () => {} },
    () => {
      const element = new Sound();
      elements.push(element);
      return element as unknown as HTMLAudioElement;
    },
  );
  const sounding = (): Sound => elements.find(({ paused }) => !paused) as Sound;
  const count = (): number => elements.filter(({ paused }) => !paused).length;
  return { player, files, converted, onEnd, onFail, sounding, count };
};

describe("the player", () => {
  it("starts the first song from its address, without waiting for the whole file", async () => {
    const { player, files, sounding } = make();
    await player.play(song("1"));
    expect(sounding().src).toBe("http://a/1");
    expect(files).not.toHaveBeenCalled();
    expect(player).toMatchObject({ playing: true, loading: false, duration: 200 });
  });
  it("starts the next song just before the end, from memory", async () => {
    const { player, files, onEnd, sounding, count } = make();
    await player.play(song("1"));
    player.prepare([song("2"), song("3")]);
    await tick();
    await tick();
    expect(files).toHaveBeenCalledTimes(2);
    const first = sounding();
    first.at(198);
    expect(onEnd).not.toHaveBeenCalled();
    first.at(199.5);
    first.at(199.8);
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(first.paused).toBe(false);
    await player.play(song("2"));
    expect(sounding().src).toMatch(/^blob:/);
    expect(count()).toBe(1);
    expect(first.paused).toBe(true);
  });
  it("waits for the real end when the next song is not there yet", async () => {
    const { player, onEnd, sounding } = make();
    await player.play(song("1"));
    sounding().at(199.9);
    expect(onEnd).not.toHaveBeenCalled();
    sounding().end();
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(player.playing).toBe(true);
    await player.play(song("2"));
    expect(sounding().src).toBe("http://a/2");
  });
  it("plays the last one when several songs are started quickly", async () => {
    const { player, sounding, count, onFail } = make();
    await Promise.all([player.play(song("1")), player.play(song("2")), player.play(song("3"))]);
    await tick();
    expect(sounding().src).toBe("http://a/3");
    expect(count()).toBe(1);
    expect(onFail).not.toHaveBeenCalled();
  });
  it("uses another next song when the queue changes", async () => {
    const { player, sounding, files } = make();
    await player.play(song("1"));
    player.prepare([song("2"), song("3")]);
    player.prepare([song("4"), song("3")]);
    await tick();
    await tick();
    expect(files.mock.calls.find(([one]) => one.id === "2")?.[1].aborted).toBe(true);
    await player.play(song("4"));
    expect(sounding().src).toMatch(/^blob:/);
  });
  it("has Jellyfin convert what the browser cannot play", async () => {
    let opened = 0;
    const { player, converted, sounding, onFail } = make(
      (address) => address.startsWith("http") || opened++ === 0,
    );
    await player.play(song("1"));
    expect(converted).toHaveBeenCalledTimes(1);
    expect(sounding().src).toMatch(/^blob:/);
    expect(onFail).not.toHaveBeenCalled();
  });
  it("has Jellyfin convert a file that it cannot send as it is", async () => {
    const { player, converted, files } = make();
    files.mockRejectedValueOnce(new Error("Jellyfin answered with an error (500)."));
    await player.play(song("1"));
    player.prepare([song("2")]);
    await tick();
    await tick();
    expect(converted).toHaveBeenCalledTimes(1);
  });
  it("says when a song cannot be played at all", async () => {
    const { player, onFail } = make(() => true);
    await player.play(song("1"));
    expect(onFail).toHaveBeenCalledTimes(1);
  });
  it("tries the song again after a problem, and not the one before it", async () => {
    let online = true;
    const { player, sounding, count, onFail } = make(() => !online);
    await player.play(song("1"));
    online = false;
    await player.play(song("2"));
    expect(onFail).toHaveBeenCalledTimes(1);
    expect(count()).toBe(0);
    expect(player.seconds).toBe(0);
    online = true;
    await player.resume();
    expect(sounding().src).toBe("http://a/2");
  });
  it("loads the next song again when the network was away for a moment", async () => {
    vi.useFakeTimers();
    const { player, files, onEnd, sounding } = make();
    files.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const ready = player.play(song("1"));
    await vi.advanceTimersByTimeAsync(5);
    await ready;
    player.prepare([song("2")]);
    await vi.advanceTimersByTimeAsync(100);
    sounding().at(199.8);
    expect(onEnd).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(6000);
    sounding().at(199.9);
    expect(onEnd).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
  it("stays silent when somebody pressed pause while it was loading, until play", async () => {
    const { player, count } = make();
    const ready = player.play(song("1"));
    player.pause();
    await ready;
    expect(count()).toBe(0);
    await player.resume();
    expect(count()).toBe(1);
  });
  it("notices when the phone pauses it, for example for a call", async () => {
    const { player, sounding } = make();
    await player.play(song("1"));
    sounding().pause();
    expect(player.playing).toBe(false);
  });
  it("goes on from where it was", async () => {
    const { player } = make();
    await player.play(song("1"), 42);
    expect(player.seconds).toBe(42);
  });
});
