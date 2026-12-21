# Module Reference

Per-file deep dive for every JavaScript module in the repo. Each entry lists:

- **Purpose** — one-line summary.
- **Exports** — what the module attaches to a global (`window.App`, `window.UI`, `window.App.hooks`, etc.).
- **Depends on** — globals the module reads from at call time.
- **Storage** — every `localStorage` / `sessionStorage` / `IndexedDB` key the module owns or reads.
- **DOM** — element ids / classes the module owns or queries.
- **Notes** — gotchas, timing, browser quirks.

Where the neighbouring topics live (not restated here):
- `docs/ARCHITECTURE.md` — file map, major features, data flow, startup, hooks, script load order, themes.
- `docs/STORAGE.md` — every localStorage / sessionStorage / IndexedDB / Cache API key.
- `docs/CACHING.md` — service worker rules, HTTP caching, `?v=` cache-busting.
- `docs/CSS.md` — stylesheet tiers, link order, tokens, breakpoints.
- `docs/UI.md` — how to add X, the testing checklist, the entry-reorder rule.
- `docs/DATASET.md` — the data pipeline and the faction-file shape every renderer consumes.
- `docs/AUTH.md`, `docs/SYNC.md` — client auth and sync; `docs/ADMIN_API.md`, `docs/CARDS_IMAGES_API.md` — server contracts.

---

## Top-level (`js/`)

### `js/db.js`
- **Purpose:** `YaabDB` IndexedDB wrapper. Only the user card-back image store is live; the `factions` / `gst` / `gdc` stores are created but nothing writes them.
- **Exports:** `window.YaabDB = { getFaction, putFaction, getAllFactions, clearFactions, getGst, putGst, clearGst, getGdc, putGdc, clearGdc, images: { LIMIT, list, count, add, remove, get } }`.
- **Depends on:** native IndexedDB only.
- **Storage:** IDB database `yaab`, version `DB_VERSION`. Stores: `factions`, `gst`, `gdc`, `cardBackImages`.
- **DOM:** none.
- **Notes:** `DB_VERSION` is `37`. The loader fetches the dataset on every load and caches no factions, so a data or field change needs no bump. A version bump runs `onupgradeneeded`, which deletes the parsed-data stores; partial migrations are not supported. **The card-back image store is USER DATA and persists across `onupgradeneeded`** (never include it in the parsed-shape drop). The image library is capped at 30 per owner.

### `js/data/dataset-loader.js`
- **Purpose:** **Live data source.** Reads `?data=candidate:<id>` (else `current`), fetches `data/dataset/<which>/manifest.json`, then every faction file in parallel, and installs `window.BSData.loadAllFactions()` resolving to the faction array in the shape `docs/DATASET.md` §1 defines. Also derives the `window.DC.abilityText` / `DC.abilities.get` glossary shim from the dataset (`ui/glossary.js` reads it).
- **Exports:** `window.BSData = { loadAllFactions, fetchFileList, fetchFile, clearCache, clearFactionCache }` (`fetchFileList` / `fetchFile` / `clearCache` are inert stubs; `clearFactionCache` clears the IDB `factions` store), `window.DC`, `window.YAAB_DATASET` (the loaded manifest, for debugging). Defines the `window.WahapediaParser._internal.foldKey` name-fold that `attachments.js` calls.
- **Depends on:** `App.state`, `UI.*` re-renders, `fetch`.
- **Storage:** none (no faction cache).
- **DOM:** none directly.
- **Notes:** Does no mapping, patching or overlaying: the dataset files are already in renderer shape (`docs/DATASET.md` §1, §7), and whatever they say is what the renderers get. Runtime-only derivations (points filters, chapter filtering) live in the app modules; allied units are already cloned into each host faction file at build time. Starts fetching at script-execution time so the network overlaps the other deferred scripts. A failed manifest rejects `loadAllFactions` and `bsdata-load.js` toasts it. Data is served `no-cache` from `/data/dataset/*` and never touched by the service worker (`docs/CACHING.md`), so an approve is visible on the next load.

### `js/gdc.js`
- **Purpose:** Inert stub. `App.GDC` holds four no-op functions (`loadAll`, `mergeIntoFactions`, `mergeUnitDataIntoFactions`, `mergeUnitAbilitiesFromGdc`). GDC data arrives pre-merged in the dataset files and nothing in `js/` calls `App.GDC`; the script tag is still in `index.html`. Game data is built offline by `pipeline/` (`docs/DATASET.md`).
- **Exports:** `App.GDC` (no-ops).
- **Depends on:** nothing.
- **Storage:** none.
- **DOM:** none.

### `js/storage.js`
- **Purpose:** Saved-armies localStorage layer + compact `YAAB1:` deflate-base64url export/import.
- **Exports:** `window.Storage = { saveFactionData, loadFactionData, addFaction, removeFaction, exportArmyToString, importArmyFromString, exportArmyToText, exportArmyToCSV }`.
- **Depends on:** `Army`, native `CompressionStream`, `localStorage`.
- **Storage:** `localStorage.yaab_armies` (Array of `Army.toJSON()`), legacy `yaab_factions` (kept for back-compat, unused on read path).
- **DOM:** none.
- **Notes:** `YAAB1:` v2 export format is contract — bookmarked share URLs depend on it. Don't break. Entry tuple slots: `[unitId, count, selectedPts, enhPairs, [entryId, parentId|0], wargearTriples, customName, loadoutPairs, allegiance]`; a slot (and so every earlier one) is written only when some entry in the army uses it or a later one, so an army without them encodes byte-identically to older codes. Top-level `fd` (Force Disposition id) and `w` (the warlord, as an index into `e`) are omitted when unset. Old clients ignore slots and keys they do not destructure.

### `js/army.js`
- **Purpose:** Data model. `Army` (units + selections) + `ArmyManager` (CRUD over `localStorage.yaab_armies`).
- **Exports:** `window.Army`, `window.ArmyManager`.
- **Depends on:** `Storage.saveFactionData` / `loadFactionData`.
- **Storage:** `localStorage.yaab_armies` (via Storage layer).
- **DOM:** none.
- **Notes:** Entries may carry `allegiance` (the chosen allegiance option name: `setAllegiance`, part of `addUnit`'s stacking key) and the army `warlordEntryId` (`setWarlord`, cleared by `removeEntry`); both are `undefined` when unset so they drop out of `toJSON` and older armies serialise byte-identically (`docs/CONDITIONAL-KEYWORDS.md`). `toJSON()` MUST include `createdAt` and `updatedAt`. The constructor MUST accept them. Every `fromJSON` path that drops the timestamps breaks cross-device sync (every load looks "newer" → uploads stale → clobbers other devices). See `docs/SYNC.md`.

---

## App modules (`js/app/`)

### `js/app/state.js`
- **Purpose:** Central state object + faction colour palette + `applyFactionColor`.
- **Exports:** `App.state`, `App.VIRTUAL_PARENTS`, `App.FACTION_COLORS`, `App.DEFAULT_ACCENT`, `App.applyFactionColor`.
- **Depends on:** none (must load early).
- **Storage:** none directly.
- **DOM:** sets CSS custom properties on `<html>` (`--accent`, `--accent-hover`, `--accent-rgb`, etc.). `VIRTUAL_PARENTS` is a single-entry list (Adeptus Astartes) that synthesises a parent faction in the dropdown from the chapter catalogues.
- **Notes:** `applyFactionColor(null)` resets to default. Auto-contrast for `--accent-on` is computed.

### `js/app/hooks.js`
- **Purpose:** Extension registry so feature modules don't need to edit shared files.
- **Exports:** `App.hooks = { bootstrap, armyChange, selectionChange, detailActions, armyToolbarActions, rosterFilters, cardClassContributors, armyEntryActions, paletteCommands }`. `App.fireBootstrap`, `App.fireArmyChange(kind, army?)`, `App.fireSelectionChange`. `modeChange` is created by `mode-shell.js` (it fires it through its own local `fireHooks(mode)`; there is no `App.fireModeChange`), and `chipClearers` / `chipActive` are created lazily by whichever chip module loads first (`docs/UI.md`, "Roster filter chips").
- **Depends on:** none.
- **Storage:** none.
- **DOM:** none.
- **Notes:** The fire functions catch and `console.warn` per entry, so one broken hook does not stop the others. `armyChange` callbacks are `(army, kind) => void`; the only kinds ever fired are `render` (top of `UI.renderArmyList`, so every mutation triggers it), `save` and `delete` (`army.js`) and `rename` (`events.js`). A consumer that needs to know what changed diffs the army itself. `rosterFilters` are AND-ed. Signatures for every hook: `docs/ARCHITECTURE.md`.

### `js/app/index.js`
- **Purpose:** `DOMContentLoaded` bootstrap. Init UI, restore army, kick off load, mount toolbar actions.
- **Exports:** `App.mountArmyToolbarActions` (toolbar region routing).
- **Depends on:** `UI.init`, `App.state`, `ArmyManager`, `App.renderAll`, `App.setupResizablePanels`, `App.wireEvents`, `App.fireBootstrap`, `App.autoLoadFromBSData`.
- **Storage:** reads `localStorage.yaab_armies` via `ArmyManager`.
- **DOM:** wires `#topbar-icons`, `#toolbar-extras`, `#tools-menu`, `#more-menu`, `#export-extras`.
- **Notes:** The army whose id is in `yaab_current_army_id` becomes `currentArmy` at boot (falling back to the newest `updatedAt`). `TOPBAR_SHELF_IDS` allow-list for the top-bar shelf: auth, bug-report, changelog, Play, Waha. `BOTTOM_INLINE_ICON_IDS`: undo / redo. Actions in no allow-listed region render nowhere (the Tools/More dropdowns and the Action Center were removed).

### `js/app/filters.js`
- **Purpose:** Faction/chapter resolution + `rebuildAllUnits` (by reference, not copy).
- **Exports:** `App.rebuildAllUnits`, `App.buildChaptersMap`, `App.getVirtualParentOf`, `App.getEffectiveFilter`, `App.findUnit`, `App.getCurrentFaction`, `App.getDetachmentFaction`.
- **Depends on:** `App.state`, `App.VIRTUAL_PARENTS`.
- **Storage:** none.
- **DOM:** none.
- **Notes:** `rebuildAllUnits` stamps `_factionName` directly on parser units + pushes refs (NOT copies). Bumps `state.factionsVersion` — used by `ui/detail.js` to invalidate Led-By cache. Space marine chapters inherit detachments from generic Adeptus Astartes.

### `js/app/render.js`
- **Purpose:** Top-level render pipelines that combine filter + UI calls.
- **Exports:** `App.renderAll`, `App.renderUnitRosterWithContext`.
- **Depends on:** `UI.renderUnitRoster`, `UI.renderArmyList`, `UI.updateFactionFilter`, `UI.updateFactionRules`, `App.getEffectiveFilter`.
- **Storage:** none.
- **DOM:** indirect via UI.* calls.
- **Notes:** `renderUnitRosterWithContext` is the canonical re-renderer used by every roster filter / chip toggle / search input.

### `js/app/bsdata-load.js`
- **Purpose:** Kicks off `BSData.loadAllFactions` + applies imported selections after restore.
- **Exports:** `App.autoLoadFromBSData`.
- **Depends on:** `BSData`, `App.state`, `App.rebuildAllUnits`, `App.buildChaptersMap`, `App.renderUnitRosterWithContext`, `App.applyImportedSelections`, `UI.setLoadProgress`, `UI.updateFactionFilter`.
- **Storage:** none.
- **DOM:** none.
- **Notes:** Calls `applyImportedSelections` per-faction-loaded so the user sees their selection sync the moment its data lands; final safety pass after load completes.

### `js/app/entry-rehydrate.js`
- **Purpose:** Per-entry refresh of `unitData` snapshots on every `armyChange`, plus repair of stale `selectedPts`.
- **Exports:** `App.rehydrateEntryUnitData` (returns the number of entries repriced). Registers `App.hooks.armyChange`.
- **Depends on:** `App.state`, `App.findUnit` / `App.state.allUnits` (fresh datasheets), `UI.renderArmyList`.
- **Storage:** none directly (mutates the in-memory army; `autosave.js` persists).
- **DOM:** none (may trigger one `UI.renderArmyList` when a price changed).
- **Notes:** The only rehydration module. It keeps the currently-edited army's entries current so a months-old add-time copy doesn't survive across data refreshes. Swapping `unitData` alone does NOT fix points: the billed cost lives on the entry as `selectedPts`, copied at add-time. When that value matches no squad option on the fresh datasheet, the entry is repriced for the SAME squad size (identified from `squadLabel`, else the pre-refresh snapshot, else a single-option datasheet) — never a different size, and never when a `yaab_points_overrides` entry exists for that unit. Re-entrancy-guarded so it can redraw from inside a `'render'` hook.

### `js/app/id-migration.js`
- **Purpose:** One-time, per-device migration of stale Reserves / Requisitions unit-ids from retired BattleScribe GUIDs to current slug ids.
- **Exports:** none (runs on load).
- **Depends on:** `App.state.allUnits`, reserves/requisitions storage.
- **Storage:** `localStorage.yaab_reserves`, `yaab_requisitions`; sentinel `yaab_idmig_v` (records the completed migration version so it runs once).
- **DOM:** none.
- **Notes:** Reserves/Requisitions store only bare `{unitId: qty}` (no `unitData` snapshot), so the army rehydration path didn't cover them. Matches old GUIDs to current slug ids by unit name.

### `js/app/selections.js`
- **Purpose:** Chapter sub-dropdown + detachment dropdown population + import sync.
- **Exports:** `App.updateChapterDropdown`, `App.applyImportedSelections`.
- **Depends on:** `App.state`, `App.getCurrentFaction`, `App.getDetachmentFaction`.
- **Storage:** none.
- **DOM:** `#army-chapter-group`, `#army-chapter-select`, `#army-detachment-select`.
- **Notes:** Chapter dropdown only visible when faction is a `VIRTUAL_PARENT`. Changes cascade — selecting a faction wipes chapter & detachment.

### `js/app/detachment-picker.js`
- **Purpose:** The "Detachments" box — multi-select detachment picker (replaced the single-select dropdown).
- **Exports:** `App.renderDetachmentPicker`, `App.toggleDetachment`, `App.setSelectedDetachments`, `App.getAvailableDetachments`, `App.getActiveEnhancements` (also proxies `App.getCurrentFaction` / `getDetachmentFaction`), and the enhancement-limit helpers `App.upgradeTarget` (an enhancement's "<TARGET> unit only" clause → TARGET, or null for a Character enhancement; strips the dataset's `**` bold, accepts slash alternatives and a leading "Friendly"; `ui/detail.js` matches TARGET against the unit), `App.isUpgradeEnhancement`, `App.enhancementTakenBy`. Registers `App.hooks.bootstrap`.
- **Depends on:** `App.state`, `UI.updateFactionRules`, `UI.renderDetachmentDetail`.
- **Storage:** none (selection lives in `App.state`, persisted with the army).
- **DOM:** `#detachments-body`, `#detachments-total`.
- **Notes:** Lists every detachment available to the army with its 40kdc `detachment_points`. Selected detachments' rules / enhancements / stratagems render as a UNION in the Army Rules box (`ui/faction-rules.js`); their enhancements feed `App.getActiveEnhancements` for character assignment.

### `js/app/sm-chapter-filter.js`
- **Purpose:** Space Marine chapter roster delineation.
- **Exports:** none — registers an `App.hooks.rosterFilters` predicate.
- **Depends on:** `App.state`, `App.CHAPTER_PARENTS`, `App.getEffectiveFilter`.
- **Storage:** none.
- **DOM:** none.
- **Notes:** In 40kdc 11e ALL Space Marine units live under one faction (`Imperium - Adeptus Astartes - Space Marines`); the individual chapter factions ship zero units, and `CHAPTER_PARENTS` maps each chapter → that SM parent so selecting a chapter surfaces the parent's ENTIRE roster. This filter narrows it back to generic-codex units + the selected chapter's own units.

### `js/app/resize.js`
- **Purpose:** Drag-to-resize handles for left/right panel widths.
- **Exports:** `App.setupResizablePanels`.
- **Depends on:** none.
- **Storage:** none (widths are not persisted; reset on reload).
- **DOM:** `#resize-left`, `#resize-right`, sets `--col-left` / `--col-right` on `<html>`.
- **Notes:** Adds `is-resizing` class to `#app-main` during drag so `expand-pane.css`'s `transition` rule can be suppressed (otherwise the transition lags every drag pixel into a 420ms tween). See `js/app/expand-pane.js`.

### `js/app/events.js`
- **Purpose:** All event listeners (toolbar, dropdowns, unit grid, modals, faction/detachment dropdowns).
- **Exports:** `App.wireEvents`.
- **Depends on:** `App.state`, `App.findUnit`, `App.renderUnitRosterWithContext`, `App.applyFactionColor`, `App.updateChapterDropdown`, `App.applyImportedSelections`, `Storage.*`, every `UI.show*Modal` / `UI.render*`, `UI.toast`.
- **Storage:** none directly (delegates to Army/Storage/Sync).
- **DOM:** delegates from `#unit-grid`, `#army-entry-list`, `#unit-detail-panel`, `#army-rules-section`, `#saved-army-list`. Direct on `#search-input`, `#army-name-input`, `#points-limit-input`, `#army-faction-select`, `#army-chapter-select`, `#army-detachment-select`, every `#btn-*`, `#modal-*-close`.
- **Notes:** Double-click on a unit card adds 1× silently. On Load, races a 2s pull (the one already in flight, via `App.Sync.inFlightPull()`, else a new `pullAll()`) so cloud-synced armies show up before the modal renders, and re-renders the still-open list when a slower pull lands.

### `js/app/topbar.js`
- **Purpose:** Wires the top app bar: the brand (click returns to Build), the ⌘K search button, the Settings gear and the Help (?) button. The mode tabs row exists in markup but is hidden by CSS (`.topbar-modes { display:none !important }`).
- **Exports:** none (event-listener IIFE).
- **Depends on:** `App.state`, `App.hooks`, `App.Auth`, `UI.toast`, `App.Admin`.
- **Storage:** none.
- **DOM:** `#topbar`, `#topbar-mode-*`, `#topbar-icons`, `#topbar-settings`, `#topbar-help`.
- **Notes:** Auth status drives account dropdown visibility; admin link gated by `App.Auth.isAdmin()`.

### `js/app/sw-register.js`
- **Purpose:** Registers the app-shell service worker (`/sw.js`) after `window.load`.
- **Exports:** none.
- **Depends on:** `navigator.serviceWorker`.
- **Storage:** none directly (`sw.js` owns the `yaab-shell-<token>` Cache API entry).
- **DOM:** none.
- **Notes:** Loaded last in `index.html` and deferred to `load` so it doesn't compete with the ~190 boot requests. Fire-and-forget: the catch is silent and non-fatal, because without a worker the app behaves exactly as before, just with more round trips and no install prompt. `updateViaCache: 'none'` is **not optional** — it keeps `/sw.js` out of the HTTP cache on update checks, which is what makes `sw-kill.js` reachable. **Never version this URL** (`/sw.js?v=…`): a changed script URL creates a second registration instead of updating the first. `stamp-assets.mjs`'s regex only matches `src=`/`href=` attributes, so it can't reach the string — keep it that way. The four worker rules and the rollback are in `docs/CACHING.md`.

### `js/app/keyboard.js`
- **Purpose:** Global keyboard shortcuts.
- **Exports:** none.
- **Depends on:** `App.state`, `UI.toast`.
- **Storage:** none.
- **DOM:** queries `.unit-card` / `.unit-card.selected`.
- **Notes:** `/` focuses `#search-input`. ↑↓ move selection in visible cards. Enter opens. `a` adds to army. `?` shows help toast. Cmd/Ctrl+Z / Cmd+Shift+Z owned by `history.js`. Blocks input/textarea/select/contentEditable targets.

### `js/app/command-palette.js`
- **Purpose:** Cmd/Ctrl+K fuzzy command palette + `?` keyboard-help overlay.
- **Exports:** `App.openCommandPalette`, `App.closeCommandPalette`, `App.openKeyboardHelp`, `App.closeKeyboardHelp`.
- **Depends on:** `App.state`, `App.hooks`, `UI.toast`, `CSS.escape`.
- **Storage:** none.
- **DOM:** `cmdp-*` classes (backdrop, input, list, footer, help modal).
- **Notes:** Results capped to 40, grouped (Actions, Factions, Detachments, Units). Tab cycles groups. Empty query suppresses the units flood. Help overlay stacks on top of palette (palette closes first on Escape). Feature modules add commands via `App.hooks.paletteCommands` (`{ id, label, hint?, run() }` or a function returning them), resolved at open time — never by editing this file. Picking a unit switches to Build mode first, since the Details pane lives there.

### `js/app/effective-keywords.js`
- **Purpose:** The one way to get an army entry's keywords: printed `keywords` + the army chapter's `chapterKeywords` + the `conditionalKeywords` whose detachment / allegiance / warlord condition the army meets (`docs/CONDITIONAL-KEYWORDS.md`).
- **Exports:** `App.effectiveKeywords(entryOrUnit, army?)` (a NEW array each call, cached per entry/unit + selection; `army` defaults to the current army; a bare unit gets no allegiance grants), `App.hasEffectiveKeyword(entryOrUnit, kw, army?)`, `App.entryAllegiance(entry, army?)` → `{ al, active, option } | null`, `App.isWarlord(entry, army?)`, `App.allegianceWarnings(army)`.
- **Depends on:** `App.state` (`currentArmy`, `selectedDetachments`, `selectedChapter`, `factionFilter`). Never mutates `entry.unitData`.
- **Storage:** none (reads `entry.allegiance`, `army.warlordEntryId`, `army.detachmentNames`).
- **DOM:** none.
- **Consumed by:** `validation.js`, `kotc.js`, `ui/detail.js` (keyword chips, enhancement eligibility), `ui/cards-mode.js` (keyword footer), `tts-export.js`, `ui/roster.js` (keyword chips), `ui/army-role.js`.

### `js/app/validation.js`
- **Purpose:** Advisory 11e composition checks (Rule of Three, enhancements, a Character, allied points, unpicked mandatory allegiance and allegiance-group limits).
- **Exports:** Validation checker + warnings UI.
- **Depends on:** `App.state`, `App.hooks` (`armyChange`, `selectionChange`: detachments change keywords), `App.effectiveKeywords`, `App.allegianceWarnings`.
- **Storage:** none.
- **DOM:** `validation-*` classes.
- **Notes:** Non-blocking. Warnings appear in left panel as a list.

### `js/app/kotc.js`
- **Purpose:** "King of the Coliseum" box under Army setup — explains the 600pt format's restrictions and checks the army against them live.
- **Exports:** `App.KOTC` (`isEnabled`, `setEnabled`, `evaluate(army)`, `render`, `POINTS`).
- **Depends on:** `App.state` (`currentArmy`, `selectedDetachments`), `App.hooks` (`bootstrap`, `armyChange`, `selectionChange`), `App.getAvailableDetachments`, `UI.renderArmyList`, `UI.escapeHtml`.
- **Storage:** `yaab_kotc_enabled` (localStorage, `'1'`/`'0'`). Open/closed state via `details-persist.js`.
- **DOM:** `#kotc-section` / `#kotc-summary` badge `#kotc-status` / `#kotc-body`, `css/kotc.css`.
- **Notes:** Eight checks — 600 pts, exactly one detachment, a warlord, 2 Infantry units (warlord excluded), no Epic Heroes, nothing above T9, at most one T9 unit, Battleline ×2 / everything else ×1. Advisory only, like `validation.js` — nothing is blocked. Keywords are each entry's effective keywords (`App.effectiveKeywords`), so a detachment's Battleline counts for the copy cap. The warlord/Infantry checks do not read the army's chosen warlord (`army.warlordEntryId`); they assume the arrangement most favourable to the player (a non-Infantry Character carries the warlord role if one exists). Rules render in a neutral state until the checkbox is ticked and the army has units. Detachment toggles reach it through `selectionChange`.

### `js/app/history.js`
- **Purpose:** Undo/redo snapshot stack driven by `armyChange`.
- **Exports:** Toolbar buttons (undo/redo).
- **Depends on:** `App.state`, `App.hooks`, `Army.fromJSON`, `UI.renderArmyList`, `UI.toast`.
- **Storage:** none (in-memory stacks).
- **DOM:** `#yaab-btn-undo`, `#yaab-btn-redo`.
- **Notes:** Snapshots debounced 500ms (replaces top of stack within window). Capped at 50. Redo stack clears on any non-undo mutation. Suppress flag prevents recursion on restore. Cmd/Ctrl+Z + Cmd/Ctrl+Shift+Z (only when not typing).

### `js/app/url-share.js`
- **Purpose:** `?a=YAAB1:...` encode/decode + Share Link button.
- **Exports:** Toolbar action button.
- **Depends on:** `App.state`, `Storage.exportArmyToString` / `importArmyFromString`, `UI.toast`, `navigator.clipboard`.
- **Storage:** none.
- **DOM:** `modal-url-share`.
- **Notes:** Shared URL can be very long (deflate may not save much for tiny armies). Receiver decodes via the URL handler in `events.js`.

### `js/app/qr-share.js`
- **Purpose:** QR code for the current share URL (mobile-to-mobile).
- **Exports:** Toolbar action button.
- **Depends on:** `js/vendor/qrcode.min.js`, `App.state`, `Storage.exportArmyToString`.
- **Storage:** none.
- **DOM:** `modal-qr-share`.
- **Notes:** Vendor lib is `defer`-loaded.

### `js/app/tts-export.js`
- **Purpose:** Export ▾ → Send to Tabletop Simulator. Turns the current army into a Rosterizer `.regiztry` (one-entry STORED zip around the registry JSON Yellowscribe's `rosterizerParser.js` reads), posts it to `POST /api/export/tts` (yaab-api forwards to yellowscribe.link, which sends no CORS headers) and shows the 8-character code for the Yellowscribe v2 TTS mod.
- **Exports:** `App.TtsExport.{buildRegistry(army, {unitsById?, factionName?}), buildZip(obj, name?), send(army), open(army)}`. `buildRegistry` is pure (no DOM, no fetch).
- **Depends on:** entry `unitData` (`gdcComposition`, `gdcLoadout`, `wargearProfile.{modelsBySize, defaultsBySize, options}`, `weapons`, `modelStats`, `abilities`, `wargearAbilities`), `UI.toast`; the click handler for `#btn-export-tts` is in `events.js`, mirrored by `topbar-export.js`, the Settings drawer and the command palette.
- **Storage:** none.
- **DOM:** `modal-tts` (states `#tts-sending` / `#tts-result` / `#tts-failed`, buttons `#btn-tts-copy` / `#btn-tts-download` / `#btn-tts-done`).
- **Notes:** Contract `docs/TTS-EXPORT.md`. Loadout → models: model types from `modelsBySize` (else composition count lines), defaults from "… is equipped with:" lines (else `defaultsBySize`, else every weapon), picker swaps applied per copy to the constrained model type (unconstrained: the most numerous type), preferring models that still carry the replaced item and are untouched; a split group is named "<type> w/ <gained>". Names that match no weapon row become Wargear abilities on the model. Verify with `scripts/verify/tts-export.mjs` (node, posts to Yellowscribe's parser; `PARSED=` re-asserts a saved response).

### `js/app/pwa-install.js`
- **Purpose:** `beforeinstallprompt` handler + iOS manual-install sheet (Safari never fires that event) + mobile tab-bar wiring.
- **Exports:** `App.pwaInstall` (click handler), `App.pwaInstallAvailable()` (true when the button would actually do something — captured `beforeinstallprompt` OR `isIOS()`, and not standalone/dismissed), `App.setMobilePanel(panelName)`.
- **Depends on:** `window.beforeinstallprompt`/`appinstalled`, `App.hooks.bootstrap`/`armyChange`.
- **Storage:** `localStorage.yaab_pwa_dismissed` (install-button dismissal — set by `appinstalled`, a declined Android prompt, or the iOS sheet's "Got it"), `localStorage.yaab_mobile_panel` (last-active mobile tab).
- **DOM:** Builds and appends to `document.body` itself (never via `index.html` or the `armyToolbarActions` render pipeline): `#yaab-btn-install` (floating install button, `.btn.btn-accent.yaab-install-fab`) and, lazily, `#ios-install-backdrop` > `#ios-install-sheet` (`role="dialog"`, `aria-modal`, three-step `<ol>` with an inline-SVG Share glyph, closed by Escape/backdrop-click/`#ios-install-not-now` or dismissed by `#ios-install-close`). Also `.mobile-tabbar` buttons.
- **Notes:** `isIOS()` = `/iPad|iPhone|iPod/` UA test or `MacIntel` + `maxTouchPoints > 1` (iPadOS 13+). On iOS, clicking the button with no captured prompt opens the sheet instead of no-op'ing (issue #60). Escape handling is bound only while the sheet is open. Mobile tab bar has 5 tabs: Army / Units / Details / Waha / More. The Waha tab (`data-mode="waha"`) calls `App.setMode('waha')`; panel tabs tapped from Waha switch to Build first; `syncActiveTab` also runs from `App.hooks.modeChange`.

### `js/app/auth.js`
- **Purpose:** User session state + auth API calls.
- **Exports:** `App.Auth = { onChange, getCurrentUser, isSignedIn, primeFromHint, init, isAdmin, register, login, logout, recover, changePassword, handleSessionExpired }`.
- **Depends on:** `/api/auth/*` endpoints, `localStorage.yaab_auth_session_hint`.
- **Storage:** `localStorage.yaab_auth_session_hint` (cosmetic only — cookie is source of truth).
- **DOM:** none.
- **Notes:** `init()` primes from hint then calls `/me` to verify. 401 mid-session calls `handleSessionExpired` which surfaces a re-login modal. See `docs/AUTH.md`.

### `js/app/admin.js`
- **Purpose:** Server-backed admin panel (account approvals, image moderation, bug-report review).
- **Exports:** `App.Admin = { open, close, isAdmin }`.
- **Depends on:** `App.Auth`, `UI.escapeHtml`, `UI.toast`, `/api/admin/*` endpoints.
- **Storage:** none.
- **DOM:** `yaab-admin-modal`, `admin-*` classes.
- **Notes:** Server enforces admin gating; client gating is cosmetic. Each tab fetches separately. See `docs/ADMIN_API.md`.

### `js/app/sync.js`
- **Purpose:** Offline-first cloud sync (armies + KV bag).
- **Exports:** `App.Sync = { pullAll, inFlightPull, pushAll, isEnabled, isOnline, ... }`.
- **Depends on:** `App.state`, `App.Auth`, `ArmyManager`, `/api/sync/*` endpoints.
- **Storage:** `localStorage.yaab_sync_queue`, `yaab_sync_known`, `yaab_sync_state_at`.
- **DOM:** `yaab-sync-banner`.
- **Notes:** LWW (last-write-wins) by `updatedAt`. Queue coalesced on enqueue. Cleared on sign-out. See `docs/SYNC.md`.

### `js/app/pending-approval-banner.js`
- **Purpose:** Banner shown when signed-in user is pending admin approval; surfaces recovery code.
- **Exports:** none (side-effect).
- **Depends on:** `App.Auth`, `App.hooks`.
- **Storage:** none.
- **DOM:** `yaab-pending-approval-banner`.
- **Notes:** Recovery code only shown once per session — back-up nag.

### `js/app/signed-out-banner.js`
- **Purpose:** Strip shown when a session that the device thought was live turns out to be expired, so a browser can't silently run signed out.
- **Exports:** none (side-effect — registers `App.hooks.bootstrap`).
- **Depends on:** `App.Auth.onChange((user, meta) => …)` (`meta.reason === 'expired'`), `UI.showAuthModal`, `App.hooks`; styles in `css/auth.css`.
- **Storage:** `sessionStorage.yaab_signed_out_banner` (`'1'` once dismissed; per tab).
- **DOM:** `#signed-out-banner` (fixed; publishes `--sob-h`, adds `body.has-signed-out-banner`); sets a dot on `.mobile-tabbar [data-badge="more"]`.
- **Notes:** Not shown for a deliberate sign-out or for anonymous visitors. Removed as soon as a user signs in.

### `js/app/autosave.js`
- **Purpose:** Auto-persist current army on any mutation.
- **Exports:** none (side-effect — registers `armyChange`).
- **Depends on:** `App.state`, `App.hooks.armyChange`, `ArmyManager.saveArmy`.
- **Storage:** writes via `ArmyManager` to `localStorage.yaab_armies`.
- **DOM:** none.
- **Notes:** Debounced 500ms. Skips placeholder name "New Army". Skips `kind: 'save' | 'delete'` to avoid recursion. Flushes on `beforeunload` / `visibilitychange`.

### `js/app/details-persist.js`
- **Purpose:** Remember which `<details>` boxes are open across reloads.
- **Exports:** none.
- **Depends on:** `App.hooks.bootstrap`, `localStorage`.
- **Storage:** `localStorage.yaab_details_state` (`{ id: boolean }`).
- **DOM:** `#army-setup-section`, `#army-rules-collapsible`.
- **Notes:** `expand-pane.js` may transiently flip `army-rules-collapsible` open while the army pane is expanded; it tags the element with `data-expand-pane-auto-opened` so its prior state can be restored. `details-persist` writes happen on toggle event, so the auto-open won't pollute the saved state if the user collapses the pane normally.

### `js/app/expand-pane.js`
- **Purpose:** Click panel header to expand it full-width; click again or Escape to restore.
- **Exports:** `App.PaneExpand = { expand, collapse, toggle, isExpanded }`.
- **Depends on:** DOM queries only.
- **Storage:** none.
- **DOM:** `#panel-left`, `#panel-center`, `#panel-right`, `#app-main`. Injects `.panel-expand-btn` SVG buttons. Adds `pane-expanded-{left|center|right}` to `#app-main` + `panel-expanded` to the active panel + `pane-is-expanded` to `<body>`.
- **Notes:** Auto-opens `#army-rules-collapsible` while the Army pane is expanded (tags with `data-expand-pane-auto-opened` to restore on collapse). Modal Escape doesn't conflict (early return when a `.modal-backdrop:not([hidden])` exists). Mobile (`max-width: 820px`): button is hidden.

### `js/app/flavor.js`
- **Purpose:** Faction flavor quotes on empty army + save toast.
- **Exports:** none.
- **Depends on:** `App.state`, `App.hooks`, `UI.toast`.
- **Storage:** none.
- **DOM:** `#army-list-empty`, `flavor-quote` class.
- **Notes:** Save toast fires 450ms after save click to not collide with the actual save toast.

### `js/app/nickname.js`
- **Purpose:** Auto-suggested army nickname (placeholder text in the name input).
- **Exports:** none.
- **Depends on:** `App.state`, `App.hooks.selectionChange`.
- **Storage:** none.
- **DOM:** `#army-name-input`.
- **Notes:** Sets `placeholder` only — never overwrites a user's value.

### `js/app/hero-state.js`
- **Purpose:** Empty-army hero CTA (shown in the army list while it is empty) + the Cmd+K / Ctrl K hint badge on the search box.
- **Exports:** none (registers `App.hooks.bootstrap` and `selectionChange`).
- **Depends on:** `App.state`, `App.hooks`, `UI.escapeHtml`; the CTA focuses `#army-faction-select` or opens the Load modal.
- **Storage:** none.
- **DOM:** `#yaab-hero-cta`, `.yaab-search-wrap`, `.yaab-kbd-hint`.
- **Notes:** Wraps `#search-input` in `.yaab-search-wrap` so the Cmd+K badge can be absolutely positioned. The wrap's `width: 100%` is essential — `expand-pane.css` relies on it as a flex item.

### `js/app/search-clear.js`
- **Purpose:** Adds a "×" clear button to the unit-search box.
- **Exports:** none. Registers `App.hooks.bootstrap`.
- **Depends on:** `#search-input`, the `.yaab-search-wrap` from `hero-state.js` (wraps the input itself in `.search-input-wrap` if that wrap is absent).
- **Storage:** none.
- **DOM:** `#search-input`; injects the clear button + optional wrap.
- **Notes:** On click empties + refocuses the field and dispatches an `input` event so the roster re-renders through the normal `events.js` path.

### `js/app/legends-toggle.js`
- **Purpose:** Show/hide `[Legends]` units + corner badge.
- **Exports:** Toolbar action (registered, never mounted: not in `TOPBAR_SHELF_IDS`; the Settings drawer calls its `onClick`) + the Units-pane "Legends" checkbox chip + `rosterFilters` predicate + `cardClassContributors` (`.unit-card-legends`).
- **Depends on:** `App.hooks` (`chipClearers`, `modeChange`), `App.renderUnitRosterWithContext`.
- **Storage:** `localStorage.yaab_show_legends` (`'1'` / `'0'`).
- **DOM:** `#roster-filter-chips .legends-chip`.
- **Notes:** The chip is the pref, not a filter: `×` leaves it alone (its clearer only restores `.active`) and it is not in `chipActive`. Detail panel gets a "LEGENDS — casual play" tag via MutationObserver on render.

### `js/app/allies.js`
- **Purpose:** Surface 11e allied units (Daemonic Pact, Imperial Agents, Brood Brothers…) on their HOST faction's roster: ALLY badge, visibility toggle, detail-panel tag, and an "Ally" roster-filter chip.
- **Exports:** `App.allyTagText(unit)`, `App.allyTagTitle(unit)`; toolbar button + a single combined `rosterFilters` predicate + `cardClassContributors` (`.unit-card-ally`).
- **Depends on:** `App.hooks`, `App.state.factions` (reads `faction.alliedRules`), `App.renderUnitRosterWithContext`, `#roster-filter-chips` (injected by `js/ui/roster.js`'s `ensureChipBar`).
- **Storage:** `localStorage.yaab_show_allies` (`'1'` / `'0'`, **defaults off**; a stored `'1'` still wins). The chip's own state is **not** persisted — it always starts off (`null`) on load; see `docs/UI.md` "Roster filter chips".
- **DOM:** `#yaab-btn-allies`, `.unit-card-ally`, `.detail-ally-tag`, `.ally-chip` (in `#roster-filter-chips`, before `.filter-chips-clear`).
- **Notes:** Presentation only — the units themselves are attached at build time by `pipeline/build.mjs` (from the pinned 40kdc `alliedRules`), which stamps `_allyOf` / `_allyLabel` / `_allySourceFaction` / `_allyRuleIds` / `_allyDetachments` on a per-host row. Like the Legends toggle it defaults OFF (owner's call: allied clones crowd every host roster). The detail tag is emitted inline by `js/ui/detail.js`, not via MutationObserver. The "Ally" chip mirrors `favorites.js`'s injection pattern (MutationObserver on `#panel-center`, inject once, disconnect) but cycles through 3 states like roster.js's own keyword chips (off → include `.active` → exclude `.excluded` → off) rather than a plain boolean; it also listens on the bar's `.filter-chips-clear` button to reset its own state, since that button only resets DOM classes and has no idea the chip's JS state variable exists. The one `rosterFilters` predicate combines the chip and the toolbar toggle so they can't contradict each other — chip `include` always wins over the toggle.

### `js/app/wargear-picker.js`
- **Purpose:** Wargear picker in the unit details pane (configure-then-add).
- **Exports:** `App.WargearPicker` (incl. `takeSelections()`).
- **Depends on:** `unit.wargearProfile` (built by `pipeline/build.mjs` from the pinned 40kdc options / budgets / composition tiers and MFM item costs), `App.state`, `events.js` (Add-to-Army).
- **Storage:** none — the pending config is in-memory and snapshotted onto the new entry on add.
- **DOM:** renders under the Add-to-Army box; `#detail-squad-select`.
- **Notes:** Renders only for units with a structured `wargearProfile`. Holds a pending config for the currently-viewed unit; Add-to-Army (`events.js`) calls `App.WargearPicker.takeSelections()` to snapshot it onto the entry.

### `js/app/attachments.js`
- **Purpose:** Leader / bodyguard attachment rule logic.
- **Exports:** `App.Attachments` (incl. `canAttach(source, target)`).
- **Depends on:** `WahapediaParser._internal.foldKey` (stubbed by `dataset-loader.js`), `App.state`.
- **Storage:** none.
- **DOM:** none.
- **Notes:** Single source of truth for BOTH the right-panel "Led By" badge (`ui/detail.js`) and the drag-to-attach drop-target highlight (`ui/flip-animations.js`). Soft enforcement — validators block on `canAttach`, drag-and-drop just colours the outline.

### `js/app/favorites.js`
- **Purpose:** Star/unstar units; Favorites + Recents chips on roster.
- **Exports:** Roster chips + detail-panel star button (dynamic html getter).
- **Depends on:** `App.state`, `App.hooks`, `UI.*`.
- **Storage:** `localStorage.yaab_favorites` (Array of unit ids), `yaab_recents` (cap 10).
- **DOM:** `.fav-chip`, `.recent-chip`, `.favorite-toggle`, `.fav-star`.
- **Notes:** Star button uses property getter for `html` so the icon updates instantly. Recents diff on `armyChange` (snapshot ids) so renders/qty edits don't pollute it.

### `js/app/reserves.js`
- **Purpose:** "Reserves" — owned-units stockpile with per-unit quantities; the Build-mode unit-pane default view.
- **Exports:** `App.Reserves`. Registers `bootstrap`, `armyChange`, `modeChange`, `rosterFilters`, `selectionChange`.
- **Depends on:** `App.renderUnitRosterWithContext`, `App.getEffectiveFilter`, `App.getMode`.
- **Storage:** `localStorage.yaab_reserves` (`{unitId: qty}`, **cloud-synced**), `yaab_units_view` (active unit-pane view: `reserves` / `requisitions` / `all`).
- **DOM:** `#reserves-view-toggle`, `#reserves-pts-badge`, `#unit-grid`, `#army-entry-list`, `#unit-detail-panel`.
- **Notes:** Owns the unit-pane view toggle AND the combined stockpile widget in the Details pane, shared with `requisitions.js`.

### `js/app/requisitions.js`
- **Purpose:** "Requisition Requests" — wishlist of units to acquire/paint next, with per-unit quantity.
- **Exports:** `App.Requisitions`. Registers `bootstrap`, `modeChange`, `rosterFilters`, `selectionChange`.
- **Depends on:** `reserves.js` (owns the shared view toggle + stockpile widget), `App.renderUnitRosterWithContext`, `App.getMode`.
- **Storage:** `localStorage.yaab_requisitions` (`{unitId: qty}`, **cloud-synced**); reads `yaab_units_view`.
- **DOM:** `#unit-grid`.
- **Notes:** Sibling to `reserves.js`. Both quantity bags are migrated from retired BattleScribe ids by `id-migration.js`.

### `js/app/custom-names.js`
- **Purpose:** User-given names for characters and units. In Reserves, naming a unit splits one model off the `×N` stack as a unique unit with its own card (custom name as the title, datasheet name as a subtitle). Army entries carry the same idea as `entry.customName`, editable from the detail pane and from the Data-cards per-card panel.
- **Exports:** `App.CustomNames` (`list`, `countFor`, `all`, `create`, `rename`, `remove`, `instanceUnit`, `isInstance`, `entryDisplayName`, `entrySubName`). Registers `bootstrap`, `selectionChange`, `cardClassContributors`.
- **Wraps (rather than editing shared files):** `UI.renderUnitRoster` (injects instance clones into the Reserves view), `App.findUnit` (resolves an instance id to its clone so the existing card-click handler works), `Army.prototype.addUnit` (translates a clone to its base unit + `{customName}` so both add paths are covered).
- **Depends on:** `reserves.js` (`App.Reserves.getQty/setQty/getView`), `army.js` (`addUnit` opts, `setCustomName`, the `fromJSON` whitelist), `App.renderUnitRosterWithContext`, `App.getMode`.
- **Storage:** `localStorage.yaab_custom_names` (`{instanceId: {u, n, t}}`, **cloud-synced**). Army-entry names ride `entry.customName` in `yaab_armies` instead. Instance ids are opaque `ci_*` so `id-migration.js` needs no knowledge of them.
- **DOM:** `#unit-grid` (MutationObserver → `.unit-card-subname`), `#unit-detail-panel` (MutationObserver → `.custom-name-widget`, mounted after `reserves.js`'s stockpile stepper inside `.detail-add-section`).
- **Consumed by:** `storage.js` (YAAB1 7th tuple slot, text + CSV export), `ui/army-list.js`, `ui/cards-mode.js` (card header + the per-card options panel).
- **Notes:** Every touchpoint in `reserves.js` / `cards-mode.js` is guarded (`App.CustomNames && …`), so a load failure degrades to pre-feature behaviour. Naming is a **split**, not an addition — `reserves.js`'s points badge, empty-state note, owned-types count and "⚠ owns N" warning all add `countFor()` back in so the totals are unchanged by naming.

### `js/ui/army-role.js`
- **Purpose:** The allegiance picker (one toggle button per option of the unit's ACTIVE `allegiance` group: Mark of Chaos, Daemonic Allegiance, a detachment's Character pick) and the Warlord toggle (on an entry whose effective keywords include CHARACTER; one per army) for the army entry open in the Details pane, plus "Warlord" / allegiance badges on army-list entries. `docs/CONDITIONAL-KEYWORDS.md`.
- **Exports:** nothing. Registers `bootstrap`, `selectionChange`, `armyChange`.
- **Depends on:** `effective-keywords.js` (`App.entryAllegiance`, `App.hasEffectiveKeyword`, `App.isWarlord`), `army.js` (`setAllegiance`, `setWarlord`), `App.state` (`currentArmy`, `selectedArmyEntryIndex`, `armyManager`), `UI.renderArmyList`, `UI.renderUnitDetail`, `App.getActiveEnhancements`, `App.renderUnitRosterWithContext`.
- **Storage:** none of its own; writes `entry.allegiance` / `army.warlordEntryId` in `yaab_armies`.
- **DOM:** `#unit-detail-panel` (MutationObserver → `.army-role-widget` appended inside `.detail-add-section`, after the custom-name widget), `#army-entry-list` (MutationObserver → `.army-role-badge` in `.army-enh-badges`). Buttons are `.btn.btn-sm` (`.btn-outline` off, `.btn-accent` on); layout in `css/army-list.css`.
- **Notes:** Re-renders the roster once per detachment change while a keyword chip is filtering, so the Battleline chip follows the detachment.

### `js/app/split-entry.js`
- **Purpose:** The "peel one copy off" icon button on any army-list entry showing `count > 1`. `Army.addUnit` merges plain duplicates into one entry with a quantity, but everything that gives a unit its own identity — the attachment graph, a custom name, an enhancement — hangs off the ENTRY, so a stacked squad cannot take its own Leader. This is the way back out of a stack.
- **Exports:** nothing. Pushes one action onto `App.hooks.armyEntryActions`.
- **Depends on:** `army.js` (`splitEntry`), `App.state` (`selectedArmyEntryIndex`, `armyManager`), `UI.renderArmyList`, `UI.renderUnitDetail`, `UI.toast`.
- **Storage:** none of its own — the split is a mutation of `yaab_armies` via `Army.splitEntry`.
- **DOM:** none directly; `ui/army-list.js` renders the button from the hook and owns the delegated click listener.
- **Notes:** Points are unchanged by a split, by construction — see the comment on `Army.splitEntry`. Enhancements and `customName` deliberately stay with the ORIGINAL entry (an enhancement is unique per army; a custom name names one model), and the toast says so when either applied. It re-renders the detail pane after splitting because `wargear-picker.js` caches the entry's ARRAY INDEX in a module-local that only `mount()` refreshes — see issue #71 for the same latent bug on the remove path.

### `js/app/bug-report.js`
- **Purpose:** Server-backed bug-report modal with auto-attached diagnostics.
- **Exports:** `App.BugReport = { open }`.
- **Depends on:** `App.state`, `App.Auth`, `Storage.exportArmyToString`, `UI.showAuthModal`, `UI.toast`, `/api/bugs`.
- **Storage:** none.
- **DOM:** `modal-bug-report`.
- **Notes:** Auth-gated. Diag truncated to 16000 chars; body 4000.

### `js/app/changelog.js`
- **Purpose:** "What's new" modal driven by `App.CHANGELOG`.
- **Exports:** `App.Changelog = { open, close }`. Toolbar (icon shelf) button.
- **Depends on:** `App.CHANGELOG` (data in `js/data/changelog-data.js`), `UI.escapeHtml`, `UI.toast`.
- **Storage:** `localStorage.yaab_changelog_seen` (last seen version → drives unseen-dot badge).
- **DOM:** `modal-changelog`, `changelog-*`.
- **Notes:** Renders a hard-refresh tip (Ctrl+Shift+R / ⌘⇧R, platform-detected) above entries. Every shippable change MUST add an entry.

### `js/app/faction-fx.js`
- **Purpose:** Accent-coloured particle bursts at the FLIP landing site, plus a faction "archetype" attribute on `<body>` so the hero banner can paint a faction-flavoured SVG. No audio.
- **Exports:** `App.factionFx = { particleBurst, archetypeForFaction, syncBanner }`.
- **Depends on:** `App.state`, `App.hooks` (`armyChange`, `selectionChange`), `App.FACTION_COLORS`, `App.prefersReducedMotion`.
- **Storage:** none.
- **DOM:** `#yaab-fx-layer`; sets `body[data-faction-banner]`.
- **Notes:** Reduced-motion gated (OS preference or the in-app toggle). Faction short names map to archetypes in a local table; an unmapped faction gets no banner attribute.

### `js/app/mobile-shell.js`
- **Purpose:** Mobile-only chrome (sticky points pill, dynamic title, back arrow).
- **Exports:** `App.setMobilePanel(panelName)`.
- **Depends on:** `window.matchMedia`, `App.hooks`.
- **Storage:** `localStorage.yaab_mobile_panel` (last-active tab).
- **DOM:** `.mobile-pts-pill`, `.mobile-back-btn`, `body[data-mobile-panel]`.
- **Notes:** Re-evaluates on resize. Desktop is untouched.

### `js/app/mobile-history.js`
- **Purpose:** Makes the hardware/browser Back button close exactly one thing on phones — the Details panel, the More drawer, a non-Build mode — instead of leaving the site.
- **Exports:** `App.backTrap.{opened(id, closeFn), closed(id), isTrapped(id)}`. Surfaces announce themselves; nothing is monkey-patched.
- **Depends on:** `window.matchMedia` (≤820px), browser history / `popstate`, the `yaab:mobile-panel-change` event from `pwa-install.js`.
- **Storage:** none.
- **DOM:** none directly (calls each trap's `closeFn`).
- **Notes:** One `history.pushState` per live trap, pushed only at phone width; `popstate` is never gated so entries unwind after a rotate. `closed()` rewinds with an ASYNC `history.go(-n)`, so an `opened()` arriving while that traversal is in flight (drawer → mode, Waha → Play) is recorded at once but has its push deferred to the traversal's `popstate` (#73, #106) — otherwise the push landed first and the next rewind went past the document and reloaded the page.

### `js/app/mode-shell.js`
- **Purpose:** Build / Cards / Play / Waha mode container switching + persistence.
- **Exports:** `App.setMode(modeName)`, `App.getMode()`, `App.prefersReducedMotion()` (OS media query OR `body.reduce-motion`). Owns the `App.hooks.modeChange` array (callbacks receive `(mode)`); it fires them from a local `fireHooks(mode)`, not an `App.fireModeChange`.
- **Depends on:** `App.hooks.modeChange`.
- **Storage:** `localStorage.yaab_mode`.
- **DOM:** `body[data-mode]`, `.mode-page` sections (`#build-mode`, `#cards-mode`, `#play-mode`, `#waha-mode`); dispatches a `yaab:mode-change` DOM event with `detail.mode`.
- **Notes:** Loads after `app/index.js` and after the mode modules, so every module that pushes onto `App.hooks.modeChange` creates the array defensively first. Only `build` and `waha` are restored on launch (`RESUMABLE`); Cards hides the whole builder and Play is a game-day surface, so reopening lands in Build. Registers the phone back-trap for non-Build modes via `App.backTrap`.

### `js/app/points-filter.js`
- **Purpose:** Comparator tokens in unit search bar (`<=200`, `>=100`, `=150`, etc.).
- **Exports:** `App.PointsFilter = { TOKEN_RE, ... }`. Roster filter predicate.
- **Depends on:** `App.hooks.rosterFilters`.
- **Storage:** none.
- **DOM:** none.
- **Notes:** `roster.js` strips matching tokens before name/keyword fuzzy-match. Multiple comparators AND together. A unit passes if ANY of its squad/variant costs satisfies all comparators.

### `js/app/fits-budget.js`
- **Purpose:** "Fits budget (≤ N)" checkbox chip in the roster filter bar: shows only datasheets whose cheapest priced size fits in the points the army has left (`pointsLimit − total`).
- **Exports:** none. Registers a `rosterFilters` predicate, `chipClearers` / `chipActive` entries, and `armyChange` / `modeChange` listeners.
- **Depends on:** `App.PointsFilter.unitCosts`, `App.state.currentArmy` (`pointsLimit`, `getTotalPoints`), `App.renderUnitRosterWithContext`, `UI.syncChipClearVisibility`.
- **Storage:** none — deliberately not persisted (a filter that silently hides most of the roster on reload is a support ticket).
- **DOM:** `label.filter-chip.filter-chip-check.fits-budget-chip` > `input[type=checkbox]`, injected into `#roster-filter-chips` before the `×` clear button.
- **Notes:** Disabled when no points limit is set; hidden outside Build mode; a unit with unknown cost passes. Precedent for a checkbox chip: `docs/UI.md`, "Roster filter chips".

### `js/app/settings-drawer.js`
- **Purpose:** Slide-in Settings / More drawer: Go rows (Build, Waha, Play, What's new), Army actions, Account, Appearance (theme radiogroup), toggles (Legends, allied units, reduced animations) and utilities (clear cached game data, About).
- **Exports:** Drawer open/close.
- **Depends on:** every toggle module + `App.Auth`.
- **Storage:** `localStorage.yaab_reduced_motion`. Reads many other keys.
- **DOM:** `#settings-drawer-root`, `#settings-drawer-scrim`, `#settings-drawer-body`.
- **Notes:** Reduced-motion override stacks on top of OS pref. The **Appearance** section (theme picker) sits directly after Account — it is an account-level preference and cloud-syncs with the rest of the bag.

### `js/app/themes.js`
- **Purpose:** Runtime half of the theme system — switching, persistence, cross-tab/cloud reaction, and the faction-accent re-light.
- **Exports:** `App.Themes = { list, get, current, set, remapAccent }`.
- **Depends on:** `window.YAAB_THEMES` (from `js/theme-boot.js`); calls `App.applyFactionColor`.
- **Storage:** `localStorage.yaab_theme` (in `SYNCED_BAG_KEYS`).
- **DOM:** swaps `#yaab-theme-css` and the `data-yaab-theme` attribute on `<html>`.
- **Notes:** Loads right after `state.js`, before `index.js` makes the first `applyFactionColor` call. `remapAccent` returns `null` for the default theme, which is what keeps that path unchanged. Writes the key with a plain `localStorage.setItem` **on purpose** — `sync.js` monkey-patches it, and that is what pushes the choice to the account.

### `js/theme-boot.js` (not under `js/app/`)
- **Purpose:** Pre-paint theme loader + the theme registry.
- **Exports:** `window.YAAB_THEMES = { list, byId, apply, stored, DEFAULT_ID, STORAGE_KEY }`.
- **Depends on:** nothing.
- **Storage:** reads `localStorage.yaab_theme`.
- **DOM:** appends the theme `<link>` to `<head>`; sets `data-yaab-theme` and the `theme-color` meta.
- **Notes:** The **only non-`defer` script on the page**, and it must stay last in `<head>` — see `docs/ARCHITECTURE.md` (Themes) for why both are load-bearing. On the default theme it reads one key and returns without touching the document.

---

## UI modules (`js/ui/`)

### `js/ui/index.js`
- **Purpose:** Defines the `window.UI` namespace + `UI.init(state)`. Must load first among UI modules.
- **Exports:** `window.UI = { init, _state, ... }` (extended by sibling modules).
- **Depends on:** none.
- **Storage:** none.
- **DOM:** none.
- **Notes:** `UI.init(state)` stashes the state reference and calls `UI._initTooltip()`.

### `js/ui/datasheet-parts.js`
- **Purpose:** The one datasheet renderer shared by `detail.js`, `cards-mode.js`, `waha-mode.js` and `play-mode.js`.
- **Exports:** `UI.ds = { statsTable(modelStats, opts), weaponRows(weapons, opts), abilityList(abilities, opts), keywordChips(keywords) }`; also the unit chip/stat-row helpers (`UI.renderUnitChip`, `UI.statRow`) used by the roster and mode pages.
- **Depends on:** `UI.escapeHtml`, `UI.factionShort` (helpers.js). Loads immediately after `helpers.js`, before `detail.js`.
- **Storage:** none.
- **DOM:** returns HTML strings only.
- **Notes:** Signatures are the contract in the file header; change them there first.

### `js/ui/helpers.js`
- **Purpose:** Shared utilities used across UI render paths.
- **Exports:** `UI.escapeHtml`, `UI.factionShort`, `UI.slug`/`UI.nameKey`, `UI.fmtPts`, `UI.debounce` (the canonical helpers; modules do not carry their own copies), `UI._STAT_ALIASES`, `UI._CARD_STAT_PREF`.
- **Depends on:** none.
- **Storage:** none.
- **DOM:** none.
- **Notes:** Pure utilities. `_STAT_ALIASES` resolves SV/Sv/sv → SV, etc.

### `js/ui/tooltip.js`
- **Purpose:** Document-level `[data-tooltip]` delegation + `#global-tooltip`.
- **Exports:** `UI._initTooltip()`.
- **Depends on:** none.
- **Storage:** none.
- **DOM:** `#global-tooltip` (created on first init), `[data-tooltip]` triggers anywhere.
- **Notes:** `position: fixed` so it never gets clipped. Initialized by `UI.init()`.

### `js/ui/toast.js`
- **Purpose:** Transient popup notifications.
- **Exports:** `UI.toast(message, type, duration)`.
- **Depends on:** none.
- **Storage:** none.
- **DOM:** `.toast-container`.
- **Notes:** Types: `info` / `success` / `error` / `warning`. Default 3s. Mobile lifts above the tab bar.

### `js/ui/progress.js`
- **Purpose:** Top-of-page slim bar + load-status badge in panel header.
- **Exports:** `UI.setLoadProgress(done, total)`.
- **Depends on:** none.
- **Storage:** none.
- **DOM:** `.page-progress-wrap`, `.page-progress-bar`, `#load-status`, `#load-status-text`, `#load-status-count`.
- **Notes:** The visual bar is `display:none !important`; load status is communicated via the in-panel-header text/spinner.

### `js/ui/modals.js`
- **Purpose:** Load / Import / Export modal show + hide helpers.
- **Exports:** `UI.showLoadModal`, `hideLoadModal`, `showImportModal`, `hideImportModal`, `showExportModal`, `hideExportModal`.
- **Depends on:** `UI.escapeHtml`.
- **Storage:** none.
- **DOM:** `#modal-load`, `#modal-import`, `#modal-export`, `#saved-army-list`, `#import-json-textarea`, `#export-string-textarea`, `#export-string-size`.
- **Notes:** Modals toggled via the `hidden` attribute. Shared Escape handler lives in `events.js`.

### `js/ui/dropdown.js`
- **Purpose:** Click-to-toggle dropdown menus + keyboard nav.
- **Exports:** `UI.initDropdowns()`.
- **Depends on:** none.
- **Storage:** none.
- **DOM:** `[role="menu"]` containers + their triggers (today only the bottom-toolbar Export ▾).
- **Notes:** Esc closes. Arrow Up/Down navigate; Enter/Space selects.

### `js/ui/faction-filter.js`
- **Purpose:** Populate top-level faction `<select>` with alliance optgroups + virtual parents.
- **Exports:** `UI.updateFactionFilter(factions, { hide, extras })`.
- **Depends on:** `App.state.factions`, `App.CHAPTER_PARENTS`.
- **Storage:** none.
- **DOM:** `#army-faction-select`.
- **Notes:** Hides chapter catalogues from the dropdown but keeps them in `state.factions` so units feed up under the parent. Alliance grouping by case-insensitive prefix (Chaos / Imperium / Xenos).

### `js/ui/faction-rules.js`
- **Purpose:** Render Army Rules + Detachment + Enhancements + Stratagems lists.
- **Exports:** `UI.updateFactionRules(faction, detachment?)`.
- **Depends on:** `App.state.selectedDetachment`, `App.CORE_STRATAGEMS`, GDC strats (`detachment.gdcStratagems`, `faction.gdcFactionStratagems`).
- **Storage:** none.
- **DOM:** `#army-rules-collapsible`, `#army-rules-section`, `#army-rules-subsection`, `#army-rules-list`, `#army-detachment-subsection`, `#army-detachment-rules-list`, `#army-stratagem-subsection`, `#army-stratagems-list`, `#army-strats-subsection`, `#army-strats-list`, `#army-strats-common-subsection`, `#army-strats-common-list`.
- **Notes:** Strats split into detachment-specific (`detachment.stratagems` + `gdcStratagems`) and common core. Dedup by lowercase name. Empty state placeholder when nothing selected.

### `js/ui/roster.js`
- **Purpose:** Center-panel unit grid with capped render + scroll-append; tri-state role chips.
- **Exports:** `UI.renderUnitRoster`, `UI.createUnitCard`, `UI.renderStatCell`.
- **Depends on:** `App.hooks.cardClassContributors`, `App.hooks.rosterFilters`, `App.PointsFilter.TOKEN_RE`.
- **Storage:** none (module-local `R` state object holds chip state and rendered cursor).
- **DOM:** `#unit-grid`, `#roster-empty`, `#unit-count-badge`, `#roster-filter-chips`.
- **Notes:** `INITIAL_PAGE=120`, `APPEND_PAGE=80`, `SCROLL_APPEND_PX=400`. Role chips cycle `undefined → 'include' → 'exclude' → undefined`. Role chips match the unit's effective keywords (`App.effectiveKeywords`), so the Battleline chip follows the selected detachment. Search AND-ed across name/keywords/faction. Strips points-comparator tokens before name matching. `#roster-empty` holds the boot placeholder ("Loading faction data…") until units exist; an empty result after that rewrites it to "No units match" (naming the search), so it never reads as still loading.

### `js/ui/detail.js`
- **Purpose:** Right-panel unit + rule detail rendering. Owns Led-By reverse index.
- **Exports:** `UI.renderUnitDetail`, `UI.renderRuleDetail`, `UI.clearUnitDetail`.
- **Depends on:** `App.state` (allUnits for Led-By index, factionsVersion for cache invalidation), `App.effectiveKeywords` (keyword chips and enhancement eligibility use the open entry's, or the unit's, effective keywords; Waha's browse view shows printed keywords), GDC unit data (`gdcLoadout`, `gdcWargear`, `gdcMeleeWeapons`, `gdcRangedWeapons`).
- **Storage:** none.
- **DOM:** `#unit-detail-panel`, `#unit-detail-empty`, rule-detail modals, `.detail-section.detail-stats-section`, `.detail-section.detail-weapons-section`, `.detail-banner`, `.detail-add-section`.
- **Notes:** Lazy Led-By index rebuilt only when `state.factionsVersion` advances. Weapon keyword glossary harvested from every weapon's `_keywordDefs` for tooltip resolution. Stats aliases resolved per canonical name. Invuln save extracted from abilities if not in stats. Transport capacity pulled into dedicated section.

### `js/ui/army-list.js`
- **Purpose:** Left-panel army list + points summary.
- **Exports:** `UI.renderArmyList`, `UI.createArmyEntryEl`.
- **Depends on:** `UI.escapeHtml`, `App.fireArmyChange` (fires `'render'`).
- **Storage:** none.
- **DOM:** `#army-name-input`, `#points-limit-input`, `#points-current`, `#points-limit-display`, `#points-bar-pct`, `#points-bar-remaining`, `#points-bar`, `.points-summary`, `#unit-grid`, `.army-entry`, `.army-entry-card`, `.army-qty-input`, `.army-entry-remove`, `[data-build-hero="*"]` mirrors.
- **Notes:** Dual-update path: legacy `#points-*` spans AND `[data-build-hero=*]` mirrors so `build-mode.js` doesn't lag a render behind. Enhancements rendered as badges under the name. Drag-handle stripe on the left, remove button top-right.

### `js/ui/build-mode.js`
- **Purpose:** Build-mode orchestrator: hero header, rules pinboard tab, roster polish.
- **Exports:** none (hook-registered).
- **Depends on:** `App.hooks.bootstrap`, `App.hooks.armyChange`, `UI.escapeHtml`, `App.state`.
- **Storage:** none.
- **DOM:** `#build-mode`, `#topbar-hero-slot`, `.build-hero` (created), `[data-build-hero="*"]` mirrors, `#unit-detail-panel`, `#rules-panel`.
- **Notes:** Prefers `#topbar-hero-slot` mount; falls back to inside `#build-mode`. Two-way sync between hero name input and legacy `#army-name-input`. Updates mirrors on `armyChange`.

### `js/ui/cards-mode.js`
- **Purpose:** Cards mode — full-page printable data-card designer (owns `#cards-mode`).
- **Exports:** `App.openCardsMode` (entry point); shares `App.setMode` / `App.getMode` with `mode-shell.js`.
- **Depends on:** `App.hooks`, `App.state`, `UI.escapeHtml`, `YaabDB.images`, `/api/images` (signed in), localStorage.
- **Storage:** `localStorage.yaab_cards_prefs` (live display/texture/layout/typography prefs), `yaab_cards_presets` (named snapshots of every setting — **cloud-synced**), `yaab_cards_selection` (per-category deselections — device-local), `yaab_cards_spill` (per-card manual page-split overrides — device-local).
- **DOM:** `#cards-mode` host; injected `#cards-texture-style` + `#cards-print-style` stylesheets; `#cards-spill-panel` / `#cards-spill-backdrop`.
- **Notes:** `@media print` CSS hides everything else. Textures via inline SVG data URLs (`feTurbulence`). Card-back images are not in prefs: signed-in users keep a server library (`/api/images`, see `docs/CARDS_IMAGES_API.md`) and anonymous users fall back to the browser-local IDB store (`YaabDB.images`), capped at 30 per owner either way. Typography multipliers 0.5 – 2.0×. Presets sync via the KV state bag; selection + spill stay device-local.

### `js/ui/play-mode.js`
- **Purpose:** Play mode — fast-switching game-day reference (owns `#play-mode`). Persistent unit switcher + Sheets / Stratagems / Rules / Enhancements tabs, everything pre-rendered so switching is class-toggling only. Desktop Sheets tab has a layout toggle: "One" (switcher rail, one sheet visible) or "All" (every datasheet in one horizontal, sideways-scrolling row) — phones always get "One". Light tracking: CP counter, per-entry destroyed toggle.
- **Exports:** `App.openPlayMode` (entry point), `App.playMode.{activate, refresh}`.
- **Depends on:** `UI.renderUnitDetail` / `UI.renderRuleDetail` with `opts.host` + `opts.gameView` (every surface — datasheets, stratagems, rules, enhancements — is the build-mode Details pane, builder chrome stripped); `App.CardRenderers` (the data facade `cards-mode.js` exposes over its gatherers — deduped multi-detachment unions); `App.hooks.{modeChange, armyChange, selectionChange, bootstrap, armyToolbarActions}`, `App.state`, `UI.escapeHtml`; `window.matchMedia('(min-width: 821px)')` to keep the effective layout in sync with the app's single breakpoint.
- **Storage:** `localStorage.yaab_play_view` (active tab + layout preference + last sheet per army — device-local), `yaab_play_game` (per-army CP + per-entry destroyed state, capped at the 10 most-recently-touched armies — device-local, deliberately NOT cloud-synced).
- **DOM:** `#play-mode` host. All content renders `.unit-detail-content` markup into `.play-detail-host` divs (per sheet, and per stratagem/rule/enhancement grid item), compacted by `#play-mode`-scoped rules in `css/play-mode.css`.
- **Notes:** Lazy-built on first activate; re-renders on army/selection change (dirty-flagged while hidden). Stacked entries (`count > 1`) always split into one virtual sheet per copy — tracking keys are `entryId` for copy 1 and `entryId::i` for the rest, so single-copy entries keep their stored state. Game state is keyed by those ids so it survives re-renders and army edits. Entry points: the top-bar shelf "Play" button (`btn-play-mode`, whitelisted in `TOPBAR_SHELF_IDS`) and the `go-play` Settings-drawer row (both widths).

### `js/ui/waha-mode.js`
- **Purpose:** Waha mode — look anything up with no army involved (owns `#waha-mode`): one always-visible search box over every datasheet, detachment, stratagem (faction + core), army/detachment rule and enhancement, optional faction filter, kind tabs with live counts, results left / reader right (phone: results screen then reader screen). Contract: `docs/WAHA-MODE.md`.
- **Exports:** `App.wahaMode.activate`; shelf button `btn-waha-mode`; Build Details-pane hint button (`.waha-hint-btn`).
- **Depends on:** `App.state.factions` (read-only; polls until >= 30 loaded and rebuilds the index when `factionsVersion` or the loaded stratagem count changes; Legends units always indexed), `App.CORE_STRATAGEMS`, `UI.createUnitCard`, `UI.renderUnitDetail` (`opts.browseView`), `UI.renderDetachmentDetail` / `UI.renderRuleDetail` (`opts.host`), `UI.stratPhaseLabel`, `App.factionGlyph`, `App.backTrap` (`waha:reader`, `waha:listing`), `App.hooks.{modeChange, bootstrap, armyToolbarActions}`.
- **Storage:** `localStorage.yaab_waha_recent` (last 10 opened: `[{kind,key,factionId,detName?}]`, device-local, never synced). Nothing else; never writes `App.state`.
- **DOM:** `#waha-mode` host; `.waha-root` > `.waha-header` (`#waha-q`, `#waha-faction`, `#waha-exit`), `.waha-tabs` (`.waha-tab[data-tab]`), `.waha-results`, `.waha-reader`. Rows are `[data-waha-kind][data-waha-key]`. Styles in `css/waha-mode.css`.
- **Notes:** Opens on everything every time (filter All, query empty, search focused). Keys: `/` focus, arrows highlight, Enter opens, Esc clears. Phone Back: reader → listing → directory → Build. Faction select values are `factionName` (`all` = All factions). Core stratagems stay visible under a faction filter.

### `js/ui/topbar-export.js`
- **Purpose:** Top-bar Export ▾ button mirror.
- **Exports:** none (hook-registered).
- **Depends on:** `App.hooks.armyToolbarActions`.
- **Storage:** none.
- **DOM:** `#topbar-export-btn`, `#topbar-export-menu`. Programmatically clicks the matching panel-footer Export buttons (`#btn-export-string`, `#btn-export-text`, `#btn-export-csv`, ...).
- **Notes:** Clicking the topbar items fires the original buttons' click handlers so existing wiring stays intact.

### `js/ui/auth-button.js`
- **Purpose:** Top-bar icon for sign-in / signed-in user menu.
- **Exports:** none (hook-registered).
- **Depends on:** `App.hooks.armyToolbarActions`, `UI.showAuthModal`, `App.Sync`.
- **Storage:** none.
- **DOM:** `#yaab-btn-auth`, `#yaab-auth-menu`, hidden legacy `#btn-new-army` / `#btn-save-army` / `#btn-load-army` / `#btn-import-string`.
- **Notes:** Re-renders on `Auth.onChange`. Menu items click hidden legacy buttons for events.js compat.

### `js/ui/auth-modal.js`
- **Purpose:** Login / register / recover / recovery-code / change-password forms.
- **Exports:** `UI.showAuthModal(mode)`.
- **Depends on:** `App.Auth`, `UI.escapeHtml`.
- **Storage:** none.
- **DOM:** `#modal-auth` backdrop + dynamic body.
- **Notes:** All dynamic values escaped (security). Recovery codes shown as muted mono. See `docs/AUTH.md`.

### `js/ui/celebrations.js`
- **Purpose:** Confetti, rolling-points tween, landing pulse, shimmer.
- **Exports:** none.
- **Depends on:** `App.hooks.armyChange`, `App.state`, `UI.escapeHtml`.
- **Storage:** none.
- **DOM:** `#points-current`, `#celebrations-container` overlay.
- **Notes:** Confetti uses emoji particles. Reduced-motion aware.

### `js/ui/scanline.js`
- **Purpose:** Tactical-display scanline sweep on faction switch + body class for active-panel accent stripe.
- **Exports:** none.
- **Depends on:** `App.hooks.selectionChange`, `App.state.factionFilter`.
- **Storage:** none.
- **DOM:** `<body>` class toggle (`faction-<slug>`).
- **Notes:** CSS-driven animation triggered on faction change.

### `js/ui/save-pulse.js`
- **Purpose:** Pulses the Save button when the army has unsaved mutations.
- **Exports:** none.
- **Depends on:** `App.hooks.armyChange`, `App.state.currentArmy.updatedAt`.
- **Storage:** none.
- **DOM:** `#btn-save-army`.
- **Notes:** Compares `updatedAt` to last-saved timestamp.

### `js/ui/animated-crest.js`
- **Purpose:** Rotating hex crest in the empty unit-detail panel when a faction is selected.
- **Exports:** none.
- **Depends on:** `App.hooks.selectionChange`, `App.hooks.armyChange`, `App.hooks.bootstrap`.
- **Storage:** none.
- **DOM:** `#unit-detail-empty`.
- **Notes:** MutationObserver watches detail panel visibility/class to re-sync. SVG uses `currentColor` for tinting.

### `js/ui/cold-start.js`
- **Purpose:** Hands off from the static `#boot-splash`, then runs the cold-start overlay + progress/retry UI while factions load.
- **Exports:** none.
- **Depends on:** `App.hooks.bootstrap`, `UI.setLoadProgress`.
- **Storage:** reads/removes sessionStorage `yaab_bsdata_filelist_10e_v1`, which nothing writes — so the "warm start" branch is unreachable and the cold path runs every load.
- **DOM:** `#cold-start-overlay`, `#cold-start-close`.
- **Notes:** Safe to simplify; nothing depends on the warm branch.

### `js/ui/faction-glyphs.js`
- **Purpose:** Inline-SVG geometric faction glyphs + injection helpers.
- **Exports:** `App._factionGlyphsInstalled`, `App.factionGlyph(factionName)`.
- **Depends on:** none.
- **Storage:** none.
- **DOM:** SVG injection into faction chips, roster cards, detail panel.
- **Notes:** Original abstract geometry — no GW iconography (intentional).

### `js/ui/role-icons.js`
- **Purpose:** Role icon prefix on unit cards (Character / Vehicle / Monster / Battleline / Infantry / Psyker).
- **Exports:** `App.classifyUnitRole(unit)`, `UI.roles` (the single role taxonomy; replaces roster.js `ROLE_CHIPS`). `cardClassContributor`.
- **Depends on:** `App.hooks.cardClassContributors`, `unit.keywords`.
- **Storage:** none.
- **DOM:** unit cards (mutated with role icon + class).
- **Notes:** MutationObserver watches roster grid for new cards.

### `js/ui/unit-card-themes.js`
- **Purpose:** Adds `faction-<slug>` class to unit cards so the faction-theme section of `css/unit-card.css` paints per-faction gradients.
- **Exports:** `cardClassContributor`.
- **Depends on:** `App.hooks.cardClassContributors`, `unit._factionName`.
- **Storage:** none.
- **DOM:** unit cards (class added).
- **Notes:** Slug = last segment of `_factionName` after `" - "`.

### `js/ui/glossary.js`
- **Purpose:** Click any core ability / weapon keyword (chips, and bolded or "Title Case" mentions in rules prose) to read what it does. Contract: `docs/GLOSSARY.md`.
- **Exports:** `UI.glossary.{lookup,size,terms,close}`, `UI.linkGlossary(html)`; wraps `UI.mdBold` at load so every prose renderer links terms.
- **Depends on:** `window.DC.abilityText` / `DC.abilities` (lazy index of `faction:'core'` ids), `UI.mdBold`, `App.backTrap` (phone bottom sheet).
- **Storage:** none.
- **DOM:** singleton `#glossary-pop` (`role="dialog"`); links are `<button class="glossary-term" data-glossary>`; document-level capture click delegate on `.weapon-kw-tag, .core-ability-tag, .glossary-term`. Styled in `css/detail-pane.css` (tokens only; neutralised inside `#cards-mode`).
- **Notes:** Ambiguous single words (Leader, Heavy, Assault, …) only link outside `<strong>` with "the/has/gains" or "ability" context. Needs no hook; loaded right after `helpers.js`.

### `js/ui/offline-pip.js`
- **Purpose:** Topbar chip (`#topbar-offline`) giving feedback on offline state + the pending sync queue — the queue itself always drained correctly, nothing told the user anything was queued (GitHub issue #59).
- **Exports:** none (self-mounting; not a toolbar action).
- **Depends on:** `App.hooks.bootstrap`, `App.Sync.queueLength()`, `window` `online`/`offline`/`yaab:sync-queue` events.
- **Storage:** none.
- **DOM:** inserts `#topbar-offline` (`role="status"`) into `#topbar-icons`, immediately before the auth button's mount point; `<span class="topbar-offline-n">` holds the queued count.
- **Notes:** Hidden while online with an empty queue. Text: `Offline`, `Offline · N queued`, or `N queued` (online, draining/backing off). Styled by `css/offline-pip.css` via `--panel-bg`/`--border`/`--text-muted`/`--accent` only.

### `js/ui/flip-animations.js`
- **Purpose:** FLIP-style add-to-army flight ghost + drag-to-reorder + micro-interactions.
- **Exports:** none.
- **Depends on:** `App.hooks`, requestAnimationFrame.
- **Storage:** none.
- **DOM:** army list + roster grid items.
- **Notes:** Reduced-motion aware. Single-flight gate so concurrent clicks don't compound. FLIP captures element positions before + after the layout change, animates the delta.

---

### `js/data/changelog-data.js`
- **Purpose:** `App.CHANGELOG = { version, entries }` — the "What's new" content and the release version. `scripts/stamp-assets.mjs` reads the version to stamp every asset URL and the service-worker cache name.
- **Notes:** Every shippable change adds an entry (`app/CLAUDE.md`). `docs/CACHING.md` covers the stamping.

### `js/data/stratagems-data.js`
- **Purpose:** `App.CORE_STRATAGEMS` — the ten core stratagems (every army). A data module so `ui/faction-rules.js`, `ui/cards-mode.js` and `ui/waha-mode.js` share one array.

### `pipeline/`
Not browser code; the dataset build. Files, CLI (`yaab-data`), validator and contract: `docs/DATASET.md`.

---

## Conventions

- **No build step for app code.** No `import`/`export`. Plain `<script src>` in `index.html`. IIFE per file. (The offline `pipeline/` data build emits static JSON and is not browser code.)
- **Hook-first.** Feature modules MUST register via `App.hooks` — do NOT edit shared files (`events.js`, `detail.js`, `index.html` toolbar) to add a new feature.
- **Storage namespacing.** Every persistent key starts with `yaab_`. Keys: `docs/STORAGE.md`.
- **Don't break the namespaces:** `window.App`, `window.UI`, `window.Storage`, `window.Army`, `window.ArmyManager`, `window.BSData`, `window.YaabDB`, `App.hooks`.
- **Don't break the faction-file shape** (`docs/DATASET.md` §1) — every renderer consumes it. No `DB_VERSION` bump is needed for a data change.
- **Don't break `Army.toJSON`/`fromJSON`** — saved armies must keep deserializing. Timestamps (`createdAt`, `updatedAt`) are required.
- **Don't break the `YAAB1:` v2 export format** — bookmarked share URLs depend on it.
- **Update `js/data/changelog-data.js`** for every shippable change.
