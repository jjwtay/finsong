/** Goes through the songs: gets their sound in the faster of two ways, and has the model listen. */
import type { Song } from "./jellyfin.ts";

/** Whole files, or short parts that Jellyfin converts. */
export type Way = "whole" | "parts";
export const WAYS = ["whole", "parts"] as const;

/** How many songs each way gets before the faster one is chosen. */
export const TRIED = 12;
/** How many songs are on their way at the same time. */
const AT_ONCE = 3;
/** Decoded, a longer song does not fit in the memory well. */
const LONGEST_WHOLE = 15 * 60;

/** What was measured. `seconds` is real time, in which several songs are done at once. */
export type Measured = Readonly<Record<Way, { readonly songs: number; readonly seconds: number }>>;
export const NOTHING: Measured = {
  whole: { songs: 0, seconds: 0 },
  parts: { songs: 0, seconds: 0 },
};

export interface Steps {
  /** The sound of the parts of a song. */
  readonly get: (song: Song, way: Way) => Promise<readonly Float32Array<ArrayBuffer>[]>;
  readonly listen: (parts: readonly Float32Array<ArrayBuffer>[]) => Promise<Float32Array>;
  readonly save: (song: Song, vectors: Float32Array) => Promise<void>;
  readonly failed: (song: Song, reason: string) => Promise<void>;
  readonly measured: (measured: Measured) => void;
  readonly now?: () => number;
}

/** Seconds for one song, or nothing when no song worked. */
export function perSong({ songs, seconds }: Measured[Way]): number | undefined {
  return songs ? seconds / songs : undefined;
}

/** The way that was faster so far. */
export function faster(measured: Measured): Way {
  const whole = perSong(measured.whole) ?? Number.POSITIVE_INFINITY;
  const parts = perSong(measured.parts) ?? Number.POSITIVE_INFINITY;
  return parts < whole ? "parts" : "whole";
}

/** Does all songs that are given, until it is stopped. */
export async function index(
  songs: readonly Song[],
  steps: Steps,
  signal: AbortSignal,
  before: Measured = NOTHING,
): Promise<void> {
  const now = steps.now ?? (() => performance.now());
  const left = [...songs];
  let measured = before;

  const one = async (song: Song, way: Way): Promise<Way | undefined> => {
    const reasons: string[] = [];
    const long = song.seconds > LONGEST_WHOLE;
    const ways: readonly Way[] = long ? ["parts"] : way === "whole" ? WAYS : WAYS.toReversed();
    for (const used of ways) {
      try {
        const vectors = await steps.listen(await steps.get(song, used));
        await steps.save(song, vectors);
        return used;
      } catch (error) {
        if (signal.aborted) return undefined;
        reasons.push(`${used}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    await steps.failed(song, reasons.join(" "));
    return undefined;
  };

  const batch = async (some: Song[], way: Way): Promise<void> => {
    let since = now();
    await Promise.all(
      Array.from({ length: AT_ONCE }, async () => {
        for (let song = some.shift(); song && !signal.aborted; song = some.shift()) {
          const used = await one(song, way);
          const seconds = (now() - since) / 1000;
          since = now();
          // A song that needed the other way takes its time here, but does not count as done.
          const { songs: done, seconds: took } = measured[way];
          const counts = used === way ? 1 : 0;
          measured = { ...measured, [way]: { songs: done + counts, seconds: took + seconds } };
          steps.measured(measured);
        }
      }),
    );
  };

  for (const way of WAYS) {
    await batch(left.splice(0, Math.max(0, TRIED - measured[way].songs)), way);
  }
  if (!signal.aborted) await batch(left, faster(measured));
}
