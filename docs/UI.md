# UI: how to add X, and how to test

Per-file exports, dependencies and DOM ids are in `docs/MODULE-REFERENCE.md`. The file map, hook signatures, startup order and script load order are in `docs/ARCHITECTURE.md`. Storage keys are in `docs/STORAGE.md`, the service worker and cache-busting in `docs/CACHING.md`, CSS tiers and the rules for moving a rule in `docs/CSS.md`. This file holds the recipes, the two UI contracts that are not owned anywhere else (roster filter chips, the entry-reorder rule) and the testing checklist.

## How to add X

### A new feature module (the canonical pattern)

Create `js/app/<feature>.js`, or `js/ui/<feature>.js` if it owns DOM. An IIFE that:

1. Bails early if `App.hooks` is missing.
2. If it needs a button, pushes onto `App.hooks.armyToolbarActions` with `{ id, region, label, title, onClick }`. **Only some regions render a button** (see "A new toolbar action" below). A `primary` / `tools-menu` / `more-menu` action registers but shows nowhere, so for anything user-facing also add a palette command (`App.hooks.paletteCommands`) or a Settings-drawer row.
3. Optionally pushes onto `armyChange` / `selectionChange` / `bootstrap` / `rosterFilters` / `cardClassContributors`.
4. Owns its own modal markup, created on first open. Do not add markup to `index.html`.
5. Owns its own localStorage key (`yaab_<feature>`) and adds it to `docs/STORAGE.md`.

Then add the `<script defer>` to `index.html` between the `FEATURE-MODULES-START` / `FEATURE-MODULES-END` markers (`?v=` stamped like its neighbours; `scripts/stamp-assets.mjs` keeps the stamp). Nothing to do for the service worker (`docs/CACHING.md`). Add a `docs/MODULE-REFERENCE.md` entry, a row in the `docs/ARCHITECTURE.md` file map, and a `js/data/changelog-data.js` entry.

### A stat or field in the unit detail

Edit `UI.renderUnitDetail` in `js/ui/detail.js`. If the field is data-derived, add it to the unit object built in `pipeline/build.mjs` and to the shape in `docs/DATASET.md` §1. No `DB_VERSION` bump: the app caches no factions.

### Faction data or unit fields

Edit `pipeline/build.mjs` and run the pipeline (`docs/DATASET.md`, `app/CLAUDE.md`). Never hand-edit `data/dataset/`.

### A modal

Create the markup in JS (your module's IIFE, on first open). Wire `Escape` either through the global handler in `events.js` or your own. Show and hide with `removeAttribute('hidden')` / `setAttribute('hidden','')`.

### A dropdown menu item

The Tools ▾ / More ▾ menus no longer exist. The one dropdown that takes hook items is the bottom-toolbar **Export ▾**: push onto `App.hooks.armyToolbarActions` with `region: 'export-menu'` and the mount routine builds a `role="menuitem"` button into `#export-extras`. Every other region (`tools-menu`, `more-menu`, `primary`) renders nothing.

### A toolbar action (inline)

Two inline surfaces exist, both allow-listed in `js/app/index.js`. Push with `region: 'icon'` and add the id to `TOPBAR_SHELF_IDS` for the top-bar shelf (today: auth, bug-report, changelog, Play, Waha), or to `BOTTOM_INLINE_ICON_IDS` for the bottom toolbar's icon row (undo/redo). An `icon` action whose id is in neither set is dropped. The top bar is hidden at ≤820px, so anything phone users need must also be in the tab bar (`pwa-install.js`) or the More drawer (`settings-drawer.js`).

### A CSS-only tweak

Follow `docs/CSS.md` (which file owns the rule, the tier order, proving the change with `css-order-check.py`). Phone-only rules go in `css/mobile.css`.

### A service-worker-cached asset

Nothing to do: the worker is stale-while-revalidate, so any same-origin GET is cached on first use. Do not add paths to `SHELL` in `sw.js`. `/api/` and `/data/` are never cached. Reasoning and the four rules: `docs/CACHING.md`.

### A virtual-parent faction grouping

Edit `App.VIRTUAL_PARENTS` in `js/app/state.js`. Shape: `{ name, baseChapter }`. `buildChaptersMap` populates `chaptersMap` / `chapterFactions` / `virtualBase` for every catalogue named `<name> - ...`.

### A faction colour

Edit `App.FACTION_COLORS` in `js/app/state.js`. The key is the full faction name or the last segment after `" - "`; the value is `[accent, hover, dark, rgb-triplet-string]`. `applyFactionColor` computes the auto-contrast `--accent-on`.

### A top-level mode

`js/app/mode-shell.js` is the container switcher: `index.html` holds one sibling `<section class="mode-page">` per mode, and mode-shell shows exactly one and stamps `<body data-mode>`. To add a mode: add the id to `VALID` in `mode-shell.js` (and to `RESUMABLE` if reopening should land in it; today only Build and Waha are resumable), add its `<section>` to `index.html`, create the module, and build its content on first activation from an `App.hooks.modeChange` callback (`(mode) => void`; create the array defensively, because `mode-shell.js` loads after the mode modules). Give it a `paletteCommands` entry and a Settings-drawer row so it is reachable on phones. Existing modes:

| Mode | Module | Notes |
|---|---|---|
| `build` | `js/ui/build-mode.js` | default; the 3-pane builder plus hero and Rules pinboard tab |
| `cards` | `js/ui/cards-mode.js` | printable data cards; reached from Export ▾ → Data cards…, the drawer and the palette |
| `play` | `js/ui/play-mode.js` | game-day reference; topbar Play button |
| `waha` | `js/ui/waha-mode.js` | lookup with no army; contract `docs/WAHA-MODE.md`; topbar Waha button |

## Entry-reorder rule

`state.selectedArmyEntryIndex` is an index into `army.entries`, and the wargear picker caches the same index in a module-local that only `mount()` refreshes. **Anything that splices `army.entries` (reorder, split, remove, insert) must keep the selection on the same entry:**

1. Before the splice, hold the selected entry **object** (`army.entries[state.selectedArmyEntryIndex]`).
2. After it, set `state.selectedArmyEntryIndex = army.entries.indexOf(selected)` (and `null` if that is `-1` or nothing was selected).
3. Re-render the army list, then re-render the detail pane (`UI.renderUnitDetail(entry.unitData, App.getActiveEnhancements(), entry.enhancements)`) so the picker re-mounts against the new index. Without that, the next stepper nudge writes the open pane's loadout onto a different unit, then saves and syncs it.

The patterns to copy are the drag-to-reorder drop in `js/ui/flip-animations.js` and the split in `js/app/split-entry.js`; the remove handler in `js/app/events.js` shows the simpler decrement-the-index case. Hook actions get the entry resolved by `entryId`, not by index, so an `armyEntryActions` handler may splice safely as long as it follows the three steps.

## Roster filter chips

`#roster-filter-chips` is created once by `js/ui/roster.js` (`ensureChipBar`), which owns the six keyword chips (Battleline … Psyker) and the trailing `×` clear button. **Feature modules add their own chips by injecting into that bar** rather than extending `UI.roles`. `favorites.js` (★ Favorites, ⟲ Recents), `allies.js` (Ally), `fits-budget.js` (Fits budget) and `legends-toggle.js` (Legends) are the precedents:

- Wait for the bar with a `MutationObserver` on `#panel-center`, disconnect once injected, and re-check on `modeChange` (roster.js builds the bar on first render, so it does not exist at bootstrap).
- Insert **before** `.filter-chips-clear` so `×` stays last.
- Class `filter-chip <your-own-class>`, so the base styling is inherited.
- Register ONE predicate on `App.hooks.rosterFilters`, tagged with a marker property and deduped (`filter(fn => !fn._isYours)`) before pushing.
- Call `App.renderUnitRosterWithContext()` after any state change.

**The shared `×` clear button.** roster.js's clear handler strips `.active` / `.excluded` off every `.filter-chip` in the bar but only knows its own `chipState`. Two hooks, created lazily (not in `hooks.js`; whichever module loads first wins), let a feature chip take part:

```js
if (!Array.isArray(App.hooks.chipClearers)) App.hooks.chipClearers = [];
if (!Array.isArray(App.hooks.chipActive))   App.hooks.chipActive   = [];
```

- `App.hooks.chipClearers` — `Array<() => void>`. The `×` handler clears its own state, calls every entry (try/catch each), re-renders the roster **once**, then calls `syncClearVisibility()`. A clearer resets its module's own flag(s) and must not re-render itself.
- `App.hooks.chipActive` — `Array<() => boolean>`. `×` is shown when roster.js's `chipState` is non-empty **or** any predicate here returns true.
- `UI.syncChipClearVisibility()` is exported by roster.js (flat `UI.*`, no sub-namespace). **Your chip's click handler must call it** right after toggling.

A new chip therefore needs: a clearer that zeroes its flag(s), a predicate that reports whether it is active, and a `UI.syncChipClearVisibility()` call at the end of its own click handler. See `favorites.js` (`clearFavRecentChip` / `registerChipHooks`) or `allies.js` (`clearAllyChip`).

**Checkbox chips.** `fits-budget.js` is the precedent for a chip that is a real `<label class="filter-chip filter-chip-check"><input type="checkbox">…</label>`: same bar, same hooks, same `×`; its clearer also unchecks the input. `legends-toggle.js`'s Legends chip is the one exception to `×`: it is the persisted `yaab_show_legends` pref (the same switch as the Settings drawer row), so `×` leaves it ticked, its clearer only restores the `.active` class `×` stripped, and it registers no `chipActive` predicate.

### The Ally chip

Owned by `js/app/allies.js`, not roster.js: it filters on `unit._allyOf` (stamped on a per-host clone by `pipeline/build.mjs`, so the allied units are already inside each host faction file), not on `unit.keywords`, and it has to cooperate with that module's `yaab_show_allies` toggle (default OFF; the Settings drawer row is the user-facing switch).

Three states, cycling on click like the keyword chips:

| state | class | meaning |
|---|---|---|
| off (default) | none | no ally filtering; the toggle decides |
| include | `.active` | show only allied units |
| exclude | `.excluded` | hide allied units |

The chip starts off on every load and is deliberately not persisted; the persistent control is the toggle. One predicate keeps the two controls from contradicting each other:

```
isAlly = !!(unit && unit._allyOf)
chip === 'include'  ->  return isAlly          // chip wins over the toggle
chip === 'exclude'  ->  return !isAlly
otherwise           ->  return showAllies || !isAlly
```

The include branch must override `showAllies`: asking for only allies while the toggle hides them would otherwise render an empty roster, which reads as a bug. The chip is labelled `Ally`, has class `ally-chip`, and its `aria-pressed` is `'true'` only in the include state. Cards carry `.unit-card-ally`. Any colour comes from existing tokens (`docs/CSS.md`), never a hard-coded hex.

## Wargear picker

The picker (`js/app/wargear-picker.js`) is documented where its rules are: `docs/WARGEAR-RULES.md` §5 (inventory, warnings, storage, points) and §6 (per-model-type blocks). Verify it with `scripts/verify/wargear-rules.mjs`.

## Testing checklist

The site sits behind the login gate, so run it signed in (fixture login: `README.md`, "Checks"). `scripts/verify/interact.mjs` automates most of this and asserts outcomes; this list is the manual version.

1. Load the site and wait for the boot splash / progress bar to finish. Factions are fetched from `data/dataset/current/` on every load; there is no cached copy, so expect a few seconds.
2. Pick a faction: the accent colour switches, and the chapter sub-dropdown appears for Imperium - Adeptus Astartes.
3. Pick a detachment: the Detachment Rule and Enhancements appear.
4. Click a unit card: the right panel shows stats, weapons (keyword tooltips), abilities, Led By, Wargear, Keywords and Enhancements.
5. Set quantity and squad option, then Add to Army: a toast confirms and the left-panel points update.
6. Check an enhancement: points update and Save pulses.
7. Save, reopen the Load modal: the army is listed with the correct points.
8. Export → copy the `YAAB1:` string → New → Import → paste: every selection restores.
9. Cmd/Ctrl+Z and Cmd/Ctrl+Shift+Z: state mutates correctly.
10. Cmd/Ctrl+K opens the palette; type `waha` → Enter opens Waha mode (the YAAB logo returns to Build).
11. Drag an army entry to reorder it while another is selected: the Details pane still shows the selected unit (entry-reorder rule above).
12. Resize the browser: the panel drag handles still work and the unit grid reflows; at ≤820px the tab bar replaces the panels.
13. Offline (DevTools → network off) and reload: the app shell loads from the service worker cache, but no game data does (`/data/` is never cached), so factions fail with an error toast. Saved armies in localStorage are still listed.
