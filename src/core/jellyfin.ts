/** Talks to Jellyfin: signing in, the library, the sound of songs, and what is playing. */
import { NotNow } from "./offline.ts";
import type { Song } from "./song.ts";

/** A login that Jellyfin gave us. The password is never kept. */
export interface Session {
  readonly address: string;
  readonly token: string;
  readonly userId: string;
  readonly userName: string;
  readonly deviceId: string;
  /** The same for each address of a server. */
  readonly serverId: string;
}

export interface Item {
  readonly Id: string;
  readonly Name?: string;
  readonly AlbumArtist?: string;
  readonly Artists?: readonly string[];
  readonly Album?: string;
  readonly AlbumId?: string;
  readonly AlbumPrimaryImageTag?: string;
  readonly ImageTags?: Readonly<Record<string, string>>;
  readonly Genres?: readonly string[];
  readonly ProductionYear?: number;
  readonly RunTimeTicks?: number;
  readonly DateCreated?: string;
}
interface Items {
  readonly Items: readonly Item[];
  readonly TotalRecordCount: number;
}

/** Jellyfin counts time in parts of a second this small. */
const TICKS = 10_000_000;
/** Bits in a second of converted sound. Constant, so that we know how much to read. */
const BITS = 192_000;
/** How many songs are asked for at once. */
const PAGE = 2000;

/** The login is not valid any more, for example since it was removed in Jellyfin. */
export class SignedOut extends Error {
  constructor() {
    super("Jellyfin does not accept the login any more. Please sign in again.");
  }
}

/** Makes an address out of what someone types, such as `192.168.1.50:8096`. */
export function cleanAddress(typed: string): string {
  const text = typed.trim();
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `http://${text}`);
  } catch {
    throw new Error("This is not an address. It looks like http://192.168.1.50:8096");
  }
  return `${url.origin}${url.pathname}`.replace(/\/(web\/?.*)?$/, "");
}

/** What Jellyfin wants to know about an app, with the login when there is one. */
export function authorization(deviceId: string, token?: string): string {
  const parts = [
    `Client="Finsong"`,
    `Device="Browser"`,
    `DeviceId="${deviceId}"`,
    `Version="0.1.0"`,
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
  const { AccessToken, ServerId, User } = (await response.json()) as {
    AccessToken: string;
    ServerId: string;
    User: { Id: string; Name?: string };
  };
  return {
    address,
    token: AccessToken,
    userId: User.Id,
    userName: User.Name ?? name,
    deviceId,
    serverId: ServerId,
  };
}

async function ask(session: Session, path: string, more: RequestInit = {}): Promise<Response> {
  const response = await fetch(`${session.address}/${path}`, {
    ...more,
    headers: { ...more.headers, Authorization: authorization(session.deviceId, session.token) },
  });
  if (response.status === 401) throw new SignedOut();
  // It is starting, or something in front of it cannot reach it.
  if (response.status >= 502 && response.status <= 504) throw new NotNow("Jellyfin is not ready.");
  if (!response.ok) throw new Error(`Jellyfin answered with an error (${response.status}).`);
  return response;
}

const items = async (session: Session, more: Readonly<Record<string, string>>): Promise<Items> => {
  const query = new URLSearchParams({
    userId: session.userId,
    includeItemTypes: "Audio",
    recursive: "true",
    enableUserData: "false",
    ...more,
  });
  return (await (await ask(session, `Items?${query}`)).json()) as Items;
};

/** A song, from what Jellyfin calls an item. */
export function songOf(item: Item): Song {
  const own = item.ImageTags?.["Primary"];
  const cover =
    item.AlbumId && item.AlbumPrimaryImageTag
      ? { item: item.AlbumId, tag: item.AlbumPrimaryImageTag }
      : own && { item: item.Id, tag: own };
  return {
    id: item.Id,
    name: item.Name ?? "Unknown song",
    artist: item.Artists?.[0] ?? item.AlbumArtist ?? "Unknown artist",
    album: item.Album ?? "",
    genres: item.Genres ?? [],
    ...(item.ProductionYear && { year: item.ProductionYear }),
    seconds: (item.RunTimeTicks ?? 0) / TICKS,
    ...(cover && { cover }),
  };
}

/** Changes when songs were added or removed. Much faster than asking for all of them. */
export async function libraryMark(session: Session): Promise<string> {
  const {
    Items: [newest],
    TotalRecordCount,
  } = await items(session, {
    sortBy: "DateCreated",
    sortOrder: "Descending",
    fields: "DateCreated",
    enableImages: "false",
    limit: "1",
  });
  return [TotalRecordCount, newest?.Id, newest?.DateCreated].join(" ");
}

/** All songs of the library. */
export async function allSongs(
  session: Session,
  tell: (done: number, total: number) => void = () => {},
): Promise<readonly Song[]> {
  const songs = new Map<string, Song>();
  for (let start = 0; ; start += PAGE) {
    const { Items: page, TotalRecordCount: total } = await items(session, {
      sortBy: "DateCreated,SortName",
      fields: "Genres",
      enableImageTypes: "Primary",
      imageTypeLimit: "1",
      startIndex: String(start),
      limit: String(PAGE),
    });
    for (const item of page) songs.set(item.Id, songOf(item));
    tell(Math.min(start + page.length, total), total);
    if (!page.length || start + page.length >= total) return [...songs.values()];
  }
}

/** The address of a picture. Jellyfin gives pictures without a login. */
export function coverAddress(session: Session, { cover }: Song, size: number): string | undefined {
  if (!cover) return undefined;
  const query = new URLSearchParams({
    fillWidth: String(size),
    fillHeight: String(size),
    quality: "90",
    tag: cover.tag,
  });
  return `${session.address}/Items/${cover.item}/Images/Primary?${query}`;
}

/** An address that a player can start at once, where Jellyfin converts what browsers cannot play. */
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

/** The whole file, as it is in the library. */
export async function wholeFile(
  session: Session,
  song: Song,
  signal: AbortSignal,
): Promise<ArrayBuffer> {
  return (await ask(session, `Audio/${song.id}/stream?static=true`, { signal })).arrayBuffer();
}

/** A part of a song, which Jellyfin converts to MP3. Stops reading when there is enough. */
export async function converted(
  session: Session,
  song: Song,
  start: number,
  seconds: number,
  signal: AbortSignal,
): Promise<ArrayBuffer> {
  const query = new URLSearchParams({
    static: "false",
    audioCodec: "mp3",
    audioBitRate: String(BITS),
    audioSampleRate: "48000",
    maxAudioChannels: "2",
    allowAudioStreamCopy: "false",
    enableAudioVbrEncoding: "false",
    startTimeTicks: String(Math.round(start * TICKS)),
    deviceId: session.deviceId,
    playSessionId: crypto.randomUUID(),
  });
  const { body } = await ask(session, `Audio/${song.id}/stream.mp3?${query}`, { signal });
  if (!body) throw new Error("Jellyfin did not convert the song.");
  return readUpTo(body, Math.ceil((BITS / 8) * (seconds + 0.5)));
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

const REPORTS = { start: "Playing", progress: "Playing/Progress", stop: "Playing/Stopped" };
/** Tells Jellyfin what plays, so that its play counts stay right. */
export async function report(
  session: Session,
  what: keyof typeof REPORTS,
  song: Song,
  seconds: number,
  paused = false,
): Promise<void> {
  await ask(session, `Sessions/${REPORTS[what]}`, {
    method: "POST",
    keepalive: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ItemId: song.id,
      PositionTicks: Math.round(seconds * TICKS),
      ...(what !== "stop" && { CanSeek: true, IsPaused: paused, PlayMethod: "DirectPlay" }),
    }),
  });
}
