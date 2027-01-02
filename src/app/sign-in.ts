/** The page for signing in to Jellyfin. */
import { html, type TemplateResult } from "lit";

import type { App } from "./app.ts";

let problem = "";
let busy = false;

export const signInPage = (app: App, changed: () => void): TemplateResult => {
  const submit = async (event: SubmitEvent): Promise<void> => {
    event.preventDefault();
    const data = new FormData(event.target as HTMLFormElement);
    const text = (name: string): string => String(data.get(name) ?? "");
    problem = "";
    busy = true;
    changed();
    try {
      await app.signIn(text("address"), text("name").trim(), text("password"));
    } catch (error) {
      problem = error instanceof Error ? error.message : String(error);
    } finally {
      busy = false;
      changed();
    }
  };
  return html`<div class="sign-in">
    <h1>Your music, without an end</h1>
    <p class="lead">
      Finsong makes endless stations from the music on your Jellyfin. Sign in to begin.
    </p>
    <form @submit=${submit}>
      <cuttle-text-field
        name="address"
        label="Address of Jellyfin"
        placeholder="http://192.168.1.50:8096"
        help="The one with numbers works best at home."
        inputmode="url"
        autocomplete="url"
        required
      ></cuttle-text-field>
      <cuttle-text-field
        name="name"
        label="User name"
        autocomplete="username"
        required
      ></cuttle-text-field>
      <cuttle-text-field
        name="password"
        label="Password"
        type="password"
        autocomplete="current-password"
        help="Only sent to your Jellyfin, and not kept."
      ></cuttle-text-field>
      ${problem ? html`<cuttle-alert intent="danger">${problem}</cuttle-alert>` : ""}
      <cuttle-button type="submit" intent="primary" size="large" ?disabled=${busy}>
        ${busy ? "Signing in…" : "Sign in"}
      </cuttle-button>
    </form>
  </div>`;
};
