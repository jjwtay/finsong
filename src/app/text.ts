/** Numbers and times as somebody reads them. */

export const count = (songs: number): string => songs.toLocaleString("en-US");
export const megabytes = (bytes: number): string => (bytes / 1e6).toFixed(0);
/** "1 thumb", or "2 thumbs". */
export const some = (value: number, one: string): string =>
  `${count(value)} ${one}${value === 1 ? "" : "s"}`;
export const moment = (at: number): string =>
  new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
/** Today, in a way that files can be sorted by. */
export const today = (): string => new Date().toLocaleDateString("sv");
