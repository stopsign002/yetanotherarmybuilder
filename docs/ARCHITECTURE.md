# Architecture

How the frontend is put together: folders, data flow, boot sequence, module
conventions, hooks, the feature index, themes and script load order. Per-module
exports and dependencies are in `docs/MODULE-REFERENCE.md`; how to add things and
the testing checklist are in `docs/UI.md`.

Where related topics live:

| Topic | Doc |
|---|---|
| Game-data pipeline, sources, unit shape | `docs/DATASET.md` |
| Storage keys (IndexedDB, `localStorage`, Cache API) | `docs/STORAGE.md` |
| Service worker, HTTP caching, `?v=` stamping | `docs/CACHING.md` |
| CSS tiers, link order, tokens, breakpoints, proving a CSS change | `docs/CSS.md` |
| Accounts, login gate, cloud sync | `docs/AUTH.md`, `docs/AUTH-GATE.md`, `docs/SYNC.md` |

## Folders and key files

The app is a static site served straight from `app/`: no bundler, no framework,
no TypeScript for app code. Plain `<script defer>` tags in `index.html`, every
file an IIFE that attaches to a namespace global.

| Path | What it is |
|---|---|
| `index.html` | Single-page shell: top bar, three-pane layout, modal mounts, and the hardcoded `<script>` order. |
| `css/` | One file per component, linked in tiers by `index.html` (`docs/CSS.md`). `css/themes/` holds the interchangeable themes, never linked from `index.html`. |
| `js/db.js` | `YaabDB`, the IndexedDB wrapper (`docs/STORAGE.md`). |
| `js/storage.js`, `js/army.js` | `Storage` (the compact `YAAB1:` deflate-base64url export/import) and the `Army` + `ArmyManager` data model. |
| `js/gdc.js` | No-op `App.GDC` stub; nothing fetches or merges GDC data in the browser. |
| `js/data/` | `dataset-loader.js` (the live data source), `stratagems-data.js`, `changelog-data.js`. |
| `js/app/` | Bootstrap, state, events and feature modules; each attaches to `window.App`. |
| `js/ui/` | DOM-rendering modules; each attaches to `window.UI`. |
| `js/theme-boot.js` | The only non-`defer` script; applies the chosen theme before first paint and owns the registry `window.YAAB_THEMES`. |
| `js/vendor/` | `qrcode.min.js` and the self-hosted faces `fonts/cinzel-{400,600}.woff2`, `fonts/ebgaramond{,-italic}.woff2`. |
| `fonts/` | Faces a theme needs, as opposed to the app's own: `Archivo-100-900.woff2`, loaded by an `@font-face` inside `css/themes/brutalist.css`. `font-src` is `'self'`, so it is served from here. |
| `sw.js`, `sw-kill.js`, `manifest.json` | App-shell service worker, its emergency kill switch, the PWA manifest (`docs/CACHING.md`). |
| `login/` | The static sign-in page (`docs/AUTH-GATE.md`). |
| `pipeline/` | The v2 data pipeline: Node `.mjs` extractors run in Docker, `extract/mfm.py` and `extract/app-fetch.py` on the host, CLI `pipeline/yaab-data`. In git, hidden by Caddy under `/pipeline/*`. Contract: `docs/DATASET.md`. |
| `data/dataset/` | **Generated, gitignored, served.** `current/<factionId>.json` + `manifest.json`, `candidate/<id>/` (approve deletes those at or before the approved id), `previous/<ts>-<id>/` (last 5 approved; `rollback <n>` counts from the newest). Written only by `yaab-data`; never hand-edit. |
| `data/gdc/` | The frozen Game Datacards snapshot (data 995): `yaab-data build --source gdc` input and the app extraction's parity oracle (`docs/DATASET.md` §11); not used by the browser. |
| `scripts/` | `stamp-assets.mjs` (cache-bust stamper), `play-e2e.mjs`, `pwa-check.mjs`, `app-channel-scan.py` (GW app data-channel scan, `docs/DATASET.md` §11), and `scripts/verify/*` headless-browser checks and CSS tooling, all driven by `~/sites/base/browser/browse.sh run`. |
| `docs/` | These docs. |

## Data flow

Game data is a **generated dataset**, not code: `pipeline/` (GW's app data, extracted by us, and MFM primary,
a pinned 40kdc snapshot for wargear structure, allied rules and dispositions,
`pipeline/aliases.json` for name joins, no corrections layer) builds a candidate
daily; `yaab-data approve` swaps it into `data/dataset/current/`. The browser
fetches `manifest.json` plus one JSON file per faction
(`js/data/dataset-loader.js`), indexes them in `App.state`, renders through
`UI.*`, and writes user armies back to `localStorage` through the `Army` model.
Contract: `docs/DATASET.md`.

```
GW app dump + MFM site + pinned 40kdc + aliases.json   (offline, pipeline/yaab-data)
   │  build → validate → report → approve    (candidate/<id> → current/, last 5 in previous/)
   ▼
data/dataset/current/manifest.json + <factionId>.json   (Caddy no-cache; SW never touches /data/)
   │  BSData.loadAllFactions  (installed by js/data/dataset-loader.js; ?data=candidate:<id> previews)
   ▼
faction objects { factionName, units, armyRules, detachments, ... }
   │  per-faction callback → pushed into App.state.factions  (js/app/bsdata-load.js)
   ▼
App.rebuildAllUnits  (js/app/filters.js, bumps state.factionsVersion)
   │
   ▼
App.state.allUnits  (array of REFERENCES, no spread copies)
   │  UI.renderUnitRoster / UI.renderUnitDetail (js/ui/*)
   ▼
user interaction
   │  state.currentArmy.addUnit / setEnhancements / updateCount (js/army.js)
   │  ArmyManager.saveArmy
   ▼
localStorage `yaab_armies`
```

`window.BSData` and `window.WahapediaParser._internal.foldKey` are namespace names
kept so downstream renderers did not change: the loader installs
`BSData.loadAllFactions` and the `foldKey` stub that `js/app/attachments.js`
needs. `js/app/bsdata-load.js` is the boot path (`App.autoLoadFromBSData`) despite
its name.

## Startup sequence

1. `DOMContentLoaded` fires in `js/app/index.js`.
2. `UI.init(state)` (`js/ui/index.js`) stashes the state reference and starts the global tooltip.
3. `state.armyManager = new ArmyManager()` reads `yaab_armies`.
4. If armies exist, the one remembered in `yaab_current_army_id` becomes `state.currentArmy`, falling back to the most recently updated; otherwise `armyManager.newArmy()`.
5. `App.applyFactionColor(null)` resets the CSS accent variables.
6. `App.renderAll()` renders the (empty) faction filter, unit grid and army list.
7. `App.setupResizablePanels()` attaches the drag handles for the left and right panels.
8. `App.wireEvents()` attaches every direct and delegated listener in `js/app/events.js`.
9. `App.mountArmyToolbarActions()` renders the hook-registered toolbar buttons (see "Toolbar region routing").
10. `App.fireBootstrap(state)` runs every `App.hooks.bootstrap[]` entry.
11. `App.autoLoadFromBSData()` returns at once and starts the background load through `BSData.loadAllFactions`. The loader fetches the manifest and the faction files and calls the per-faction callback as each arrives: the faction is pushed into `state.factions`, then `App.rebuildAllUnits()`, `UI.updateFactionFilter()` and `App.scheduleRosterRender()` run. The render is coalesced to one animation frame (`js/app/render.js`), because the loader delivers many factions in quick succession. The dataset files are the only game-data network calls: no XML, no DOM parsing, no merge happens in the browser.
12. `js/app/topbar.js` (loaded after `app/index.js`) wires the top-bar brand, the Cmd/Ctrl+K search button, the Settings gear and the Help button.
13. `js/app/sw-register.js` registers `/sw.js` after `window.load` (`docs/CACHING.md`).

## Memory model

- **The dataset**: plain JSON faction files fetched from `data/dataset/current/` on every load. No XML, no `DOMParser`, no IndexedDB faction cache.
- **`App.state.factions`**: full faction objects. The single source of truth.
- **`App.state.allUnits`**: array of REFERENCES into `state.factions[].units`, not spread copies. `_factionName` is stamped in place. Rebuilt by `App.rebuildAllUnits` on every faction-loaded event. `state.factionsVersion` bumps on each rebuild and invalidates `js/ui/detail.js`'s Led-By cache.
- **Unit grid**: capped initial render (120 cards) plus scroll-append (80 more when within 400 px of the bottom, rAF-throttled), which keeps the DOM under about 200 `.unit-card` nodes. See `INITIAL_PAGE`, `APPEND_PAGE` and `SCROLL_APPEND_PX` in `js/ui/roster.js`.

## State and storage helpers

`js/app/state.js` defines the shared objects every module reads.

- **`App.state`**: `factions`, `allUnits`, `factionsVersion`, `currentArmy`, `armyManager`, `selectedUnit`, `factionFilter`, `selectedChapter`, `selectedDetachment(s)`, `detachmentFaction`, `selectedArmyEntryIndex`, `activeBuildTab`. `currentArmy` is an accessor: assigning it persists the army id to `yaab_current_army_id` and fires a `yaab:current-army` window event (`detail: { army, prev }`) when the object changes; `js/app/history.js` keys its undo stack on that event.
- **`App.store`**: the one wrapper for single-key `localStorage` access, used by about fourteen feature modules (`allies`, `changelog`, `custom-names`, `details-persist`, `favorites`, `kotc`, `legends-toggle`, `mode-shell`, `pwa-install`, `requisitions`, `reserves`, `settings-drawer`, `sync`, `state`). `get(key, fallback)` returns the parsed JSON value, or `fallback` for a missing key, corrupt JSON or blocked storage; `set(key, value)` stringifies; `getRaw`/`setRaw` read and write strings (used for `'1'`/`'0'` flags and plain ids); `remove(key)` deletes. Every write returns `true` or `false` and none throws, so private mode and quota errors cannot break a module. New code uses `App.store` instead of touching `localStorage` directly. The keys are in `docs/STORAGE.md`.
- **`App.FACTION_COLORS`, `App.applyFactionColor`**: the faction accent palette and the function that writes it onto `<html>` (see "Themes").
- **`App.CHAPTER_PARENTS`, `App.SM_CHAPTER_KEYWORDS`**: the 11 Space Marine chapters map to the generic Space Marines parent, so a chapter roster includes the parent's units; `App.getEffectiveFilter` (`js/app/filters.js`) does the merge.

## Module conventions

- **No build step for app code.** No `import`/`export`. Plain `<script src>` in `index.html`. Each file is an IIFE that attaches to `window.UI`, `window.App`, `window.YaabDB`, or one of the older globals (`Storage`, `Army`, `ArmyManager`, `BSData`, `WahapediaParser`). Do not introduce a bundler, framework or TypeScript for the app; the offline `pipeline/` build is separate (Node scripts that emit static JSON).
- **Hook-first.** A feature module registers through `App.hooks`; it does not edit shared files (`events.js`, `detail.js`, the `index.html` toolbar). The only code edit outside the new file is its `<script>` tag (plus the doc and changelog entries every module gets). Each hook call is wrapped in try/catch so one broken module cannot break the others; keep that pattern in `App.fireBootstrap`, `fireArmyChange` and `fireSelectionChange`.
- **No lazy loading.** Every feature module is a `<script defer>` in `index.html`.
- **Don't break the namespaces** (`window.App`, `UI`, `Storage`, `Army`, `ArmyManager`, `BSData`, `WahapediaParser`, `YaabDB`, `App.hooks`): other tabs and old bookmarks reload through them.
- **The renderer shape** (unit and faction objects, `docs/DATASET.md`) is the contract every renderer reads; do not change it casually.
- **Changelog rule:** every shippable change adds an entry to `js/data/changelog-data.js` (rule and checklist in `CLAUDE.md`).

## Major features

Grouped by user intent. One row per feature; the module path is the search target.

| Group | Feature | Module |
|---|---|---|
| Build | Faction → chapter → detachment selection | `js/app/selections.js`, `js/ui/faction-filter.js` |
| Build | Capped-render unit roster (search, role chips, fuzzy match) | `js/ui/roster.js` |
| Build | Unit detail panel (stats, weapons, abilities, Led By, enhancements) | `js/ui/detail.js`, `js/ui/datasheet-parts.js` |
| Build | Detachment multi-select picker | `js/app/detachment-picker.js` |
| Build | Wargear picker (structured 11e options, under Add-to-Army) | `js/app/wargear-picker.js` |
| Build | Leader/bodyguard attachment ("Led By") logic | `js/app/attachments.js` |
| Build | Space Marine chapter roster delineation (generic vs chapter split) | `js/app/sm-chapter-filter.js` |
| Build | Allied units on the host faction's roster | `pipeline/build.mjs` (rules from the pinned 40kdc `alliedRules`), `js/app/allies.js` |
| Build | Army Rules + Detachment Rule + Enhancements + Stratagems panel | `js/ui/faction-rules.js` |
| Build | Composition validation (Rule of Three, no Character, allegiance picks) | `js/app/validation.js` |
| Build | Effective keywords: printed + chapter + detachment / allegiance / warlord grants (`docs/CONDITIONAL-KEYWORDS.md`) | `js/app/effective-keywords.js` |
| Build | Allegiance picker (Mark of Chaos …) and Warlord toggle on an army entry | `js/ui/army-role.js`, `css/army-list.css` |
| Build | King of the Coliseum format box (600pt rules + live list checks) | `js/app/kotc.js` |
| Build | "Fits budget" roster filter chip | `js/app/fits-budget.js` |
| Build | Split a stacked army entry (`count > 1`) so each can take its own Leader | `js/app/split-entry.js`, `js/ui/army-list.js` |
| Build | Undo / redo (50-snapshot stack, Cmd/Ctrl+Z) | `js/app/history.js` |
| Build | Favorites (star units) + Recents chip row | `js/app/favorites.js` |
| Build | Auto-suggest army nickname from faction | `js/app/nickname.js` |
| Build | Cmd/Ctrl+K command palette + `?` keyboard help | `js/app/command-palette.js`, `js/app/keyboard.js` |
| Build | Comparator points filter in the search bar (`<=200`, `>=100`, `=150`) | `js/app/points-filter.js` |
| Build | Clear (×) button in the unit search box | `js/app/search-clear.js` |
| Build | Auto-save the current army on every mutation (debounced) | `js/app/autosave.js` |
| Build | Persist `<details>` open/closed state across reloads | `js/app/details-persist.js` |
| Modes | Build / Waha / Play / Cards container switcher | `js/app/mode-shell.js` |
| Modes | Build mode page (hero + rules pinboard tab + roster polish) | `js/ui/build-mode.js`, `css/build-mode.css` |
| Modes | Waha mode: look anything up with no army and no builder writes | `js/ui/waha-mode.js`, `css/waha-mode.css` (`docs/WAHA-MODE.md`) |
| Modes | Play mode: game-day reference (unit switcher, tabs, CP counter, destroyed toggle) | `js/ui/play-mode.js`, `css/play-mode.css` |
| Account & sync | Username/password auth | `js/app/auth.js`, `js/ui/auth-modal.js` |
| Account & sync | Top-bar account button | `js/ui/auth-button.js` |
| Account & sync | Cloud sync of armies + KV bag | `js/app/sync.js` |
| Account & sync | "You're signed out" strip | `js/app/signed-out-banner.js` |
| Account & sync | Admin panel (approve/revoke users, bug reports, image moderation) | `js/app/admin.js` |
| Account & sync | Admin-only pending-approval banner | `js/app/pending-approval-banner.js` |
| Print & Export | Cards mode: printable data-card designer (templates, presets, page-split) | `js/ui/cards-mode.js`, `css/cards-mode.css` |
| Print & Export | URL-shareable armies (`?a=YAAB1:...`) | `js/app/url-share.js` |
| Print & Export | QR share (mobile to mobile) | `js/app/qr-share.js` |
| Print & Export | YAAB1 string export/import (compact deflate) | `js/storage.js` |
| Print & Export | Send to Tabletop Simulator | `js/app/tts-export.js` (`docs/TTS-EXPORT.md`) |
| Print & Export | Top-bar Export dropdown (mirrors the panel-footer Export menu) | `js/ui/topbar-export.js` |
| Collection | Reserves: owned-units stockpile with quantity, default unit-pane view | `js/app/reserves.js` |
| Collection | Requisition Requests: wishlist of units with quantity | `js/app/requisitions.js` |
| Collection | Custom character/unit names (Reserves instances + per-army-entry names) | `js/app/custom-names.js` |
| Polish | Confetti / save pulse / scanline / animated crest | `js/ui/celebrations.js`, `js/ui/save-pulse.js`, `js/ui/scanline.js`, `js/ui/animated-crest.js` |
| Polish | Glossary: click a core ability or weapon keyword for its rule text (popover on desktop, bottom sheet on phone) | `js/ui/glossary.js`; styles in `css/detail-pane.css` and `css/mobile.css` (`docs/GLOSSARY.md`) |
| Polish | Faction flavor quotes on an empty army | `js/app/flavor.js` |
| Polish | Hero CTA + Cmd+K hint | `js/app/hero-state.js` |
| Polish | Legends-units toggle | `js/app/legends-toggle.js` |
| Polish | PWA install prompt + mobile tab bar | `js/app/pwa-install.js` |
| Polish | App-shell service worker (installable + offline) | `sw.js`, `js/app/sw-register.js` (`docs/CACHING.md`) |
| Polish | Bug-report modal (signed-in users post to `/api/bugs`; admin Reports tab marks fixed) | `js/app/bug-report.js` |
| Polish | "What's new" modal: versioned, dated, user-facing changelog | `js/app/changelog.js`, `js/data/changelog-data.js` |
| Polish | Settings / More drawer (Go, Army, Account incl. sign-out, Appearance themes, toggles, clear cached game data) | `js/app/settings-drawer.js` |
| Polish | Phone Back button: one press closes exactly one layer | `js/app/mobile-history.js` |
| Polish | Offline chip + pending-sync count in the top bar (hidden at 820px and below) | `js/ui/offline-pip.js` |
| Polish | Interchangeable themes (Appearance picker in the Settings drawer) | `js/theme-boot.js`, `js/app/themes.js`, `css/themes/` |
| Polish | Mobile chrome (sticky points pill, dynamic title, back arrow) | `js/app/mobile-shell.js` |
| Polish | Faction-themed audio stingers + particle bursts | `js/app/faction-fx.js` |
| Polish | FLIP-style add-to-army flight ghost + drag-to-reorder | `js/ui/flip-animations.js` |
| Polish | Original geometric faction glyphs (inline SVG) | `js/ui/faction-glyphs.js` |
| Polish | Role icon prefix on unit cards | `js/ui/role-icons.js` |
| Polish | Per-faction unit-card gradients (`faction-<slug>` class contributor) | `js/ui/unit-card-themes.js` |
| Polish | Click a pane header to expand it full-width (Army / Units / Details) | `js/app/expand-pane.js`, `css/expand-pane.css` |
| Plumbing | Cold-start splash and load progress | `js/ui/cold-start.js`, `js/ui/progress.js`, `css/cold-start.css` |
| Plumbing | One-time per-device migration of reserve/requisition ids from old GUIDs to slug ids; loads first | `js/app/id-migration.js` |
| Plumbing | Refresh army entries' embedded `unitData` snapshots against the current dataset | `js/app/entry-rehydrate.js` |
| Plumbing | Shared UI helpers: toast, tooltip, modals, dropdowns, `escapeHtml` and stat constants | `js/ui/toast.js`, `js/ui/tooltip.js`, `js/ui/modals.js`, `js/ui/dropdown.js`, `js/ui/helpers.js` |
| Plumbing | Render pipelines, event wiring, panel resize | `js/app/render.js`, `js/app/events.js`, `js/app/resize.js` |
| Plumbing | Top bar wiring | `js/app/topbar.js` |

`docs/MODULE-REFERENCE.md` has a `###` entry per JS module (data files under
`js/data/` and the vendored `qrcode.min.js` are excluded). Add an entry when
you add a module, and rename or remove it when you rename or delete one.

## Hook system (`App.hooks.*`)

Defined in `js/app/hooks.js`. Every hook is an array; a failure in one callback
is logged and swallowed so other modules keep firing. The "Used by" column lists
examples; `grep -rn "hooks.<name>" js` gives the current set.

| Hook | Fired | Callback signature | Notes |
|---|---|---|---|
| `bootstrap` | once, after `wireEvents` and `mountArmyToolbarActions` | `(state) => void` | Late init: open modal handles, register lazy DOM elements, prefetch JSON. Most feature modules use it. |
| `armyChange` | `App.fireArmyChange(kind, army?)`. **Only four kinds are ever fired:** `'render'` (top of `UI.renderArmyList`, so on every army-list re-render, which every mutation triggers), `'save'` and `'delete'` (`army.js`), `'rename'` (`events.js`). There is no `'add'`, `'remove'`, `'load'` or `'import'` kind: a consumer that needs to know *what* changed diffs the army itself, as `favorites.js` does. | `(army, kind) => void` | Used by history (snapshot), validation, autosave, save-pulse, celebrations, entry-rehydrate, kotc, faction-fx, mobile-shell, pwa-install, reserves, favorites and the mode pages. |
| `selectionChange` | after faction, chapter or detachment selection changes | `(state) => void` | Used by hero-state, scanline, kotc, faction-fx, mobile-shell, favorites, reserves, requisitions, custom-names and the mode pages. |
| `armyToolbarActions` | read at boot by `App.mountArmyToolbarActions`, and again by the Settings drawer's `clickToolbarBtn` fallback | n/a (data) | Action shape: `{ id, region?, section?, label, title?, ariaLabel?, className?, onClick }`. Only the regions under "Toolbar region routing" render anywhere. |
| `detailActions` | read by `js/ui/detail.js` when rendering the unit-detail header | n/a (data) | Action shape: `{ id, title, html, label?, onClick(unit) }`. Only the Star (favorites) button lives here. |
| `rosterFilters` | per unit during `UI.renderUnitRoster` filtering | `(unit) => boolean` | Returning `false` hides the unit. Used by legends-toggle, allies, sm-chapter-filter, fits-budget, favorites (filtered view), reserves and requisitions (the Units-pane view), and the roster itself. |
| `cardClassContributors` | per unit during card render | `(unit) => string \| null` | Adds class names to the `.unit-card`. Used by legends-toggle (`.unit-legends`), allies, custom-names, role-icons, unit-card-themes (`faction-<slug>`). |
| `armyEntryActions` | read by `js/ui/army-list.js` for every army-entry card | n/a (data) | Action shape: `{ id, className?, title, ariaLabel(entry)?, svg, visible(entry, index, army)?, onClick(entry, index, army, ev) }`. Icon buttons on an army-list row, left of the remove ×. The dispatcher resolves the entry by `entryId`, **not** by array index, so an action may splice `army.entries` safely. Used by `split-entry`. |
| `modeChange` | after `mode-shell.js` switches the visible top-level container (its local `fireHooks(mode)`; there is no `App.fireModeChange`). Also dispatches a `yaab:mode-change` DOM event on `document` with `detail.mode`. The array is created by `mode-shell.js` (and defensively by `fits-budget.js`), not `hooks.js`, so a module pushes with `if (!Array.isArray(App.hooks.modeChange)) App.hooks.modeChange = []` first | `(mode) => void`: **one argument, the new mode; there is no previous-mode argument** | Modes are `'build'`, `'cards'`, `'play'`, `'waha'`. Used by build-mode, cards-mode, play-mode and waha-mode (activate on entry), plus reserves, requisitions, pwa-install, topbar-export and fits-budget. |
| `paletteCommands` | read by `command-palette.js` each time Cmd/Ctrl+K opens | n/a (data, or `() => command[]`) | Command shape: `{ id, label, hint?, run() }`. Push an object, or a function for state-dependent items. `id` dedupes (first wins). Commands join the Actions group. Used by mode-shell (mode switches), waha-mode and play-mode. |

Which hook to use: `armyToolbarActions` for buttons, `armyChange` for "react when
the army mutates", `bootstrap` for late init, `rosterFilters` for "hide some
units", `cardClassContributors` for "tag units with a CSS class",
`paletteCommands` for a Cmd/Ctrl+K entry. "Why does X re-render twice?":
`armyChange` fires on every mutation; if your renderer is also called from a
button handler the hook refires it, so gate on `kind` or use `selectionChange`.

## Toolbar region routing

`App.mountArmyToolbarActions` (`js/app/index.js`) routes each
`armyToolbarActions` entry by `region`. Only three surfaces render:

| Region | DOM target | Rule |
|---|---|---|
| `icon` | `#toolbar-undo-redo` (bottom toolbar) | only ids in `BOTTOM_INLINE_ICON_IDS` (`yaab-btn-undo`, `yaab-btn-redo`) |
| `icon` | `#topbar-icons` (top-bar shelf) | only ids in `TOPBAR_SHELF_IDS`: `yaab-btn-auth`, `yaab-btn-bug-report`, `yaab-btn-changelog`, `btn-play-mode`, `btn-waha-mode` |
| `export-menu` | `#export-extras` (inside the bottom-toolbar Export menu) | every entry mounts |
| `primary`, `tools-menu`, `more-menu`, and any other `icon` id | nowhere | the action is registered but renders no button |

Actions that render nowhere are still reachable: the Settings drawer's
`clickToolbarBtn` falls back to calling the registered hook's `onClick`, and the
Cmd/Ctrl+K palette lists the modes and a few actions. `#tools-menu`,
`#more-menu`, `#toolbar-extras` and `#toolbar-icons` still exist in `index.html`
inside a hidden `.toolbar-compat-shelf`, empty, so a stray `getElementById` does
not crash. To add a top-bar icon, add its id to `TOPBAR_SHELF_IDS` and push an
`armyToolbarActions` entry with `region: 'icon'`.

## Mode pages

`js/app/mode-shell.js` owns the four top-level modes (`build`, `cards`, `play`,
`waha`), the `body[data-mode]` attribute (for CSS), and persistence in
`yaab_mode` (only `build` and `waha` are restored on launch). Each mode is a
`<section id="<mode>-mode" class="mode-page">` in `index.html` (hidden unless
active) that its `js/ui/*-mode.js` module fills (`build-mode`, `cards-mode`,
`play-mode`, `waha-mode`).
`App.prefersReducedMotion()` (OS media query or the in-app `body.reduce-motion`
toggle) lives in `mode-shell.js` for every JS animation to share. How to add a
mode is in `docs/UI.md`.

## Themes

Three interchangeable themes, chosen under **Appearance** in the Settings
drawer:

| id | Name | Stylesheet |
|---|---|---|
| `grimdark` | Grimdark, the original look | none |
| `brutalist` | Neo-Brutalist | `css/themes/brutalist.css` |
| `brutalist-dark` | Neo-Brutalist Dark | same file, `:root[data-yaab-theme="brutalist-dark"]` |

**The default theme loads nothing.** `grimdark` has no stylesheet and sets no
root attribute, so on a default install the whole feature costs one
`localStorage` read. Keep it that way: before changing anything here, shoot a
full-page screenshot of the default theme at desktop and phone width before and
after; any differing pixel is a regression.

Three pieces:

- **`js/theme-boot.js`**: the registry (`window.YAAB_THEMES`) plus `apply()`. It
  is the **only script on the page that is not `defer`** and must stay last in
  `<head>`: it appends the theme's `<link>`, which has to land after every other
  stylesheet to win on cascade order and has to be in the document before first
  paint. The CSP (`script-src 'self'`) is why it is a file and not an inline
  block. It borrows the `?v=` stamp off the `css/tokens.css` link, because
  `scripts/stamp-assets.mjs` only rewrites URLs literally present in
  `index.html` (`docs/CACHING.md`).
- **`js/app/themes.js`**: `App.Themes.{list,get,set,remapAccent}`. Switching is a
  live swap of that one `<link>` with no reload; because every theme is
  override-only, removing it restores the default completely. It also listens for
  `storage` on `yaab_theme`, which is how a cloud pull (`sync.js` fires a
  synthetic `storage` event per key it overwrites) repaints the app on a second
  device. `yaab_theme` is cloud-synced (`docs/STORAGE.md`).
- **`css/themes/brutalist.css`**: token overrides and component overrides, plus
  its own `@font-face` for Archivo (`fonts/`). A theme needs a **ground and a
  paper that differ** (it is a cream page with white sheets on it), otherwise
  nothing stands out and the offset shadows have no surface to fall on. A theme
  that asks for a weight the system fonts lack must **ship the face**, or the
  weight is synthesised.

### The accent is the faction colour

`App.FACTION_COLORS` is a palette of pastels at HSL lightness of about 78%,
chosen against the default theme's near-black panels. On a white ground they
vanish, and the hard offset shadow under a selected unit card, the loudest place
the faction colour appears in that style, becomes a pale smudge.

So a theme declares an `accentMode` (`null`, `'light'` or `'dark'`) and
`App.Themes.remapAccent` **re-lights the same faction hue** for that theme's
ground: same hue, different lightness and saturation, never a different colour.
`App.applyFactionColor` (`js/app/state.js`) calls it and takes the palette back
unchanged when the active theme declares `accentMode: null`, which the default
does, so its behaviour is byte-identical. Faction colours are written **inline**
on `<html>`, so they beat the `:root` values in any theme stylesheet; the values
in a theme's `:root` block only show before a faction is picked, and are kept in
step with the `MODES` table in `themes.js` so there is no flash.

### Writing another theme

Add an entry to `THEMES` in `js/theme-boot.js` and a stylesheet under
`css/themes/`. Three things will bite:

1. **Specificity, not order.** The theme link loads last, so an equal-specificity
   rule wins, but `css/detail-pane.css` qualifies much of the detail pane with
   `.unit-detail-content`, `css/unit-card.css` uses `.unit-card.faction-x:hover`,
   and `css/mobile.css` hides its phone chrome inside a media query. Mirror those
   selectors rather than reaching for `!important`. A `browse.sh run` script with
   a rule-tracing probe answers "why did my override lose" in one shot; guessing
   does not.
2. **Hardcoded pastels.** Many rules across `css/` set a text colour above about
   62% luminance for the dark default. Four surfaces (`cards-mode`, `admin`, the
   stratagems modal, `cold-start`) paint their own dark ground and are fine; the
   rest need an override. `brutalist.css` does it through 25 `--nb-*` semantic
   tokens rather than a literal per rule: copy that shape, and audit for HSL text
   colours above that luminance before shipping a light theme.
3. **"The default loads none of it" is not quite true.** `css/army-list.css`
   (always loaded) carries `:root[data-yaab-theme="brutalist…"]` selectors for the
   army-entry action buttons (the split-entry control). The cost is a few bytes of
   never-matching selectors on the default theme, but a theme-specific rule
   belongs in the theme file.

## Stylesheets

`index.html` links one stylesheet per file in six tiers (tokens, base, layout,
components, modes, responsive), then the theme last via `js/theme-boot.js`. The
`<link>` order is the cascade order: there is no `@layer`. The tier table, the
"a rule lives with the owner of its subject compound" rule, the specificity rule
and how to prove a CSS edit kept the cascade (`css-order-check.py`) are in
`docs/CSS.md`.

## Script load order

Order matters; rules:

- **`js/app/id-migration.js` first**: it rewrites stale reserve/requisition ids before anything reads them. Then `js/db.js` (so `YaabDB` exists), the `js/gdc.js` stub, and `js/data/dataset-loader.js`, which **defines** `window.BSData.loadAllFactions`.
- `js/storage.js` then `js/army.js`, then `js/app/attachments.js` (needed before `detail.js`).
- `js/ui/index.js` defines `UI.init`; the `ui/*` modules attach after it. `js/ui/helpers.js` then `js/ui/datasheet-parts.js` come before the detail, cards and mode modules that call `UI.ds.*`.
- `js/app/state.js` defines `App.state`, the colours and chapter maps; `js/app/themes.js` next, then `js/app/hooks.js`, which defines the hook arrays so feature modules can push. Then the account, filter, render and selection modules, `events.js` and `tts-export.js`.
- **The feature block** between `<!-- FEATURE-MODULES-START -->` and `<!-- FEATURE-MODULES-END -->` is re-orderable: those modules communicate only through `App.hooks` and the `window.UI` / `window.App` namespaces. One exception to remember: `custom-names.js` wraps `UI.renderUnitRoster` and `App.findUnit`, so it must load after the modules it wraps (see the comment in `index.html`).
- **`js/app/index.js` after the feature block**: it is the `DOMContentLoaded` bootstrap. `topbar.js`, `mode-shell.js`, `settings-drawer.js`, `mobile-history.js` and `sw-register.js` come after it because they are not needed during boot rendering. `mode-shell` creates `App.hooks.modeChange`, so earlier modules create the array defensively.
- **`js/theme-boot.js`** is the only non-`defer` script and sits last in `<head>`.

A new feature module is one more `<script defer>` inside the feature block. The
service worker needs no per-module registration (`docs/CACHING.md`).

## Things that look weird but are intentional

- **`App.CHAPTER_PARENTS` and the SM chapter logic.** Space Marine chapters ship as their own catalogues containing only chapter-specific units (Grey Hunters, Death Company); `App.getEffectiveFilter` merges the generic Space Marines roster into a chapter's roster through `App.CHAPTER_PARENTS`. `App.SM_CHAPTER_KEYWORDS` is the set of the 11 chapter keywords. Unit-organisation keywords such as Deathwing or Death Company always co-occur with their chapter keyword, so they need no entry.
- **Capped render, not windowed virtualization.** The unit grid uses `auto-fill, minmax(...)`, so the per-row card count depends on viewport width; fixed-row-height windowing would break responsive layout. Capped render trades a little DOM for simplicity.
- **Hook actions that render nowhere.** Most `armyToolbarActions` entries (`primary`, `tools-menu`, `more-menu`, un-shelved `icon` ids) have no DOM surface, because the Tools/More dropdowns and the Action Center no longer exist. That is why the Settings drawer and the palette call hook `onClick`s directly. Do not "fix" it by re-adding a dropdown without a design decision.
- **`history.js` snapshots** are debounced to 500 ms and capped at 50 (`DEBOUNCE_MS`, `MAX`); the redo stack clears on any non-undo mutation. The undo stack is keyed on the `yaab:current-army` event, so Ctrl+Z can never step into a different army or resurrect a deleted one.
- **`DB_VERSION` and stores.** Bumping `DB_VERSION` drops the `factions`, `gst` and `gdc` stores in `onupgradeneeded`; there are no partial migrations. No data or field change needs a bump, because the dataset is fetched fresh (`docs/STORAGE.md`).
- **`App.state.currentArmy` is an accessor**, so every one of the roughly fifteen assignment sites persists the open army id without knowing about it.
