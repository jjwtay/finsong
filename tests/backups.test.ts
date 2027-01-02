import { afterEach, describe, expect, it, vi } from "vitest";

import { Backups, type Counts, MANY_SONGS, MANY_THUMBS, type Noted } from "../src/app/backups.ts";
import type { Folder } from "../src/core/folder.ts";

const MINUTE = 60_000;
/** A folder in memory, where each change of a file gets a new time. */
const makeFolder = () => {
  const files = new Map<string, File>();
  let access: PermissionState = "granted";
  let times = 0;
  const put = (name: string, content: Blob): void => {
    files.set(name, new File([content], name, { lastModified: ++times }));
  };
  const folder = {
    name: "Music",
    queryPermission: async () => access,
    requestPermission: async () => (access = "granted"),
    getFileHandle: async (name: string, { create = false } = {}) => {
      if (!files.has(name) && !create) throw new DOMException("no", "NotFoundError");
      return {
        getFile: async () => files.get(name) ?? new File([], name),
        createWritable: async () => {
          let content = new Blob([]);
          return {
            write: async (data: Blob) => void (content = data),
            close: async () => put(name, content),
            abort: async () => {},
          };
        },
      };
    },
  } as unknown as Folder;
  return { files, folder, put, setAccess: (next: PermissionState) => (access = next) };
};
const make = (start: Partial<Counts> = {}, noted?: Noted, place = makeFolder()) => {
  const counts = { thumbs: 0, events: 0, songs: 0, ...start };
  const clock = { now: 1_000_000_000 };
  const add = vi.fn(async (_file: Blob) => {});
  const keep = vi.fn<(what: object) => void>();
  const write = vi.fn(() => new Blob([`backup ${counts.events}`]));
  const backups = new Backups({
    name: "b",
    folder: place.folder,
    noted,
    counts: () => ({ ...counts }),
    make: write,
    add,
    keep,
    changed: () => {},
    now: () => clock.now,
  });
  const after = async (minutes: number): Promise<void> => {
    clock.now += minutes * MINUTE;
    await backups.tick();
  };
  return { ...place, backups, counts, add, keep, write, after };
};

vi.stubGlobal("window", {});
afterEach(() => vi.restoreAllMocks());

describe("backups in a folder", () => {
  it("are written at once, and then only when there is something new", async () => {
    const { after, files, write } = make({ events: 3 });
    await after(0);
    expect(await files.get("b")?.text()).toBe("backup 3");
    await after(600);
    expect(write).toHaveBeenCalledTimes(1);
  });
  it("are written soon after a thumb, and later for what only played", async () => {
    const { after, counts, write } = make();
    await after(0);
    counts.events = 5;
    await after(30);
    expect(write).toHaveBeenCalledTimes(1);
    await after(30);
    expect(write).toHaveBeenCalledTimes(2);
    counts.thumbs = 1;
    await after(5);
    expect(write).toHaveBeenCalledTimes(2);
    await after(10);
    expect(write).toHaveBeenCalledTimes(3);
  });
  it("first take what another device wrote into the file", async () => {
    const { after, add, backups, counts, put } = make();
    put("b", new Blob(["from the phone"]));
    await after(0);
    expect(await add.mock.calls[0]?.[0].text()).toBe("from the phone");
    counts.events = 1;
    await backups.write();
    expect(add).toHaveBeenCalledTimes(1);
    put("b", new Blob(["again from the phone"]));
    await backups.write();
    expect(add).toHaveBeenCalledTimes(2);
  });
  it("never replace a file that cannot be read", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { add, backups, files, put } = make({ thumbs: 70 });
    put("b", new Blob(["damaged"]));
    add.mockRejectedValue(new Error("The file is not complete."));
    await backups.write();
    expect(await files.get("b")?.text()).toBe("damaged");
    expect(backups.problem).toBe("The file is not complete.");
    expect(backups.due).toEqual({ thumbs: 70, songs: 0 });
  });
  it("pause when the browser has to be asked again", async () => {
    const { after, backups, counts, setAccess, write } = make();
    await after(0);
    setAccess("prompt");
    counts.events = 1;
    await after(1);
    expect(backups.paused).toBe(true);
    await after(90);
    expect(write).toHaveBeenCalledTimes(1);
    await backups.allow();
    expect(backups.paused).toBe(false);
    expect(write).toHaveBeenCalledTimes(2);
  });
  it("do not write for somebody who signed out meanwhile", async () => {
    const { add, backups, put, write } = make();
    put("b", new Blob(["from the phone"]));
    add.mockImplementation(async () => backups.close());
    await backups.write();
    expect(write).not.toHaveBeenCalled();
  });
});

describe("the reminder", () => {
  const without = (start: Partial<Counts> = {}, noted?: Noted) => {
    const made = make(start, noted);
    made.backups.forget();
    return made;
  };
  it("comes after many thumbs or songs", () => {
    const { backups, counts } = without({ thumbs: MANY_THUMBS - 1 });
    expect(backups.due).toBeUndefined();
    counts.thumbs += 1;
    expect(backups.due).toEqual({ thumbs: MANY_THUMBS, songs: 0 });
    counts.thumbs = 0;
    counts.songs = MANY_SONGS;
    expect(backups.due).toEqual({ thumbs: 0, songs: MANY_SONGS });
  });
  it("starts from zero after a backup, and after “Later”", () => {
    const { backups, counts, keep } = without({ thumbs: 80 });
    backups.later();
    expect(backups.due).toBeUndefined();
    expect(backups.savedAt).toBeUndefined();
    counts.thumbs = 140;
    expect(backups.due?.thumbs).toBe(60);
    backups.saved();
    expect(backups.due).toBeUndefined();
    expect(keep).toHaveBeenLastCalledWith({
      noted: { savedAt: 1_000_000_000, known: { thumbs: 140, events: 0, songs: 0 } },
    });
  });
  it("does not count what came out of a file", () => {
    const { backups, counts } = without({ thumbs: 10 });
    const before = { ...counts };
    counts.thumbs += 500;
    counts.songs += 30_000;
    backups.opened(before);
    expect(backups.due).toBeUndefined();
    counts.thumbs += 40;
    expect(backups.due?.thumbs).toBe(50);
  });
});
