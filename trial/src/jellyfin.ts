/** Talks to Jellyfin: signing in, choosing songs, and the addresses of their sound. */

/** A song, with only what the trial shows or uses. */
export interface Song {
  readonly id: string;
  readonly name: string;
  readonly artist: string;
  readonly album: string;
  readonly genres: readonly string[];
  readonly year: number | undefined;
  readonly seconds: number;
}

/** A login that Jellyfin gave us. The password is never kept. */
export interface Session {
  readonly address: string;
  readonly token: string;
  readonly userId: string;
  readonly deviceId: string;
}

interface Item {
  readonly Id: string;
  readonly Name?: string;
  readonly AlbumArtist?: string;
  readonly Artists?: readonly string[];
  readonly Album?: string;
  readonly Genres?: readonly string[];
  readonly ProductionYear?: number;
  readonly RunTimeTicks?: number;
}

const TICKS = 10_000_000;
/** Bits in a second of the short parts. Constant, so that we know how much to read. */
const PART_BITS = 192_000;

/** Makes an address out of what someone types, such as `192.168.1.50:8096`. */
export function cleanAddress(typed: string): string {
  const text = typed.trim();
  const url = new URL(/^https?:\/\//i.test(text) ? text : `http://${text}`);
  return `${url.origin}${url.pathname}`.replace(/\/(web\/?.*)?$/, "");
}

/** What Jellyfin wants to know about an app, with the login when there is one. */
export function authorization(deviceId: string, token?: string): string {
  const parts = [
    `Client="Finsong trial"`,
    `Device="Browser"`,
    `DeviceId="${deviceId}"`,
    `Version="0.0.0"`,
  ];
  if (token) parts.push(`Token="${token}"`);
  return `MediaBrowser ${parts.join(", ")}`;
}

/** Signs in with a name and a password. */
export async function signIn(address: string, name: string, password: string): Promise<Session> {
  const deviceId = crypto.randomUUID();
  const response = await fetch(`${address}/Users/AuthenticateByName`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: authorization(deviceId) },
    body: JSON.stringify({ Username: name, Pw: password }),
  });
  if (response.status === 401) throw new Error("Jellyfin does not know this name and password.");
  if (!response.ok) throw new Error(`Jellyfin answered with an error (${response.status}).`);
  const { AccessToken, User } = (await response.json()) as {
    AccessToken: string;
    User: { Id: string };
  };
  return { address, token: AccessToken, userId: User.Id, deviceId };
}

/** Songs drawn by chance from the whole library, and how many it has. */
export async function drawSongs(
  session: Session,
  count: number,
): Promise<{ readonly songs: readonly Song[]; readonly total: number }> {
  const query = new URLSearchParams({
    userId: session.userId,
    includeItemTypes: "Audio",
    recursive: "true",
    sortBy: "Random",
    limit: String(count),
    fields: "Genres",
    enableTotalRecordCount: "true",
  });
  const response = await fetch(`${session.address}/Items?${query}`, {
    headers: { Authorization: authorization(session.deviceId, session.token) },
  });
  if (!response.ok) throw new Error(`Jellyfin did not give its songs (${response.status}).`);
  const { Items, TotalRecordCount } = (await response.json()) as {
    Items: readonly Item[];
    TotalRecordCount: number;
  };
  return { songs: Items.map(songOf), total: TotalRecordCount };
}

/** All artists of the library. */
export async function allArtists(
  session: Session,
): Promise<readonly { readonly id: string; readonly name: string }[]> {
  const query = new URLSearchParams({
    userId: session.userId,
    enableImages: "false",
    enableUserData: "false",
  });
  const items = await itemsOf(session, `Artists?${query}`);
  return items.map(({ Id, Name }) => ({ id: Id, name: Name ?? "" }));
}

/** Some songs of an artist, drawn by chance from the whole library. */
export async function songsOfArtist(
  session: Session,
  artistId: string,
  count: number,
): Promise<readonly Song[]> {
  const query = new URLSearchParams({
    userId: session.userId,
    artistIds: artistId,
    includeItemTypes: "Audio",
    recursive: "true",
    sortBy: "Random",
    limit: String(count),
    fields: "Genres",
  });
  return (await itemsOf(session, `Items?${query}`)).map(songOf);
}

const itemsOf = async (session: Session, path: string): Promise<readonly Item[]> => {
  const response = await fetch(`${session.address}/${path}`, {
    headers: { Authorization: authorization(session.deviceId, session.token) },
  });
  if (!response.ok) throw new Error(`Jellyfin did not answer as expected (${response.status}).`);
  return ((await response.json()) as { Items: readonly Item[] }).Items;
};

/** A song, from what Jellyfin calls an item. */
export function songOf(item: Item): Song {
  return {
    id: item.Id,
    name: item.Name ?? "Unknown song",
    artist: item.Artists?.[0] ?? item.AlbumArtist ?? "Unknown artist",
    album: item.Album ?? "",
    genres: item.Genres ?? [],
    year: item.ProductionYear,
    seconds: (item.RunTimeTicks ?? 0) / TICKS,
  };
}

/** The whole file, as it is in the library. */
export async function wholeFile(
  session: Session,
  song: Song,
  signal: AbortSignal,
): Promise<ArrayBuffer> {
  const response = await fetch(`${session.address}/Audio/${song.id}/stream?static=true`, {
    headers: { Authorization: authorization(session.deviceId, session.token) },
    signal,
  });
  if (!response.ok) throw new Error(`Jellyfin did not send the file (${response.status}).`);
  return response.arrayBuffer();
}

/** A short part of a song, which Jellyfin converts to MP3. Stops reading when there is enough. */
export async function shortPart(
  session: Session,
  song: Song,
  start: number,
  seconds: number,
  signal: AbortSignal,
): Promise<ArrayBuffer> {
  const query = new URLSearchParams({
    static: "false",
    audioCodec: "mp3",
    audioBitRate: String(PART_BITS),
    audioSampleRate: "48000",
    maxAudioChannels: "2",
    allowAudioStreamCopy: "false",
    enableAudioVbrEncoding: "false",
    startTimeTicks: String(Math.round(start * TICKS)),
    deviceId: session.deviceId,
    playSessionId: crypto.randomUUID(),
  });
  const response = await fetch(`${session.address}/Audio/${song.id}/stream.mp3?${query}`, {
    headers: { Authorization: authorization(session.deviceId, session.token) },
    signal,
  });
  if (!response.ok || !response.body) {
    throw new Error(`Jellyfin did not convert the song (${response.status}).`);
  }
  return readUpTo(response.body, Math.ceil((PART_BITS / 8) * (seconds + 0.5)));
}

/** Reads the first bytes of a stream, and then cancels it. */
export async function readUpTo(
  stream: ReadableStream<Uint8Array>,
  most: number,
): Promise<ArrayBuffer> {
  const reader = stream.getReader();
  const bytes = new Uint8Array(most);
  let length = 0;
  while (length < most) {
    const { done, value } = await reader.read();
    if (done) break;
    const fits = value.subarray(0, most - length);
    bytes.set(fits, length);
    length += fits.length;
  }
  await reader.cancel();
  return bytes.slice(0, length).buffer;
}

/** The address for an `<audio>` element, which cannot send the login in a header. */
export function playAddress(session: Session, song: Song): string {
  const query = new URLSearchParams({
    userId: session.userId,
    deviceId: session.deviceId,
    container: "opus,webm|opus,mp3,aac,m4a|aac,flac,webma,webm|webma,wav,ogg",
    transcodingContainer: "mp3",
    transcodingProtocol: "http",
    audioCodec: "mp3",
    ApiKey: session.token,
  });
  return `${session.address}/Audio/${song.id}/universal?${query}`;
}
