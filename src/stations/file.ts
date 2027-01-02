/** The index as a file, so that it is only made once, and other devices can use it. */
import { SIZE, type Sounds } from "./vectors.ts";

/** What made the numbers. Those of another model cannot be compared with these. */
export const MODEL = "larger_clap_music_and_speech 3x10s";

interface Head {
  readonly finsong: "index";
  readonly version: 1;
  readonly model: string;
  readonly server: string;
  readonly songs: readonly string[];
}

/** One line of JSON, and then the numbers of each song in the same order. */
export function toFile(sounds: Sounds, server: string): Blob {
  const songs = [...sounds.ids];
  const head: Head = { finsong: "index", version: 1, model: MODEL, server, songs };
  const numbers = new Int8Array(songs.length * SIZE);
  for (const [n, id] of songs.entries()) numbers.set(sounds.packed(id) ?? [], n * SIZE);
  return new Blob([`${JSON.stringify(head)}\n`, numbers], { type: "application/octet-stream" });
}

export async function fromFile(
  file: Blob,
  server: string,
): Promise<ReadonlyMap<string, Int8Array<ArrayBuffer>>> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const line = bytes.indexOf(10);
  let head: Partial<Head> = {};
  try {
    head = JSON.parse(new TextDecoder().decode(bytes.subarray(0, Math.max(0, line)))) as Head;
  } catch {
    // It is not one of ours, which is said below.
  }
  const { songs } = head;
  if (head.finsong !== "index" || head.version !== 1 || !Array.isArray(songs)) {
    throw new Error("This is not an index file of Finsong.");
  }
  if (head.server !== server) throw new Error("This file is from another Jellyfin server.");
  if (head.model !== MODEL) throw new Error("This file was made with another model.");
  if (bytes.length !== line + 1 + songs.length * SIZE) throw new Error("The file is not complete.");
  const numbers = new Int8Array(bytes.buffer, line + 1);
  return new Map(
    (songs as readonly string[]).map((id, n) => [id, numbers.slice(n * SIZE, (n + 1) * SIZE)]),
  );
}
