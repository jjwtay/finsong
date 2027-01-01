# AGENTS.md

Finsong plays endless stations from a Jellyfin music library, as a static website. [PLAN.md](PLAN.md) has the scope, the facts that were checked, the milestones and the decisions. Read it first.

**Status:** milestone 0, the trial, has started. `trial/` has a page that tests how good the matches are and how long the index takes. It is throwaway code: nothing in it is a decision for the app.

**The look:** `draft/` is a clickable draft with made-up songs (`npm run draft`), and the maintainer likes its layout and colors. The app follows it, but not its code.

**Checks:** `npm test`, `npm run typecheck`, `npm run lint` and `npm run format:check`. After another model is chosen, `node trial/tests/make-check.ts` writes the known result that graphics cards are checked against.

## Working Rules

- **Ask Before What Cannot Be Taken Back:** Pushing, a pull request, merging into `main`, making the repository public, a release and publishing to npm need the approval of the maintainer, each time.
- **Do Not Open Decisions Again** that are in `PLAN.md` without a new fact. When one changes, update the plan.
- **Nothing Private in the Repository:** No addresses of servers, keys, names, or lists of someone's music, also not in commit messages. The history becomes public with the repository. Private notes go in `*.local.md`, which git ignores.
- **Keep Personal Details Out of Requests:** What asks a server sends a general name as its user agent, and never an email address or a name of a person.
- **No Code From AudioMuse-AI:** It has the AGPL, and this repository the MIT License.
