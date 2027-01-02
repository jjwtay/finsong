/** Settings: the index, its file, and the login. */
import { toast } from "cuttle-ui/toast.js";
import { html, nothing, type TemplateResult } from "lit";

import { type App, isPhone } from "./app.ts";
import { count, megabytes } from "./listen.ts";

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
      ? "Paused. A phone is slow at this, so better use a computer, and its index file."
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

const save = (app: App): void => {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(app.indexFile());
  link.download = `finsong-index-${new Date().toISOString().slice(0, 10)}.finsong`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
};
const openFile = (app: App): void => {
  const input = document.createElement("input");
  input.type = "file";
  input.addEventListener("change", () => {
    const [file] = input.files ?? [];
    if (!file) return;
    app.openIndexFile(file).then(
      (songs) => toast(`${count(songs)} songs were added to the index.`, { intent: "success" }),
      (error: unknown) =>
        toast(error instanceof Error ? error.message : String(error), { intent: "danger" }),
    );
  });
  input.click();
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
      <cuttle-card>
        <h3 slot="title">The index as a file</h3>
        <span slot="description"
          >What Finsong heard in your songs. Save it here, and open it on your phone, so that it
          does not have to listen again.</span
        >
        <cuttle-button
          slot="actions"
          variant="outline"
          ?disabled=${!app.sounds.size}
          @click=${() => save(app)}
          >Save</cuttle-button
        >
        <cuttle-button slot="actions" variant="outline" @click=${() => openFile(app)}
          >Open</cuttle-button
        >
      </cuttle-card>
      <cuttle-card>
        <h3 slot="title">Jellyfin</h3>
        <span slot="description">${session?.userName} at ${session?.address}</span>
        <cuttle-button slot="actions" variant="text" @click=${() => app.signOut()}
          >Sign out</cuttle-button
        >
      </cuttle-card>
    </div>`;
};
