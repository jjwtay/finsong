/** Counts how many of the songs fit, for the limits in the plan. */
import type { Match } from "./ranking.ts";

export type Kind = "theme" | "song";

/** The searches are counted again after each change to how songs are found. */
export const ROUND = 2;

/** One search, and what the listener said about each result. */
export interface Judged {
  readonly id: string;
  readonly kind: Kind;
  readonly label: string;
  /** Missing in the first round, which only looked at the sound. */
  readonly round?: number;
  /** What was found in the words, for the reader. */
  readonly understood?: string;
  /** Done again with only the sound, to compare. It does not count. */
  readonly plain?: boolean;
  readonly matches: readonly Match[];
  /** By the id of a song. A song that is missing was not judged yet. */
  readonly fits: Readonly<Record<string, boolean>>;
}

/** How many searches of each kind the plan asks for, and how many of ten have to fit. */
export const WANTED: Readonly<Record<Kind, number>> = { theme: 20, song: 10 };
export const LIMIT = 7;

/** Whether every result was judged. */
export function isDone({ matches, fits }: Judged): boolean {
  return matches.length > 0 && matches.every(({ song }) => song.id in fits);
}

/** How many of ten fit, for a search that is done. */
export function ofTen({ matches, fits }: Judged): number {
  return (10 * matches.filter(({ song }) => fits[song.id]).length) / matches.length;
}

/** The average of all searches that are done, or of one kind. */
export function result(
  all: readonly Judged[],
  kind?: Kind,
  round = ROUND,
): { readonly done: number; readonly average: number | undefined } {
  const done = all.filter(
    (one) =>
      isDone(one) && !one.plain && (one.round ?? 1) === round && (!kind || one.kind === kind),
  );
  const sum = done.reduce((total, one) => total + ofTen(one), 0);
  return { done: done.length, average: done.length ? sum / done.length : undefined };
}
