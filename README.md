# yaab — Yet Another Army Builder (frontend)

An offline-first army builder for Warhammer 40,000 11th edition, live at
<https://yaab.thewheeliebois.com>. Build an army from any faction, check it
against the composition rules, look up any datasheet or rule (Waha mode), play
a game from it (Play mode), print data cards (Cards mode), and share it as a
`YAAB1:` string, URL or QR code. Armies live in `localStorage`; a yaab account
adds cloud sync across devices.

This repo is the static frontend and the game-data pipeline. The backend API is
[`stopsign002/yetanotherarmybuilder-api`](https://github.com/stopsign002/yetanotherarmybuilder-api),
checked out beside this one as `../api/`.

## How the pieces fit

```
browser ──► Caddy (yaab.thewheeliebois.com)
             ├─ /api/*            → yaab-api:3000 (prefix stripped)      ../api/
             ├─ /login, a few static assets → served without a session
             └─ everything else   → forward_auth GET /auth/me, then files from this tree
                                     (signed out → 302 /login)
```

- **No build step for app code.** `index.html` loads plain `<script defer>`
  IIFEs that attach to namespace globals (`window.App`, `window.UI`, ...);
  feature modules register through `App.hooks`. Structure: `docs/ARCHITECTURE.md`.
- **Game data** is one JSON file per faction under `data/dataset/current/`,
  built by `pipeline/` from GW's own app data (the database dump inside the
  Warhammer 40,000 app, which the pipeline downloads and extracts itself),
  GW's Munitorum Field Manual site, and a pinned 40kdc snapshot.
  `js/data/dataset-loader.js` fetches it on every load. The directory is
  gitignored and generated. Contract: `docs/DATASET.md`.
- **Accounts** are yaab's own (username + password + recovery code; an admin
  approves each registration). The whole site is behind the login gate:
  `docs/AUTH-GATE.md`, client side `docs/AUTH.md`, sync `docs/SYNC.md`.
- **Offline**: an app-shell service worker caches the code (never `/api/` or
  `/data/`). `docs/CACHING.md`.

## Running it locally

```
python3 -m http.server 8000      # from this directory, then open http://localhost:8000/
```

It cannot run from `file://` (the dataset is fetched over HTTP). A fresh clone
has no `data/dataset/`: copy one from the server, or build and approve one
locally with `pipeline/yaab-data build --app . && pipeline/yaab-data approve <id> --app .`.
The local server has no login gate and no API, so sign-in and sync won't work.

The app needs no `npm install`; vendored files under `js/vendor/` are
committed. `.gitignore` ignores `package.json` / `package-lock.json` at any
depth, so one added under `app/` would be silently left out of git.

## Deploying

- **Code:** Caddy serves this working tree directly, so a saved file is live.
  Commit and push to `main` (under the tree lock; see `CLAUDE.md`). For a
  user-visible change, the changelog entry and `node scripts/stamp-assets.mjs`
  are part of the change, not a follow-up.
- **Game data:** the daily job builds a candidate; a human reviews it with
  `?data=candidate:<id>` and runs `pipeline/yaab-data approve <id>`. That is the
  whole deploy (no stamp, no changelog bump). `pipeline/yaab-data rollback`
  undoes it. `docs/DATASET.md`.
- **Backend:** see `../api/README.md`.

## Checks

There is no CI. Run checks by hand against the live site in the server's
headless Chrome:

```
set -a; . ~/sites/base/yaab-fixture.env; set +a
BROWSE_ENV="FIXTURE_USER FIXTURE_PASS" ~/sites/base/browser/browse.sh run scripts/verify/interact.mjs /tmp/out
```

| Script | What it proves |
|---|---|
| `scripts/stamp-assets.mjs [--check]` | Re-stamps `?v=` on every asset URL in `index.html` and the cache name in `sw.js`; `--check` fails on a stale stamp (node, no browser) |
| `scripts/pwa-check.mjs` | Installability, one cache named after the live stamp, nothing under `/api` or `/data` cached, offline reload. **It does not sign in yet**, so on the gated site it tests the sign-in page (see `docs/CACHING.md`) |
| `scripts/play-e2e.mjs` | Play mode end to end |
| `scripts/verify/interact.mjs` | Functional click-through of the `docs/UI.md` testing checklist, asserting outcomes |
| `scripts/verify/verify-claims.mjs` | Re-tests ambiguous `interact.mjs` failures to rule out the test's fault |
| `scripts/verify/sweep.mjs` | Full-surface sweep per theme and width |
| `scripts/verify/widths.mjs` | Sweeps the viewport width range for layout breakage between the usual two widths |
| `scripts/verify/signedin.mjs` | Signed-in and admin flows. **Writes to the live database**: run it alone |
| `scripts/verify/split-entry.mjs`, `detachment-restore.mjs` | Split-entry button; detachments surviving a cloud pull that lands before the data |
| `scripts/verify/wargear-rules.mjs`, `wargear-rules-unit.mjs` | Wargear inventory UI; the warning engine in node against `data/dataset/current/` (`docs/WARGEAR-RULES.md` §5/§6) |
| `scripts/verify/conditional-keywords-ui.mjs`, `conditional-keywords.mjs` | Conditional keywords in the browser (marks, detachment Battleline, Warlord, Deathwing; `CANDIDATE=<id>` for a preview) and `App.effectiveKeywords` + YAAB1 round-trips in node (`docs/CONDITIONAL-KEYWORDS.md`) |
| `scripts/verify/tts-export.mjs` | Tabletop Simulator export, node only (`docs/TTS-EXPORT.md` §2) |
| `scripts/verify/ability-tags.mjs` | Knight Paladin shows `Paladin’s Duty (Bondsman)` and the Drukhari Archon `Hatred Eternal (Pain)`, at both widths and themes (`CANDIDATE=<id>`; `docs/DATASET.md` §1) |
| `scripts/verify/legends-chip.mjs` | The Units pane's Legends checkbox chip: shows the Cerastus Knights, survives `×` and a reload, saves the pref; both widths, every theme (`docs/UI.md` "Checkbox chips") |
| `scripts/verify/upgrade-enhancements.mjs` | Upgrade ("<UNIT> unit only") enhancements: Necron Skyshroud Spearhead's Recursive Reanimation is offered to Tomb Blades and refused to an Overlord, and two Tomb Blades units can both take it. **Writes** a throwaway army, deleted at the end. `VIEW=phone`, `THEME=` |
| `scripts/verify/empty-search.mjs` | The Units pane's empty state: a search matching nothing says "No units match" (not "Loading faction data…"), clearing it brings the cards back; both widths, two themes |
| `scripts/verify/weapons-and-load.mjs` | Datasheets whose GDC weapon arrays are empty (40kdc Legends rows) still list their `weapons`; Load army opened during the first cloud pull (reply held 4 s) lists the cloud armies once it lands; read-only (non-GET `/api` aborted), both widths, two themes |
| `scripts/verify/waha-legends.mjs` | Waha lists Legends datasheets with the Legends toggle off, each marked with the amber L (card, reader tag, recent row), at both widths in every theme (`docs/WAHA-MODE.md` invariant 5) |
| `scripts/verify/dataset-parity.mjs` | Live dataset vs a candidate, in the browser (`docs/DATASET.md` §9) |
| `scripts/app-channel-scan.py <package.xapk>` | Static scan of a GW app release for a runtime data channel (host python, no browser; `docs/DATASET.md` §11) |
| `scripts/verify/css-order-check.py`, `css-cascade.mjs`, `css-cascade-diff.mjs` | A CSS move changed nothing (`docs/CSS.md`) |
| `pipeline/yaab-data validate <id>` | Schema, invariants and parity of a data candidate |

Shared Playwright helpers (`login`, `boot`) are in `scripts/verify/_lib.mjs`.
Never use `page.waitForFunction` (the CSP blocks it); use `waitForSelector`.

## What else depends on this repo

- **cards.thewheeliebois.com** (`~/sites/sites/cards`) serves this repo's
  approved `data/dataset/` and ports some of its renderer code, so an approve or
  rollback reaches cards too. The daily data job runs cards' own check on every
  candidate, and cards' drift check (05:40 UTC) files issues when files it
  ported change here.
- **The bug fixer and issue solver** (`~/sites/base`) commit to this repo
  unattended; the bug fixer runs with this directory as its working directory,
  so it reads `CLAUDE.md`.
- **Backups**: `data/dataset/current` is backed up only by the media leg of
  `~/sites/base/backup.sh` (`MEDIA_GLOBS`); everything else is in git.

## Docs

`CLAUDE.md` is the short must-read; its table maps every topic to its doc in
`docs/`. Reversed decisions and why: `docs/DECISIONS.md`.
