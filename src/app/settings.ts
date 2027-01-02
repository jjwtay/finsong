/** Settings: the index, backups, and the login. */
import { html, nothing, type TemplateResult } from "lit";

import { type App, isPhone } from "./app.ts";
import { backupCard } from "./backup-card.ts";
import { count, megabytes } from "./text.ts";

const timeText = (seconds: number): string => {
  const hours = seconds / 3600;
  if (hours >= 1.5) return `About ${Math.round(hours)} hours to go`;
  const minutes = Math.round(seconds / 60);
  return minutes > 1 ? `About ${minutes} minutes to go` : "Almost done";
};
const state = ({ listener, downloads, reading, library }: App): string => {
  if (reading && !library.songs.length) return "Reading the list of songs…";
  if (listener.problem) return `${listener.problem} It tries again by itself.`;
  if (!listener.left) return "All done. New songs are added by themselves.";
  if (!listener.running) {
    return isPhone()
      ? "Paused. A phone is slow at this, so better use a computer, and open its backup here."
      : "Paused";
  }
  const download = downloads.sound;
  if (download) {
    return `Getting the model: ${megabytes(download.loaded)} of ${megabytes(download.total)} MB`;
  }
  const { pace } = listener;
  return pace
    ? `${timeText(pace * listener.left)}. You can play music meanwhile, and keep this page open.`
    : "Just started. You can play music meanwhile, and keep this page open.";
};

export const settingsPage = (app: App): TemplateResult => {
  const { listener, library, heard, failed, session } = app;
  const total = library.songs.length;
  return html`<h1>Settings</h1>
    <div class="settings">
      <cuttle-card>
        <h3 slot="title">Listening to your library</h3>
        <span slot="description">${state(app)}</span>
        <cuttle-progress
          label="Songs listened to"
          .max=${Math.max(1, total)}
          .value=${heard}
        ></cuttle-progress>
        <p>${count(heard)} of ${count(total)} songs</p>
        ${failed ? html`<p>${count(failed)} ${failed === 1 ? "song" : "songs"} could not be read.</p>` : nothing}
        ${
          listener.left
            ? html`<cuttle-button
                slot="actions"
                variant="outline"
                @click=${() => app.setListening(!listener.running)}
                >${listener.running ? "Pause" : "Go on"}</cuttle-button
              >`
            : nothing
        }
        ${
          failed
            ? html`<cuttle-button slot="actions" variant="text" @click=${() => app.tryFailedAgain()}
                >Try them again</cuttle-button
              >`
            : nothing
        }
      </cuttle-card>
      ${backupCard(app)}
      <cuttle-card>
        <h3 slot="title">Jellyfin</h3>
        <span slot="description">${session?.userName} at ${session?.address}</span>
        <cuttle-button slot="actions" variant="text" @click=${() => app.signOut()}
          >Sign out</cuttle-button
        >
      </cuttle-card>
    </div>`;
};
