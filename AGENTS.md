# AGENTS.md

Finsong plays endless stations from a Jellyfin music library, as a static website. [PLAN.md](PLAN.md) has the scope, the facts that were checked, the milestones and the decisions. Read it first.

**Status:** the app is in `src/`, with the first version of stations (milestone 1). `src/core/` has what stations and karaoke share, `src/stations/` the index and the choice of songs, and `src/app/` the pages. `src/app/app.ts` does everything without knowing how it looks.

**From milestone 0:** `trial/` tested how good the matches are, and `phone/` if music goes on while a phone is locked. Both are throwaway code, and the app does not use them.

**The look:** `draft/` is a clickable draft with made-up songs (`npm run draft`), and the maintainer likes its layout and colors. The app follows it, but not its code.

**Checks:** `npm test`, `npm run typecheck`, `npm run lint`, `npm run format:check` and `npm run build`. After another model is chosen, `node trial/tests/make-check.ts` writes the known result that graphics cards are checked against, and `src/stations/check-vector.json` needs the same.

**The website:** a push to the branch `app` puts the app on GitHub Pages (`.github/workflows/pages.yml`), so each push there is also a release to everyone who uses it. Do not push to `trial` any more: its older workflow would put only the phone test there.

**The player must never be silent between songs,** or Android stops the page when the phone is locked. See "The player" in the plan before changing `src/core/player.ts`.

## Working Rules

- **Ask Before What Cannot Be Taken Back:** Pushing, a pull request, merging into `main`, making the repository public, a release and publishing to npm need the approval of the maintainer, each time.
- **Do Not Open Decisions Again** that are in `PLAN.md` without a new fact. When one changes, update the plan.
- **Nothing Private in the Repository:** No addresses of servers, keys, names, or lists of someone's music, also not in commit messages. The history becomes public with the repository. Private notes go in `*.local.md`, which git ignores.
- **Keep Personal Details Out of Requests:** What asks a server sends a general name as its user agent, and never an email address or a name of a person.
- **No Code From AudioMuse-AI:** It has the AGPL, and this repository the MIT License.
