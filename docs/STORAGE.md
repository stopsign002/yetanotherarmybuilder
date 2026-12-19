# Storage

Every persistence key the app reads or writes in the browser. **Wipe carefully:
most of these hold user data.** Game data is not stored here at all: it is
fetched from `data/dataset/` on every load (`docs/DATASET.md`).

Simple get/set of one key goes through `App.store` (`js/app/state.js`; see
`docs/ARCHITECTURE.md`). Server-side counterparts of the synced keys are in
`docs/SYNC.md` and `../api/CLAUDE.md`.

## Where a key lives

| Kind | Meaning |
|---|---|
| **User data** | Cannot be rebuilt. Never invalidate silently. |
| **User pref** | A setting; losing it resets a preference. |
| **Cloud-synced** | Listed in `SYNCED_BAG_KEYS` in `js/app/sync.js` (the state bag), or pushed per army. Follows the account across devices. |
| **Device-local** | Deliberately not synced; describes this device or this tab. |

Keys wiped by Sign out with "also remove data" are `ACCOUNT_LOCAL_KEYS` in
`js/app/sync.js`: `yaab_armies`, every `SYNCED_BAG_KEYS` entry, and the sync
bookkeeping keys (`yaab_sync_known`, `_state_at`, `_queue`, `_owner`, `_parked`,
`_bag_meta`). It is derived from `SYNCED_BAG_KEYS`, so a new synced key is
wiped automatically. Do not re-inline the list at a call site; both sign-out
paths go through `App.Auth.signOut()`.

## IndexedDB: database `yaab`

`js/db.js` (`YaabDB`), `DB_VERSION` = `37`. A version bump drops the
`factions`, `gst` and `gdc` stores in `onupgradeneeded`; `cardBackImages` is
user data and is never dropped.

| Store | Written by | Purpose |
|---|---|---|
| `factions` | nothing on the active path | Empty. The loader fetches `data/dataset/` each load, so there is no faction cache to invalidate and a data or field change needs no `DB_VERSION` bump. `ui/cold-start.js` still reads it as a fallback. |
| `gst`, `gdc` | nothing | Empty legacy stores, created on upgrade and cleared by "Clear cached game data". |
| `cardBackImages` | `YaabDB.images` (`js/db.js`), called by the Cards-mode `ImageStore` | Card-back images uploaded while signed out. User data. Signed-in users keep their library on the server (`docs/CARDS_IMAGES_API.md`). |

## Cache API

| Key | Written by | Purpose |
|---|---|---|
| `yaab-shell-<token>` | `sw.js` | The app shell. The name carries the deployed `?v=` token, and `activate()` deletes every other cache, so exactly one generation exists. Never holds `/api/` or `/data/`. Rules and rotation: `docs/CACHING.md`. |

## localStorage and sessionStorage

All keys carry the `yaab_` prefix (the Cache API entry above is the only
`yaab-` name). "Module" is the file under `js/` that owns the key.

### Armies and the working session

| Key | Store | Module | Purpose | Class |
|---|---|---|---|---|
| `yaab_armies` | local | `army.js` | Saved armies (array of `Army.toJSON()`). `toJSON` must keep `createdAt` and `updatedAt`: sync compares them. An entry may carry `allegiance` and the army `warlordEntryId` (`docs/CONDITIONAL-KEYWORDS.md`); both are absent when unset, so older armies are byte-identical. | User data, cloud-synced per army |
| `yaab_current_army_id` | local | `app/state.js` | Id of the army open on this device. Written by the `App.state.currentArmy` setter, read at boot by `app/index.js` and by sync's placeholder promotion. Falls back to the newest `updatedAt` when the id is gone. | Device-local |
| `yaab_mode` | local | `app/mode-shell.js` | Active top-level mode. Every mode is written; only `build` and `waha` are restored on launch (`RESUMABLE`), Cards and Play fall back to Build. | Device-local pref |
| `yaab_mobile_panel` | local | `app/pwa-install.js` | Last-active mobile tab. | Device-local pref |
| `yaab_details_state` | local | `app/details-persist.js` | Open/closed state of `<details>` boxes (army setup, detachments, KOTC, army rules). | Device-local pref |

### Collection and favourites

| Key | Store | Module | Purpose | Class |
|---|---|---|---|---|
| `yaab_favorites` | local | `app/favorites.js` | Starred unit ids. | User data, cloud-synced |
| `yaab_recents` | local | `app/favorites.js` | Recently viewed unit ids. | User data, cloud-synced |
| `yaab_reserves` | local | `app/reserves.js` | Owned quantity per unit, `{unitId: qty}`. | User data, cloud-synced |
| `yaab_requisitions` | local | `app/requisitions.js` | Wishlist quantity per unit, `{unitId: qty}`. | User data, cloud-synced |
| `yaab_custom_names` | local | `app/custom-names.js` | Named Reserves instances, `{instanceId: {u: unitId, n: name, t: createdAt}}`, each a unit split off the `yaab_reserves` stack. Names on **army** entries are not here: they live on `entry.customName` inside `yaab_armies`. | User data, cloud-synced |
| `yaab_units_view` | local | `app/reserves.js` (shared with `requisitions.js`) | Units-pane view: `'reserves'`, `'requisitions'` or `'all'`. | Device-local pref |
| `yaab_idmig_v1` | local | `app/id-migration.js` | One-shot flag: reserve/requisition unit ids already migrated to slug ids on this device. | One-shot |

### Preferences

| Key | Store | Module | Purpose | Class |
|---|---|---|---|---|
| `yaab_theme` | local | `theme-boot.js`, `app/themes.js` | Theme id: `grimdark`, `brutalist` or `brutalist-dark`. | Pref, cloud-synced (follows the account) |
| `yaab_show_legends` | local | `app/legends-toggle.js`, `app/settings-drawer.js` | Show `[Legends]` units in Build's roster (Waha always shows them). | Pref |
| `yaab_show_allies` | local | `app/allies.js`, `app/settings-drawer.js` | Show allied units on a host faction's roster. Defaults off: only `'1'` turns them on. | Pref |
| `yaab_reduced_motion` | local | `app/settings-drawer.js` | App-level reduced-motion override, in addition to the OS setting. | Pref |
| `yaab_kotc_enabled` | local | `app/kotc.js` | King of the Coliseum checks on/off (`'1'`/`'0'`). Not army data, so it stays out of the YAAB1 export and cloud sync. | Device-local pref |
| `yaab_pwa_dismissed` | local | `app/pwa-install.js` | Install banner dismissed. | Pref |
| `yaab_changelog_seen` | local | `app/changelog.js` | Last `App.CHANGELOG.version` the user opened; drives the red dot on the Updates icon. | Pref |

### Cards, Waha and Play modes

| Key | Store | Module | Purpose | Class |
|---|---|---|---|---|
| `yaab_cards_prefs` | local | `ui/cards-mode.js` (`PREFS_KEY`) | Live Cards-mode settings (the unsaved current state). | Pref, cloud-synced |
| `yaab_cards_presets` | local | `ui/cards-mode.js` | Named snapshots of every card-render setting (colours, typography, layout, back-image id, ...). | User data, cloud-synced |
| `yaab_cards_selection` | local | `ui/cards-mode.js` | Cards deselected in the exporter, per category (units, rules, strats). Unit-card ids are `'u:' + entry.entryId`, stable across reorder, remove and split; rule and strat ids use `'r:'`, `'d:'` and `type::name` forms. | Device-local |
| `yaab_cards_spill` | local | `ui/cards-mode.js` | Manual page-split overrides, `{cardId: [sectionKey, ...]}`, whole sections sent to the continuation card; `cardId` is the same `'u:' + entryId` form. An absent card gets the automatic split. | Device-local |
| `yaab_waha_recent` | local | `ui/waha-mode.js` | Last 10 things opened in Waha, `[{kind, key, factionId, detName?}]`, newest first. | Device-local |
| `yaab_play_view` | local | `ui/play-mode.js` | Play mode's active tab and the last-viewed sheet per army. | Device-local |
| `yaab_play_game` | local | `ui/play-mode.js` | Per-army game tracking: CP and per-entry `{dead, deadAt?}` (`deadAt` orders destroyed units to the end of the list, first killed first). Capped at the 10 most recently touched armies (`MAX_TRACKED_ARMIES`); cleared per army by "Reset game". | Device-local user data |

### Account and sync bookkeeping

| Key | Store | Module | Purpose | Cleared |
|---|---|---|---|---|
| `yaab_auth_session_hint` | local | `app/auth.js` | Cosmetic `{username}` so the top bar can render "signed in" at once on reload. The cookie is the source of truth. | On sign-out |
| `yaab_sync_queue` | local | `app/sync.js` | FIFO of pending `{op, id?, ts, mutationId}` operations, coalesced on enqueue. | Drained as ops succeed; on sign-out |
| `yaab_sync_known` | local | `app/sync.js` | `{armyId -> updated_at}` last seen on the server; drives last-write-wins push/pull. | On sign-out |
| `yaab_sync_state_at` | local | `app/sync.js` | Timestamp of the last successful state-bag push. | On sign-out |
| `yaab_sync_owner` | local | `app/sync.js`, `app/auth.js` | Username that owns the synced local data on this device. Signing in as a different user triggers the keep/remove dialog instead of a merge. | When the owner's local data is removed |
| `yaab_sync_parked` | local | `app/sync.js` | Ops removed from the queue after a permanent 400, 403, 404 or 413, kept for inspection. | On sign-out |
| `yaab_sync_bag_meta` | local | `app/sync.js` | Per-key timestamps `{key -> ts}` for the state bag, so the bag merges key by key before a push instead of whole-blob last-writer-wins. | On sign-out |
| `yaab_flash_toast` | **session** | `app/sync.js`, `app/auth.js` | One toast to show after the reload that the owner-mismatch or Remove-data dialog triggers. | Consumed on next load |
| `yaab_signed_out_banner` | **session** | `app/signed-out-banner.js` | `'1'` once the "You're signed out in this browser" strip was dismissed. Per tab on purpose, so a new tab or app launch shows it again. | When the tab closes |

### Legacy keys

| Key | Store | State |
|---|---|---|
| `yaab_factions` | local | `storage.js` still defines `saveFactionData`/`loadFactionData`, but nothing calls them. Kept for back-compat. |
| `yaab_deployments` | local | No module reads or writes it (the deployment planner was deleted). Still in `SYNCED_BAG_KEYS`, so a value left on a device is still pushed and pulled. |
| `yaab_crusade_rosters` | local | No writer (Crusade was removed). Still in `SYNCED_BAG_KEYS`. |
| `yaab_points_overrides` | local | No writer (points overrides were removed). Still in `SYNCED_BAG_KEYS`. |
| `yaab_play_tab`, `yaab_match_state` | local | `ui/play-mode.js` only `removeItem`s them on first Play load (cleanup of the removed Match tab). |
| `yaab_bsdata_filelist_10e_v1` | session | `ui/cold-start.js` reads it and the cold-start Retry button removes it; nothing writes it any more. |

`yaab_img` in `ui/detail.js` is a `window.open` target name, not storage.

## Clearing from the UI

Settings drawer, "Clear cached game data" (`app/settings-drawer.js`): clears the
IndexedDB `gdc`, `factions` and `gst` stores, calls `BSData.clearCache`, deletes
every Cache API entry, then reloads. The service worker stays registered and the
`localStorage` keys above are untouched, so no user data is lost.
