/** Writes down what happens during the test, and says if it went well. */

export type What =
  | "begin"
  | "playing"
  | "ended"
  | "next"
  | "pause"
  | "error"
  | "hidden"
  | "visible"
  | "frozen"
  | "done";
export interface Entry {
  /** Milliseconds since 1970. */
  readonly at: number;
  readonly what: What;
  /** Whether the screen was locked, or another app was shown. */
  readonly hidden: boolean;
  /** Which of the songs, from 0. */
  readonly song?: number;
  readonly note?: string;
}

export const SONGS = 10;

export interface Summary {
  readonly good: boolean;
  readonly finished: boolean;
  readonly played: number;
  /** Songs that began while the screen was locked. This is what the test is about. */
  readonly lockedStarts: number;
  /** The longest silence between two songs, in seconds. */
  readonly longestGap: number;
  readonly lockedMinutes: number;
  readonly nextPresses: number;
  readonly errors: readonly string[];
}

export function summary(entries: readonly Entry[]): Summary {
  const first = new Map<number, Entry>();
  let longestGap = 0;
  let over: number | undefined;
  let lockedSince: number | undefined;
  let locked = 0;
  for (const entry of entries) {
    const { at, what, song } = entry;
    if (what === "ended" || what === "next") over = at;
    if (what === "playing" && song !== undefined && !first.has(song)) {
      first.set(song, entry);
      if (over !== undefined) longestGap = Math.max(longestGap, at - over);
      over = undefined;
    }
    if (what === "hidden") lockedSince ??= at;
    if (what === "visible" && lockedSince !== undefined) {
      locked += at - lockedSince;
      lockedSince = undefined;
    }
  }
  const last = entries.at(-1);
  if (lockedSince !== undefined && last) locked += last.at - lockedSince;
  const lockedStarts = [...first.values()].filter(({ hidden }) => hidden).length;
  const finished = entries.some(({ what }) => what === "done");
  return {
    // The first song always begins with the screen on, and maybe the last when someone looks.
    good: finished && first.size === SONGS && lockedStarts >= SONGS - 2,
    finished,
    played: first.size,
    lockedStarts,
    longestGap: longestGap / 1000,
    lockedMinutes: locked / 60_000,
    nextPresses: entries.filter(({ what }) => what === "next").length,
    errors: entries.flatMap(({ what, note }) => (what === "error" ? [note ?? "unknown"] : [])),
  };
}
