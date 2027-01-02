/** The song and the buttons on the lock screen, in notifications, and on headphones. */
import type { Song } from "./song.ts";

export interface Buttons {
  readonly play: () => void;
  readonly pause: () => void;
  readonly next: () => void;
  readonly again: () => void;
  readonly seek: (seconds: number) => void;
}

/** Called for each song, since some phones forget the buttons between songs. */
export function showOnLockScreen(song: Song, cover: string | undefined, buttons: Buttons): void {
  if (!("mediaSession" in navigator)) return;
  const { mediaSession } = navigator;
  mediaSession.metadata = new MediaMetadata({
    title: song.name,
    artist: song.artist,
    album: song.album,
    ...(cover && { artwork: [{ src: cover, sizes: "512x512" }] }),
  });
  mediaSession.setActionHandler("play", buttons.play);
  mediaSession.setActionHandler("pause", buttons.pause);
  mediaSession.setActionHandler("nexttrack", buttons.next);
  mediaSession.setActionHandler("previoustrack", buttons.again);
  mediaSession.setActionHandler("seekto", ({ seekTime }) => {
    if (seekTime !== undefined) buttons.seek(seekTime);
  });
}

export function showStateOnLockScreen(playing: boolean, seconds: number, duration: number): void {
  if (!("mediaSession" in navigator)) return;
  const { mediaSession } = navigator;
  mediaSession.playbackState = playing ? "playing" : "paused";
  if (duration > 0) {
    mediaSession.setPositionState({ duration, position: Math.min(seconds, duration) });
  }
}
