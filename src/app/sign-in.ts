/** The page for signing in to Jellyfin. */
import { html, type TemplateResult } from "lit";

import { type Blocked, blockedBy } from "../core/home.ts";
import { cleanAddress } from "../core/jellyfin.ts";
import { isOffline } from "../core/offline.ts";
import type { App } from "./app.ts";

let problem = "";
let blocked: Blocked | undefined;
let busy = false;

/** An installed app has no address bar, and shares its settings with the browser. */
const isInstalled = (): boolean => matchMedia("(display-mode: standalone)").matches;

const howToAllow = ({ setting, sure }: Blocked): TemplateResult =>
  html`<cuttle-alert intent=${sure ? "danger" : "warning"}>
    <span slot="title">Your browser ${sure ? "is" : "may be"} blocking Jellyfin</span>
    ${sure ? "" : "If Jellyfin is on and the address is right, this is the likely reason. "}This
    page needs your permission to reach devices at home.
    <ol>
      ${
        isInstalled()
          ? html`<li>Open ${location.host}${location.pathname} in the browser, not as an app.</li>`
          : ""
      }
      <li>Press the icon to the left of the address of this page.</li>
      <li>Allow “${setting}”. It can be under “Permissions” or “Site settings”.</li>
      <li>Sign in again.</li>
    </ol>
  </cuttle-alert>`;

export const signInPage = (app: App, changed: () => void): TemplateResult => {
  const submit = async (event: SubmitEvent): Promise<void> => {
    event.preventDefault();
    const data = new FormData(event.target as HTMLFormElement);
    const text = (name: string): string => String(data.get(name) ?? "");
    problem = "";
    blocked = undefined;
    busy = true;
    changed();
    try {
      await app.signIn(text("address"), text("name").trim(), text("password"));
    } catch (error) {
      problem = error instanceof Error ? error.message : String(error);
      if (error instanceof Error && isOffline(error.cause)) {
        blocked = await blockedBy(cleanAddress(text("address")));
      }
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
      ${
        blocked
          ? howToAllow(blocked)
          : problem
            ? html`<cuttle-alert intent="danger">${problem}</cuttle-alert>`
            : ""
      }
      <cuttle-button type="submit" intent="primary" size="large" ?disabled=${busy}>
        ${busy ? "Signing in…" : "Sign in"}
      </cuttle-button>
    </form>
  </div>`;
};
