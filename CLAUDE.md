# CLAUDE.md — yaab app (`stopsign002/yetanotherarmybuilder`)

yaab (yaab.thewheeliebois.com) is an offline-first Warhammer 40k 11th-edition
army builder. This repo is the **static frontend**, served by Caddy straight
from this working tree, plus the **game-data pipeline** (`pipeline/`). The
backend is the sibling repo `../api/` (read `../api/CLAUDE.md` before touching
anything under `/api/*`). How it all fits together: `README.md`.

## Before you touch anything

- **This tree is live.** Caddy serves `app/` from disk, so a saved file reaches
  users on their next reload. There is no staging copy.
- **Unattended agents write here.** The hourly bug fixer
  (`~/sites/base/bug-fixer.py`, :20 every hour) and the issue solver
  (`~/sites/base/issue-solver.sh`, 02:00 and 07:30 America/New_York) edit, commit
  and push this repo. Both skip a run when the tree is dirty, and both hold
  `~/sites/base/.yaab-tree.lock`. So: keep your edits short-lived, and take the
  lock **per commit**, never for the whole session:
  `flock ~/sites/base/.yaab-tree.lock git commit …`, then push.
  **Exception:** inside an issue-solver run whose prompt says the app-tree lock
  is "HELD BY THIS RUN", the wrapper already holds it, so `flock` would block
  forever — commit without it. (The bug fixer commits from its own process, so
  its agent never runs `git commit`.)
- **The site is login-gated.** A signed-out request gets a 302 to `/login`, so
  `browse.sh shot` shows only the sign-in page. Browser scripts must sign in
  with the fixture account (`claude_verify`): `set -a; . ~/sites/base/yaab-fixture.env; set +a`,
  forward `FIXTURE_USER FIXTURE_PASS` with `BROWSE_ENV`, and use `login(page)` /
  `boot()` from `scripts/verify/_lib.mjs`. It is a real account on the live
  database, so tag what a script creates and clean up by the tag.
  Gate details: `docs/AUTH-GATE.md`.
- **Game data is generated.** `data/dataset/` is gitignored and written only by
  `pipeline/yaab-data`. Never hand-edit it, and never add an override: there is
  no corrections layer. A wrong value is a source or `pipeline/` bug. Going live
  is a human `pipeline/yaab-data approve <id>`. The datasheets come from GW's
  own app data, which `pipeline/extract/` downloads and converts itself; points
  come from GW's MFM site. Contract: `docs/DATASET.md`.

## Rules you must not break

1. **Every user-visible change ships a changelog entry in the same commit.**
   Add `{ date, kind, title, description }` at the top of `entries:` in
   `js/data/changelog-data.js`, bump `version` and `lastUpdated`, run
   `node scripts/stamp-assets.mjs`, and stage `index.html`, `sw.js` and the
   changelog with the code. Skip only for refactors, internal-only behaviour,
   docs and tooling. A data approve is **not** a release: never bump the
   version for one (it would light the "What's new" dot for an unchanged
   changelog). Why the stamp matters: `docs/CACHING.md`.
2. **No bundler, framework, TypeScript or `import`/`export` in app code.**
   Plain `<script defer>` IIFEs attached to namespace globals. (`pipeline/` is
   Node, run in Docker; that is separate.)
3. **Hook-first.** A new feature is a new file under `js/app/` or `js/ui/` that
   registers through `App.hooks.*`, plus one `<script defer>` in `index.html`.
   Don't edit shared files (`events.js`, `detail.js`, the toolbar markup) to add
   a feature. How: `docs/UI.md`; hooks and load order: `docs/ARCHITECTURE.md`.
4. **Don't break these contracts:**
   - the unit shape the dataset files follow (`docs/DATASET.md` §1); every
     renderer reads it;
   - `Army.toJSON()` / `Army.fromJSON()`, including `createdAt` and
     `updatedAt` (dropping them breaks cross-device sync: every load looks
     newer than the cloud and clobbers other devices);
   - the `YAAB1:` export format (`js/storage.js`); bookmarked share URLs use it;
   - the namespaces `window.App`, `UI`, `Storage`, `Army`, `ArmyManager`,
     `BSData`, `WahapediaParser`, `YaabDB`, and `App.hooks` action shapes;
   - the try/catch around each hook call in `App.fire*`, so one broken module
     can't break the others;
   - API paths and shapes under `/api/*` (`../api/README.md`); the cards site
     calls some of them too.
5. **Service worker:** never cache `sw.js`, never add a navigation timeout,
   never go cache-first, never touch `/api/` or `/data/`, never add files to
   `SHELL`. The reasons and the rollback are in `docs/CACHING.md`.
6. **Never open issues or PRs on upstream sources** (40kdc-data, Game
   Datacards). The owner makes upstream contributions by hand. A data error is
   filed here, against `pipeline/`.

## Verifying a change

There is no CI. Verify on the live site with the headless browser:
`~/sites/base/browser/browse.sh run scripts/<check>.mjs <outdir>` (signed in,
see above). The checks and what each covers are listed in `README.md`; a CSS
move also needs the order proof in `docs/CSS.md`.

## Where things are documented

| Topic | Doc |
|---|---|
| Overview, running locally, deploying, the check scripts | `README.md` |
| File map, feature → module table, hooks, load order, themes | `docs/ARCHITECTURE.md` |
| Per-module exports and dependencies | `docs/MODULE-REFERENCE.md` |
| How to add a feature / toolbar action / CSS; testing checklist | `docs/UI.md` |
| Stylesheet tiers, tokens, breakpoints, proving a CSS change | `docs/CSS.md` |
| Every localStorage / sessionStorage / IndexedDB / Cache key | `docs/STORAGE.md` |
| Service worker, HTTP caching, `stamp-assets.mjs` | `docs/CACHING.md` |
| Game-data pipeline, sources, unit shape, daily job | `docs/DATASET.md` |
| Wargear option rules | `docs/WARGEAR-RULES.md` |
| Glossary popovers | `docs/GLOSSARY.md` |
| Login gate | `docs/AUTH-GATE.md` |
| Client auth, sync, admin panel | `docs/AUTH.md`, `docs/SYNC.md`, `docs/ADMIN_API.md` |
| Cards-mode image library, Tabletop Simulator export, Waha mode | `docs/CARDS_IMAGES_API.md`, `docs/TTS-EXPORT.md`, `docs/WAHA-MODE.md` |
| Decisions that were reversed, and why | `docs/DECISIONS.md` |

When you add, rename or delete a JS module, update its `docs/MODULE-REFERENCE.md`
entry and the `docs/ARCHITECTURE.md` file map in the same commit.
