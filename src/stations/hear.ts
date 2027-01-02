/** Gets the sound of a song from Jellyfin, and has the model listen to parts of it. */
import { converted, type Session, wholeFile } from "../core/jellyfin.ts";
import type { Song } from "../core/song.ts";
import { ofSound } from "./clap.ts";
import { decode, mono, PART_SECONDS, partStarts, sameSound } from "./sound.ts";
import { average, pack } from "./vectors.ts";

type Parts = readonly Float32Array<ArrayBuffer>[];

/** Decoded, a longer song does not fit in the memory well. */
const LONGEST_WHOLE = 15 * 60;

const fromFile = async (session: Session, song: Song, signal: AbortSignal): Promise<Parts> => {
  const sound = await decode(await wholeFile(session, song, signal));
  return partStarts(sound.duration).map((start) => mono(sound, start));
};
/** Jellyfin converts each part. Slower, but it also works for files that browsers cannot read. */
const fromParts = async (session: Session, song: Song, signal: AbortSignal): Promise<Parts> => {
  const parts: Float32Array<ArrayBuffer>[] = [];
  // One after the other, since Jellyfin starts a program for each.
  for (const start of partStarts(song.seconds)) {
    parts.push(mono(await decode(await converted(session, song, start, PART_SECONDS, signal))));
  }
  const [first, second] = parts;
  if (first && second && sameSound(first, second)) {
    throw new Error("Jellyfin sent the same part twice.");
  }
  return parts;
};

/** What the model hears in a song, small enough to keep for each song of a library. */
export async function hear(
  session: Session,
  song: Song,
  signal: AbortSignal,
): Promise<Int8Array<ArrayBuffer>> {
  let parts: Parts;
  try {
    if (song.seconds > LONGEST_WHOLE) throw new RangeError("It is too long to read at once.");
    parts = await fromFile(session, song, signal);
  } catch (error) {
    // When nothing comes back at all, asking for parts does not help.
    if (signal.aborted || error instanceof TypeError) throw error;
    parts = await fromParts(session, song, signal);
  }
  return pack(average(await ofSound(parts)));
}
