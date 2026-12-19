# Waha mode: contract

"Waha" (after Wahapedia) is a top-level mode for looking things up: any datasheet, detachment, stratagem, army rule or enhancement, any faction, with no army involved. It exists because the builder's faction select writes the faction into the open army and clears its detachments, while the owner's real lookup habit is cross-faction and random ("what does my opponent's detachment do").

Implementation: `js/ui/waha-mode.js`, `css/waha-mode.css`. Mode switching, persistence and the phone back-trap: `js/app/mode-shell.js`, `js/app/mobile-history.js` (`App.backTrap`). Per-module detail: `docs/MODULE-REFERENCE.md`.

## Invariants

1. **Zero writes to the builder.** Entering, using and leaving Waha changes nothing in `App.state` (`currentArmy`, `factionFilter`, `selectedChapter`, `selectedDetachment(s)`, `selectedUnit`), fires no `armyChange` / `selectionChange`, and touches no localStorage key other than its own `yaab_waha_recent` (plus `yaab_mode`, which mode-shell writes).
2. **No building affordances anywhere in Waha.** No Add to Army, squad stepper, wargear picker, enhancement eligibility or taken state, detachment checkboxes, `detailActions` hook buttons, or double-click-to-add.
3. **Opens on everything, every time.** Faction filter = All factions, query empty, focus in the search box. No seeding from the builder, no remembered query. It remembers only the last 10 things opened.
4. **One search box, always visible, searching every kind** across all factions (or one when the filter is set). Results group by kind; kind tabs only narrow; the box never moves.
5. **Everything the data has is reachable:** every faction, every detachment as one sheet (rule + enhancements + stratagems), every datasheet (Legends always, whatever Build's Legends toggle says, each marked with an amber "L": the card's corner, the recent-list row, and the reader's "LEGENDS — casual play" tag), army rules, faction stratagems, core stratagems.
6. **Reachable from Build on desktop and phone, in every theme, and the way back is obvious.**

## Data (read-only, from `App.state.factions`)

The page waits for `App.state.factions.length >= 30` (`MIN_FACTIONS`) and shows "Loading the data…" until then.

- Faction: `{ factionName, _factionId, units[], armyRules[{name, description}], detachments[], factionStratagems?[], gdcFactionStratagems?[] }`.
- Detachment: `{ id, name, rules[{name, description}], enhancements[{name, pts, description, keywords?}], stratagems?[], gdcStratagems?[] }`. The two stratagem lists are unioned and deduped by name.
- Stratagem: `{ name, description, cp, phase, type }`. Core stratagems come from `App.CORE_STRATAGEMS` and carry the faction name `'Core'`.
- Unit (datasheet): `{ id, name, role, stats, weapons[], keywords[], abilities?, points, pointsOptions?, isLegends, attachmentRole, gdcLeadBy[], _factionName }`.
- Shapes are defined in `docs/DATASET.md` §1.

Reused renderers: `UI.createUnitCard(unit, isSelected, opts)` (compact via CSS), `UI.renderUnitDetail`, `UI.renderDetachmentDetail`, `UI.renderRuleDetail`, `App.factionGlyph`, `App.classifyUnitRole`.

### Shared-renderer options Waha relies on

- `UI.renderUnitDetail(unit, detachmentEnhancements, selectedEnhancements, { host, browseView: true })` renders a read-only datasheet: name banner and points stack (every `pointsOptions` row), Led By, abilities, weapons, wargear text, keywords. It skips the Add button, squad stepper, `detailActions` buttons, the wargear-picker mount and the enhancement eligibility logic (enhancements render as a plain list: name, pts, description). Nothing in `browseView` reads `App.state.currentArmy`. Led By / Leads names carry `data-waha-unit="<unit name>"` so Waha can open that datasheet on click (same faction first, else first name match). Build's own Details pane is unchanged when `browseView` is not set.
- `UI.renderDetachmentDetail(det, { host })` and `UI.renderRuleDetail(rule, { host, gameView: true })` render into the given host instead of `#unit-detail-panel`, and leave `#unit-detail-empty` alone.

## Entry points

- Topbar shelf button `btn-waha-mode` (registered through `armyToolbarActions`, allow-listed in `TOPBAR_SHELF_IDS`).
- Settings-drawer Go row `go-waha` and the phone tab bar's Waha tab (`pwa-install.js`; phones have no topbar).
- Command palette (`paletteCommands`).
- A "Just looking something up? Open Waha →" button (`.waha-hint-btn`) in Build's empty Details pane, added on `bootstrap`.
- Ways back: the header's `waha-exit` button ("Back to Build", "Exit" when narrow), the YAAB brand, hardware Back (back-trap), the drawer's Build row.

## Page

`<section id="waha-mode" class="mode-page">`; `waha-mode.js` builds its root on the first `modeChange('waha')`. Every activation clears the query, resets the faction filter and tab to All, focuses the search box and re-renders.

**Header (sticky):** `WAHA` wordmark, search box `#waha-q`, faction `<select id="waha-faction">` ("All factions" + every `factionName` sorted), Exit.

**Kind tabs** (`role="tablist"`): `All · Datasheets · Detachments · Stratagems · Army rules · Enhancements`, each with a live count for the current query and faction. "Army rules" includes detachment rules.

**Desktop (>820px): two columns.** Results left (~45%), reader right.

- With a query, results group in fixed order Datasheets, Detachments, Stratagems, Army rules, Enhancements. On All each group shows its top 8 (`TOP_N`) with a "Show all n" button that switches to that kind's tab; a kind tab lists everything in pages of 60 (`PAGE`) with "Show more". Datasheets are `UI.createUnitCard` rows; other kinds are `<button class="waha-row" data-waha-kind data-waha-key>` with name, kind glyph, faction (and detachment) and one line that matters (CP + phase, pts, the rule's name for a detachment).
- Empty query on All shows a **Recently opened** strip (≤10) then a **faction directory**: one tile per faction (glyph, name, unit count). A tile sets the faction select and lists that faction by kind (army rules first, then detachments, then datasheets grouped by role).
- Empty query on a kind tab lists that kind for the current faction filter (All factions groups by faction with a heading each, paged).
- The reader (`.waha-reader`) shows a datasheet through `browseView` with an "Enhancements for:" chip row of the faction's detachments above it (default none, so no enhancements section); a detachment as one sheet; a stratagem / army rule / detachment rule / enhancement through `renderRuleDetail`, preceded by a `.waha-reader-from` line "from <detachment> · <faction>" whose detachment part opens that detachment's sheet. Nothing selected shows "Search above, or pick a faction." Opening anything pushes it onto Recently opened.

**Phone (≤820px): single column.** Header sticky; kind tabs scroll horizontally; results fill the screen; opening an item slides to a reader screen with `‹ Back` and a breadcrumb (`Space Marines › Gladius Task Force`). The phone tab bar stays visible and includes a Waha tab between Details and More. Tapping a panel tab from Waha switches to Build first.

## Search index and ranking

Built lazily on first activation after factions load; rebuilt when `App.state.factionsVersion` or the loaded stratagem count changes. Record: `{ kind, key, name, factionName, factionId, detName?, line, hay, ref }`. `hay` is lower-cased `name + keywords + ability names + weapon names` for datasheets, `name + description` for everything else. Kinds: `unit`, `det`, `strat` (detachment + faction + core), `rule` (army + detachment rules), `enh`. Legends units are always indexed; `yaab_show_legends` is Build's roster filter and Waha never reads it.

The query is lower-cased and split on whitespace; every token must match `hay`. Rank: name starts with any token, then name contains, then `hay`-only, then alphabetical. Input is debounced 80 ms. Keys inside Waha: `/` focuses the box (not while typing in another input), `Enter` opens the first visible result, `↑` / `↓` move a highlight through visible rows, `Esc` clears the query. Core stratagems stay visible under a faction filter.

## Back-stack on phones

Views, innermost last: **directory** (empty query, All factions) → **listing** (a query, a faction, or both) → **reader**. Each is a trap on `App.backTrap` so hardware Back steps out one view and only then leaves the mode:

- `mode:waha` (registered by mode-shell), then `waha:listing` the moment the page leaves the directory state (query non-empty OR faction select not `all`), then `waha:reader` when a result opens. After a tile tap then a result open the stack is `[mode:waha, waha:listing, waha:reader]`: Back, Back, Back = results, directory, Build.
- The listing trap's close function returns to the directory (clears the query, sets the select to All, keeps the kind tab). The trap is closed when the user returns to the directory themselves (clearing the last filter, choosing All factions), so Back then leaves the mode. It is never stacked twice (`isTrapped` guard).
- Exit and `deactivate()` leave no stale `waha:*` traps.

## State

`yaab_waha_recent` (localStorage, device-local, never synced): `[{kind, key, factionId, detName?}]`, newest first, max 10, deduped on `kind + key`. Nothing else persists.

## Theming

Tokens only (`--accent`, `--accent-rgb`, `--border`, `--text`, `--text-muted`, `--panel-bg`, `--card-bg`, `--font-display`), so every theme is covered by construction. Rules in `css/waha-mode.css`; the brutalist theme file is not edited for Waha.
