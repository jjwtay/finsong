import { afterEach, describe, expect, it, vi } from "vitest";

import { blockedBy } from "../src/core/home.ts";

/** A browser that knows these settings, and no others. */
const browser = (states: Readonly<Record<string, PermissionState>>): void => {
  vi.stubGlobal("navigator", {
    permissions: {
      query: async ({ name }: { name: string }) => {
        const state = states[name];
        if (!state) throw new TypeError("unknown name");
        return { state };
      },
    },
  });
};
afterEach(() => vi.unstubAllGlobals());

const WEB = "music.example";
const HOME = "http://192.168.1.50:8096";

describe("what the browser blocks", () => {
  it("is sure when it was denied for a device at home", async () => {
    browser({ "local-network": "denied", "loopback-network": "prompt" });
    for (const address of [HOME, "http://10.0.0.2", "http://172.20.1.1:8096", "http://[fd00::1]"]) {
      expect(await blockedBy(address, WEB)).toEqual({ setting: "Local network", sure: true });
    }
  });
  it("is not sure without an answer, or when the address is a name", async () => {
    browser({ "local-network": "prompt" });
    expect(await blockedBy(HOME, WEB)).toEqual({ setting: "Local network", sure: false });
    browser({ "local-network": "denied" });
    expect(await blockedBy("https://jellyfin.example", WEB)).toMatchObject({ sure: false });
    expect(await blockedBy("http://172.32.1.1", WEB)).toMatchObject({ sure: false });
  });
  it("is another setting for this device", async () => {
    browser({ "local-network": "granted", "loopback-network": "denied" });
    expect(await blockedBy("http://localhost:8096", WEB)).toEqual({
      setting: "Apps on device",
      sure: true,
    });
  });
  it("had one name before", async () => {
    browser({ "local-network-access": "denied" });
    expect(await blockedBy(HOME, WEB)).toEqual({ setting: "Local network access", sure: true });
  });
  it("is nothing when it is allowed, when the browser never asks, and for a page at home", async () => {
    browser({ "local-network": "granted", "local-network-access": "denied" });
    expect(await blockedBy(HOME, WEB)).toBeUndefined();
    browser({});
    expect(await blockedBy(HOME, WEB)).toBeUndefined();
    vi.stubGlobal("navigator", {});
    expect(await blockedBy(HOME, WEB)).toBeUndefined();
    browser({ "local-network": "prompt" });
    for (const page of ["localhost", "127.0.0.1", "192.168.1.9"]) {
      expect(await blockedBy(HOME, page)).toBeUndefined();
    }
  });
});
