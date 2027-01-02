/** Backups: the card in the settings, and the reminder on the first page. */
import { toast } from "cuttle-ui/toast.js";
import { html, nothing, type TemplateResult } from "lit";

import { type Added, type App, isPhone } from "./app.ts";
import { moment, some, today } from "./text.ts";

const failed = (error: unknown): void => {
  toast(error instanceof Error ? error.message : String(error), { intent: "danger" });
};

/** On phones it opens the share sheet if it takes such a file, and else it is a download. */
const saveFile = async (app: App): Promise<void> => {
  const file = new File([app.backupFile()], `finsong-backup-${today()}.finsong`, {
    type: "application/octet-stream",
  });
  if (isPhone() && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      app.backups?.saved();
      return;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
    }
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  app.backups?.saved();
  toast(`${file.name} is in your downloads`, { intent: "success" });
};
const whatWasNew = ({ stations, thumbs, songs }: Added): string => {
  const parts = [
    ...(stations ? [some(stations, "station")] : []),
    ...(thumbs ? [some(thumbs, "thumb")] : []),
    ...(songs ? [some(songs, "song")] : []),
  ];
  const last = parts.pop();
  if (!last) return "Everything in this file was here already.";
  return `Added ${parts.length ? `${parts.join(", ")} and ` : ""}${last}.`;
};
const openFile = (app: App): void => {
  const input = document.createElement("input");
  input.type = "file";
  input.addEventListener("change", () => {
    const [file] = input.files ?? [];
    if (!file) return;
    app
      .openBackup(file)
      .then((added) => toast(whatWasNew(added), { intent: "success" }))
      .catch(failed);
  });
  input.click();
};
const chooseFolder = async (app: App): Promise<void> => {
  const { backups } = app;
  if (await backups?.choose()) toast("Backups are saved by themselves now", { intent: "success" });
};

const state = ({ backups }: App): string => {
  const { folder, paused, problem, savedAt } = backups ?? {};
  const last = savedAt ? `Last saved ${moment(savedAt)}.` : "Not saved yet.";
  if (problem) return `The backup could not be saved. ${problem} ${last}`;
  if (paused) return `Paused, until you allow the folder “${folder?.name}” again. ${last}`;
  return folder ? `Saved by itself to the folder “${folder.name}”. ${last}` : last;
};

export const backupCard = (app: App): TemplateResult | typeof nothing => {
  const { backups } = app;
  if (!backups) return nothing;
  const { folder, paused, canUseFolders } = backups;
  return html`<cuttle-card>
    <h3 slot="title">Backup</h3>
    <span slot="description"
      >Your stations, your thumbs, and what Finsong heard in your songs, in one file. Opening it
      here or on another device only adds what is missing. Your login is never in it.</span
    >
    <p>${state(app)}</p>
    ${
      folder && paused
        ? html`<cuttle-button slot="actions" intent="primary" @click=${() => backups.allow()}
            >Allow</cuttle-button
          >`
        : nothing
    }
    ${
      canUseFolders && !folder
        ? html`<cuttle-button
            slot="actions"
            intent="primary"
            @click=${() => chooseFolder(app).catch(failed)}
            >Save by itself</cuttle-button
          >`
        : nothing
    }
    <cuttle-button
      slot="actions"
      variant="outline"
      @click=${() => (folder && !paused ? backups.write() : saveFile(app).catch(failed))}
      >${folder && !paused ? "Save now" : "Save a file"}</cuttle-button
    >
    <cuttle-button slot="actions" variant="outline" @click=${() => openFile(app)}
      >Open a file</cuttle-button
    >
    ${
      folder
        ? html`<cuttle-button slot="actions" variant="text" @click=${() => backups.forget()}
            >Stop saving by itself</cuttle-button
          >`
        : nothing
    }
  </cuttle-card>`;
};

let hidden = false;
/** Only when there is something to lose, or the browser stopped the backups. */
export const backupReminder = (app: App): TemplateResult | typeof nothing => {
  const { backups } = app;
  if (!backups) return nothing;
  if (backups.paused && !hidden) {
    const hide = (): void => {
      hidden = true;
      backups.later();
    };
    return html`<cuttle-alert>
      <span slot="title">Backups are paused</span>
      The browser has to allow the folder “${backups.folder?.name}” again. If it offers to allow it
      on every visit, it will not ask any more.
      <span class="buttons">
        <cuttle-button size="small" @click=${() => backups.allow()}>Allow</cuttle-button>
        <cuttle-button size="small" variant="text" @click=${hide}>Not now</cuttle-button>
      </span>
    </cuttle-alert>`;
  }
  const { due, canUseFolders, folder } = backups;
  if (!due) return nothing;
  const what = [
    ...(due.thumbs ? [some(due.thumbs, "thumb")] : []),
    ...(due.songs ? [some(due.songs, "song")] : []),
  ].join(" and ");
  const byItself = canUseFolders && !folder;
  return html`<cuttle-alert>
    <span slot="title">It may be time for a backup</span>
    ${what} ${due.thumbs + due.songs === 1 ? "is" : "are"} only in this browser so far.
    <span class="buttons">
      <cuttle-button
        size="small"
        @click=${() => (byItself ? chooseFolder(app) : saveFile(app)).catch(failed)}
        >${byItself ? "Save by itself" : "Save"}</cuttle-button
      >
      <cuttle-button size="small" variant="text" @click=${() => backups.later()}
        >Later</cuttle-button
      >
    </span>
  </cuttle-alert>`;
};
