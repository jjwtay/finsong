/** Brings together what two devices know. Nothing gets lost, and the order does not matter. */
import type { Happened, Station } from "./station.ts";

/** What a listener made: all of it is small, and cannot be made again. */
export interface Kept {
  readonly stations: readonly Station[];
  /** When stations were deleted, so that they do not come back from another device. */
  readonly removed: ReadonlyMap<string, number>;
  /** The oldest first. */
  readonly events: readonly Happened[];
}

/** A station that was made on two devices has an id from each of them. */
export const idsOf = ({ id, also = [] }: Station): readonly string[] => [id, ...also];

const startOf = ({ start }: Station): string =>
  start.kind === "song"
    ? `song ${start.song}`
    : start.kind === "artist"
      ? `artist ${start.artist}`
      : `words ${start.text.toLowerCase()}`;
const lastUsed = ({ playedAt, changedAt = 0 }: Station): number => Math.max(playedAt, changedAt);

/** The one that the listener changed last comes first. */
const byAge = (a: Station, b: Station): number =>
  (b.changedAt ?? 0) - (a.changedAt ?? 0) || b.playedAt - a.playedAt || (a.id < b.id ? -1 : 1);

/** The same station from two devices, as one. */
const together = (one: Station, other: Station): Station => {
  const [newer, older] = [one, other].toSorted(byAge) as [Station, Station];
  const [id = newer.id, ...also] = [...new Set([...idsOf(one), ...idsOf(other)])].toSorted();
  const face = newer.face ?? older.face;
  const { also: _, ...rest } = newer;
  const sound =
    newer.start.kind === "words" && older.start.kind === "words"
      ? (newer.start.sound ?? older.start.sound)
      : undefined;
  return {
    ...rest,
    id,
    ...(also.length && { also }),
    ...(face !== undefined && { face }),
    ...(newer.start.kind === "words" && sound && { start: { ...newer.start, sound } }),
    playedAt: Math.max(one.playedAt, other.playedAt),
  };
};

export const inOrder = (events: Iterable<Happened>): readonly Happened[] =>
  [...events].toSorted((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));

export function merge(mine: Kept, theirs: Kept): Kept {
  const removed = new Map(mine.removed);
  for (const [id, at] of theirs.removed) removed.set(id, Math.max(at, removed.get(id) ?? 0));

  const stations = new Map<string, Station>();
  for (const station of [...mine.stations, ...theirs.stations]) {
    // It stays if somebody used it after it was deleted elsewhere.
    if (idsOf(station).some((id) => (removed.get(id) ?? 0) >= lastUsed(station))) continue;
    const key = startOf(station);
    const same = stations.get(key);
    stations.set(key, same ? together(same, station) : station);
  }

  const idNow = new Map<string, string>();
  for (const station of stations.values()) {
    for (const id of idsOf(station)) idNow.set(id, station.id);
  }
  const events = new Map<string, Happened>();
  for (const event of [...mine.events, ...theirs.events]) {
    if (events.has(event.id)) continue;
    const station = idNow.get(event.station) ?? event.station;
    events.set(event.id, station === event.station ? event : { ...event, station });
  }
  return {
    stations: [...stations.values()].toSorted((a, b) => b.playedAt - a.playedAt),
    removed,
    events: inOrder(events.values()),
  };
}
