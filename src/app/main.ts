/** Puts the pages together, and shows them again when something changed. */
import "cuttle-ui/alert.js";
import "cuttle-ui/avatar.js";
import "cuttle-ui/button.js";
import "cuttle-ui/card.js";
import "cuttle-ui/list.js";
import "cuttle-ui/menu.js";
import "cuttle-ui/nav.js";
import "cuttle-ui/progress.js";
import "cuttle-ui/sheet.js";
import "cuttle-ui/slider.js";
import "cuttle-ui/swipe.js";
import "cuttle-ui/tab-bar.js";
import "cuttle-ui/text-field.js";
import { setStyleTheme } from "cuttle-ui/theme.js";
import { material3 } from "cuttle-ui/themes/material-3.js";
import { toast } from "cuttle-ui/toast.js";
import { html, render } from "lit";

import { App } from "./app.ts";
import { icon } from "./icons.ts";
import { listenPage, type Page } from "./listen.ts";
import { miniPlayer, nowPage } from "./now.ts";
import { settingsPage } from "./settings.ts";
import { signInPage } from "./sign-in.ts";

setStyleTheme(material3);

const find = (selector: string): HTMLElement => {
  const element = document.querySelector<HTMLElement>(selector);
  if (!element) throw new Error(`${selector} is missing`);
  return element;
};
const wide = matchMedia("(min-width: 1000px)");

// --- Where we are. In the address, so that the back button of a phone works. ---

const PAGES = [
  ["listen", "Listen"],
  ["settings", "Settings"],
] as const;
type PageName = (typeof PAGES)[number][0];
let page: PageName = location.hash === "#settings" ? "settings" : "listen";
let nowOpen = false;

const go = (to: PageName): void => {
  location.hash = to;
  scrollTo(0, 0);
};
/** Lets the station fill the window. */
const openLarge = (): void => {
  location.hash = "playing";
};
/** On a wide screen, the station is always there at the side. */
const openNow = (): void => {
  if (!wide.matches) openLarge();
};
const closeNow = (): void => {
  history.back();
};
const follow = (): void => {
  const name = location.hash.slice(1);
  // After a reload there is nothing that plays.
  nowOpen = name === "playing" && app.started;
  if (name === "playing" && !app.started) history.replaceState(null, "", `#${page}`);
  const known = PAGES.find(([id]) => id === name);
  if (known) [page] = known;
  changed();
};

// --- Showing it ---

let asked = false;
/** Shows everything again before the next picture on the screen. Lit only changes what is new. */
const changed = (): void => {
  if (asked) return;
  asked = true;
  requestAnimationFrame(() => {
    asked = false;
    show();
  });
};
const app = new App({
  changed,
  say: (text, { bad, undo } = {}) => {
    toast(text, {
      ...(bad && { intent: "danger" as const }),
      ...(undo && { action: { label: "Undo", onClick: undo } }),
    });
  },
});
const shared: Page = { app, changed, open: openNow };

let sheetOpen = false;
const show = (): void => {
  const { body, documentElement } = document;
  const ready = app.status === "ready";
  const large = nowOpen && ready;
  const open = large && !wide.matches;
  body.classList.toggle("signed-out", !ready);
  body.classList.toggle("now-open", large);
  if (app.cover) documentElement.style.setProperty("--accent", app.cover.accent);
  if (app.status === "opening") return;
  const content = !ready
    ? signInPage(app, changed)
    : page === "settings"
      ? settingsPage(app)
      : listenPage(shared);
  render(content, find("#page"));
  if (!ready) return;
  render(
    html`<p class="logo">${icon("listen")}Finsong</p>
      <cuttle-nav label="Finsong">
        ${PAGES.map(
          ([id, name]) =>
            html`<cuttle-nav-item ?current=${id === page} @click=${() => go(id)}
              >${icon(id, "start")}${name}</cuttle-nav-item
            >`,
        )}
      </cuttle-nav>`,
    find("#side"),
  );
  render(
    html`<cuttle-tab-bar label="Finsong">
      ${PAGES.map(
        ([id, name]) =>
          html`<cuttle-tab-bar-item ?current=${id === page} @click=${() => go(id)}
            >${icon(id, "start")}${name}</cuttle-tab-bar-item
          >`,
      )}
    </cuttle-tab-bar>`,
    find("#tabs"),
  );
  render(
    nowPage({ ...shared, open: openLarge, close: closeNow, wide: wide.matches, large }),
    find("#now"),
  );
  render(miniPlayer(shared), find("#mini"));
  find("#mini").hidden = !app.started;
  const sheet = document.querySelector<HTMLElement & { show(): void; close(): void }>(
    "#now cuttle-sheet",
  );
  if (sheet && open !== sheetOpen) {
    sheetOpen = open;
    if (open) sheet.show();
    else sheet.close();
  }
};

addEventListener("hashchange", follow);
wide.addEventListener("change", changed);
addEventListener("keydown", (event) => {
  const inMenu = event.composedPath().some((one) => (one as Element).localName === "cuttle-menu");
  if (event.key === "Escape" && nowOpen && wide.matches && !inMenu) closeNow();
});
addEventListener("pagehide", () => app.leaving());
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") app.leaving();
  else {
    changed();
    void app.checkLibrary();
  }
});
setInterval(() => void app.checkLibrary(), 10 * 60_000);
setInterval(() => void app.backups?.tick(), 60_000);

await app.open();
follow();
