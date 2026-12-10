# DATASET.md — yaab game-data pipeline (contract)

The game data is built by `app/pipeline/`, outside the browser and outside git,
into one JSON file per faction under `app/data/dataset/`. A build produces a
**candidate**; nothing goes live until a person runs `yaab-data approve`. A
candidate is reviewed on the live site with `?data=candidate:<id>` (§9). The
design rationale (why GDC + MFM, why no corrections layer) is in §3 and in
`docs/DECISIONS.md`.

This file is the one pipeline doc: unit shape (§1), layout (§2), source
ownership and the points/attachment rules (§3), intermediate formats (§4), the
alias table (§5), the validator (§6), the loader (§7), the CLI (§8), parity
acceptance (§9), the daily job and its couplings (§10), source lineage and the
pending app extraction (§11). Wargear option rules: `docs/WARGEAR-RULES.md`.

## 1. The one output: faction files in the renderer shape

The browser consumes the array `BSData.loadAllFactions()` returns. The dataset
is that array serialised, one JSON file per faction. The reference is the
**golden set**, a dump of the output the browser used before the pipeline
existed: `~/sites/base/yaab-data/golden/<factionId>.json` (34 files, `_index.json`
lists ids, names and counts). Builders target it; the parity harness diffs
against it; the loader does nothing but fetch the files. When the golden set and
this document disagree, the golden set wins. The JSON Schema is
`pipeline/schema/faction.schema.json`.

Keep every key, even when empty.

**Faction:** `factionName, _factionId, filename, unitCount, units, armyRules,
detachments, linkedCatalogues, _source` (always `[]` for `linkedCatalogues`;
`_source` is `gdc+mfm`), plus `alliedRules` and `allyUnitCount` (allied rows
attached from the pinned 40kdc snapshot) and `_retiredDetachments` (names of
40kdc detachments GW no longer lists; saved armies that reference one fall back
to "no detachment selected"). `armyRules` is `[{ name, description, source }]`.

**Unit:** `id, name, type, chapterBadge, role, transportCapacity, stats,
modelStats, invulnSave, invulnNote, weapons, abilities, wargearAbilities,
wargearProfile, keywords, wargearOptions, points, pointsOptions, squadOptions,
ordinal, description, isLegends, _unpriced, attachmentRole, gdcLeadBy,
_mfmPoints, _provisional, gdcLoadout, gdcWargear, gdcComposition,
gdcMeleeWeapons, gdcRangedWeapons`. Allied rows add `_factionId`, `_allyOf`,
`_allyNoEnhancements`.

- `type` is `"unit"`; `role` comes from the keywords; `wargearOptions` is
  always `[]` (the structure lives in `wargearProfile`, below).
- `stats` is the FIRST stat profile and equals `modelStats[0]`. `modelStats` has
  one row per distinct statline (multi-profile units such as Marneus Calgar +
  Victrix Honour Guard carry two or more). An Objective Control that parses
  negative is written `'-'`.
- `invulnSave` is e.g. `"4+"`; `invulnNote` is the footnote text.
- `weapons` are plain objects `{ name, _typeName, Range, A, S, AP, D, WS|BS }`
  with `_keywordDefs` where the weapon has keywords. `abilities` are
  `{ name, description, isCore, id }`.
- `description` is always `''` (kept for the shape).
- **Two weapon consumers.** `gdcRangedWeapons` / `gdcMeleeWeapons` are GW's
  numbers as printed; the card renderers (`js/ui/detail.js`,
  `js/ui/cards-mode.js`) read them. `weapons` is the structured copy the
  calculators read (`damage-calc.js`, `list-coach.js`, `matchup.js`,
  `analytics.js`, `synergy.js`, `deployment-planner.js`). Both are built from
  the same GDC rows, so they cannot diverge; keep both.
- **Points (11e is two-dimensional: squad size AND army ordinal).**
  `squadOptions` is `[{ pts, models }, ...]`, one BASE cost per distinct squad
  size, sorted ascending; `pointsOptions` is the sorted unique base costs and
  `points` the lowest. `ordinal` is `{ fromCount, surcharge }` or `null`: from
  the `fromCount`-th copy in an army each copy costs a flat `surcharge` more
  (always two tiers). The builder derives it from MFM's `unit_count_min` /
  `unit_count_max` bands (`parsePoints` in `build.mjs`). `js/army.js`
  `getEntryPoints` / `getEntryOrdinalSurcharge` charge it (counted across all
  entries of a datasheet) and `js/ui/detail.js` shows a two-band note.
- `_unpriced` is `true` when MFM has no row for the unit; such a unit is also
  `isLegends: true`, so it is hidden by default rather than offered at 0 pts.
  `_mfmPoints` is true when the price came from MFM; `_provisional` is true when
  it fell back to GDC's own `points`.
- `attachmentRole` is `'leader'`, `'support'` or `null`; `gdcLeadBy` is the list
  of unit names it can attach to (§3).
- `_allyNoEnhancements` (allied rows) is `true` when every allied rule granting
  the row says it cannot take Enhancements; `js/ui/detail.js` then offers none.
- `wargearProfile`: `rules, unparsed, modelsBySize, defaultsBySize,
  defaultsByModel, itemCosts, defaultCostBySize, alwaysCost` (§3
  "wargearProfile"). `alwaysCost` is a flat per-squad wargear price charged on
  every copy; only ids in the validator's `ALWAYS_COST_ALLOWLIST` (today the
  Victrix Honour Guard banner) may carry one.

**Detachment:** `name, rules, enhancements, _factionId, id, points,
dispositions, stratagemIds, gdcStratagems`, plus `_gdcFactionTag` on Space
Marine factions (GW's own per-detachment chapter tag: `Adeptus Astartes` means
any chapter may take it, anything else names its chapter;
`js/app/detachment-picker.js` groups by it). `gdcStratagems` is the stratagem
list as GDC prints it; `stratagemIds` are 40kdc ids when a join exists, else
`gdc:<slug>`. A stratagem's secondary effect is appended to its text as
`+<cost> CP — Or: <effect>` (cost omitted when 0); control characters in GDC
text are stripped. `js/ui/faction-rules.js` renders the list.

**Stratagem:** `name, cp, phase, phases, turn, timing, type, description,
source`. **Enhancement:** `name, pts, description, keywords` (+ `id`). GDC prints
the enhancement cost as a string; the builder parses it.

The shape is a contract every renderer consumes: do not break it. Factions are
fetched from `data/dataset/` on every load, so changing a field needs no
`DB_VERSION` bump.

## 2. Layout

```
app/pipeline/                      (in git, hidden by Caddy under /pipeline/*)
  sources.json                     pinned inputs: gdc repo+ref+snapshotDir, 40kdc sha, MFM base URL,
                                   core-rules pin (path + md5), 40kdc ability index (path + md5)
  aliases.json                     the only hand file: name joins (see §5)
  extract/gdc.mjs                  28 GDC files → work/gdc.json
  extract/mfm.py                   MFM site → work/mfm.json (name-keyed, no 40kdc)
  extract/dc.mjs                   pinned 40kdc checkout → work/dc.json
  build.mjs                        work/*.json + aliases → candidate
  wargear-rules.mjs                datasheet wargear text → structured rules (docs/WARGEAR-RULES.md)
  validate.mjs                     schema + invariants + parity → report.json
  parity.mjs                       dataset-vs-dataset diff (validate.mjs imports it)
  parity-accepted.json             parity FAIL items a person has accepted (§6.5)
  report.mjs                       human diff vs current → report.md (+ mail body)
  yaab-data                        bash CLI: build | validate | report | approve | rollback | list | preview
  schema/faction.schema.json       JSON Schema for one faction file
  tests/                           wargear-rules.test.mjs, wargear-coverage.mjs, fixtures
app/data/gdc/11th/gdc/             committed GDC snapshot: the default GDC input (see §10 "Known gap")
app/data/dataset/                  gitignored, served, generated: never hand-edit
  current/<factionId>.json         what the live app loads
  current/manifest.json
  candidate/<id>/...               same layout; `?data=candidate:<id>` previews it
  previous/<ts>-<id>/              last 5 replaced datasets, for rollback
~/sites/base/yaab-data/
  work/                            extractor outputs, scratch
  cache/mfm/                       MFM page cache
  golden/                          the reference dump (§1)
  checkouts/40kdc-data             the pinned 40kdc checkout (a plain copy carrying a `.sha` file)
  checkouts/abilities-index.json   pinned 40kdc ability-text index (fallback text)
  core-rules.json                  pinned core-rules glossary (Deep Strike, Deadly Demise X, …)
```

Candidate id: `YYYYMMDD-HHMM-<gdcDataVersion>-<md5 of the dataset, 8>`.
`manifest.json`: `{ id, builtAt, sources: { gdc: {version, updated, files},
mfm: {fetched, unitsPriced, wargearPriced}, dc: {sha} }, factions: [{id, name,
units, detachments}], md5 }`.

The host has no node: every `.mjs` runs as
`docker run --rm --user <uid:gid> -v <app>:/app -v ~/sites/base/yaab-data:/work -v <app>/data/dataset:/dataset -w /app/pipeline node:22-slim node <script>`
(`node_run` in `yaab-data`). `mfm.py` runs with the host `python3` (stdlib only).

## 3. Source ownership (the builder's only rule)

GDC (GW's own app data, extracted by Game Datacards) and the MFM site (GW's
official points document) are the primary sources. GDC is what GW's app renders
from, so upstream GDC is codex-current within a day of a release (yaab builds
from a committed snapshot of it that is not refreshed automatically: §10, #138); the community-maintained
40kdc data lags codex drops by weeks and carried 10e leftovers (phantom
abilities, 10e weapon profiles, stale keywords and leader links, whole
detachments with the wrong stratagems). 40kdc is therefore a pinned snapshot
that fills only what GDC has no structured form of (wargear option structure,
allied rules, force dispositions, game-mode flags).

| Field group | Owner | Fallback / cross-check |
|---|---|---|
| datasheet set, names, keywords, `isLegends`, `role`, `type`, `transportCapacity`, `attachmentRole` | GDC `datasheets` (`imperialArmour` → legends flag; `role` from keywords) | — |
| `stats`, `modelStats`, `invulnSave`, `invulnNote` | GDC `stats`, `abilities.invul`, `abilities.damaged` | — |
| `weapons`, `gdcRangedWeapons`, `gdcMeleeWeapons` | GDC `rangedWeapons`/`meleeWeapons` | — |
| `abilities`, `wargearAbilities` (text included) | GDC `abilities.*` (core/faction/other/wargear/special/primarch) | pinned 40kdc ability index for name-only faction abilities and 40kdc-only Legends sheets |
| `gdcLeadBy` | GDC `attachesTo` | `leader` prose |
| `gdcLoadout`, `gdcWargear`, `gdcComposition` | GDC prose fields | — |
| `points`, `pointsOptions`, `squadOptions`, `ordinal`, `_mfmPoints`, `_unpriced`, `wargearProfile.itemCosts/defaultCostBySize/alwaysCost` | **MFM** (`work/mfm.json`) | GDC `points` only when MFM has no row; then `_provisional: true` |
| `detachments[].name/id/points/dispositions`, `rules`, `enhancements`, `gdcStratagems`, `armyRules` | GDC `detachments`, `rules`, `enhancements`, `stratagems` | — |
| `wargearProfile.rules/unparsed` | GDC datasheet `wargearOptions` groups, parsed by `pipeline/wargear-rules.mjs` | GDC `wargear` prose (`gdcWargear`) for a sheet with no groups; 40kdc options (ids `-wr-dc<k>`) for a sheet with neither |
| `wargearProfile.defaultsByModel/defaultsBySize` | GDC "equipped with" lines (`gdcComposition`, then `gdcLoadout`) | GDC "Default Wargear" groups, then 40kdc defaults |
| `wargearProfile.modelsBySize`, `wargearOptions` | 40kdc pinned (`work/dc.json`) joined by alias | — |
| `alliedRules`, allied unit rows, `dispositions` text, game-mode filtering | 40kdc pinned | — |
| `stratagemIds` | 40kdc ids when a join exists, else synthesised `gdc:<slug>` | — |
| `chapterBadge`, SM chapter factions | chapter factions are separate GDC files; the builder emits the same 34 faction ids as the golden set | — |

There is **no corrections layer**: no overlays, no hand text, no stat or points
fixes. `aliases.json` may only map names. A wrong value is a source bug, fixed
upstream or accepted as-is; never patched here.

**Unit ids are stable.** `build.mjs` keeps a unit's id from `data/dataset/current/`
when the unit has no 40kdc join, so saved armies, reserves and favourites keep
resolving; only a brand-new sheet gets the GDC slug.

### Points: MFM is the only oracle

Unit base costs, size bands, ordinal surcharges and per-item wargear prices
exist only in the MFM; a codex datasheet prints wargear with no costs at all.
When GDC, 40kdc or any community source disagrees about a price (GDC marks the
Meganobz Killsaw group free, MFM prices it +5), that source is wrong; it is not
a conflict to research. An item cost is **per item taken, including defaults**
(a Terminator Assault Squad pays +5 per thunder hammer it keeps; swapping it for
free claws refunds it). A wargear selection's `pts` is therefore a **net delta**
and can be negative; `js/army.js` floors the entry's wargear sum at 0
(`getEntryCopyWargearPts`).

**Known traps** (each once dropped data while the match rate still read 1.0, so
check `unitsPriced` in the manifest after touching `extract/mfm.py`):

- Changed prices print with a marker: `▼ (-10) 65 pts` / `▲ (+15) 275 pts`;
  the parser must read the number after the marker.
- The price rows are an RSC payload; rows are split with `json.JSONDecoder.raw_decode`
  because delimiting on "the next row" loses any row followed by a scalar row
  such as `8:null`.
- The MFM site hides Legends units unless the request carries the cookie
  `isLegendsDisplayed=true` (what its "Show Legends" toggle sets), so `mfm.py`
  makes a second pass with it. Without that pass Legends units silently go
  unpriced.
- Normalise U+2010–2015 and U+2212 to `-` before any numeric comparison against
  GDC text (GDC's minus is U+2011). `build.mjs` `nk()` does this for name joins.

### Attachments

GDC `attachesTo` is the source of `gdcLeadBy`. It lists EVERY target, typed
`leader` or `support`: GDC types some Leader rows (Bannernob, Bigboss, Mek,
Painboss, Painboy, Runtherd, Weirdboy) `support`, so filtering on `leader`
alone unattaches them. The role lives in `attachmentRole`. An empty list means
"attaches to nobody" (Ghazghkull Thraka, Mozrog Skragbad and the Beastboss on
Squigosaur lead nothing in 11e); the builder reads the bold unit names out of
the datasheet's `leader` prose only when `attachesTo` yields no target. Target names are mapped to the
local unit name where one matches (GW calls a squad "Prosecutor Squad", the
local unit may differ).

The MFM is the owner's oracle for Leader/Support attachments as well as points:
each unit block carries a `LEADER` or `SUPPORT` line followed by the
comma-separated target names. Nothing in the pipeline reads it; it is a manual
cross-check. To read it:

- Render the page and take `document.body.innerText`. The attachment strings
  sit behind `$L<id>` lazy references in the RSC payload and are absent from
  the raw HTML, so a regex scrape silently returns nothing.
- The list is scope-dependent: with "Show Legends" ON it also contains Legends
  targets (and unit price blocks), so audit against Legends-ON, which matches
  yaab's own Legends toggle. Assert the click took effect.
- Target names are ALL-CAPS like unit headers; the line right after
  `LEADER`/`SUPPORT` is always the target list, never a new unit.
- Fold names for comparison: lower-case, strip apostrophes and every
  non-alphanumeric run.

### Detachments

A faction's detachments are GDC's, from its own file. Space Marine chapter
factions also take the parent `space_marines` detachments tagged
`Adeptus Astartes` or with their own chapter's name; vanilla Space Marines take
all of them. Combat Patrol detachments (40kdc game mode) are left out. 40kdc
detachments GW no longer lists are recorded in `_retiredDetachments`. A
detachment's `id` is the 40kdc id when one matches by name, else `gdc:<id>`.

### wargearProfile

Contract: `docs/WARGEAR-RULES.md` (§1 rule shape). Built in `build.mjs`
`wargearProfile()`:

- **rules[]** come from the raw GDC datasheet's `wargearOptions` (carried
  untouched in `work/gdc.json`): ordered groups `{instruction: {en}, options:
  [{name: {en}, cost}]}`. A "Default Wargear" group is a model type's default
  loadout; every other group's instruction is parsed into one rule (several for
  "■" clauses, a second "If this unit contains…" paragraph, or a compound bullet
  header, ids `-wr-<g>.<k>`). Rule id `<unit>-wr-<g>`, g = 1-based index of the
  non-default group after dropping exact duplicate instructions. Choices come
  from the instruction's own list when it prints one (that is the only place
  bundles like "1 autopistol and 1 chainfist" and counts like "2 heavy
  bolters" exist); otherwise from the group's options. Item names are
  canonicalised against the group's option names, then the sheet's weapons and
  wargear abilities. **The rule's model comes from its prose, not from the
  Default Wargear block it sits under** — GDC files Nob, Gun Servitor and
  Troupe options under another model's block. `unit.gdcWargear` (GDC's
  flattened `wargear` field) is the fallback for a sheet with no groups
  (`log.wargearFromProse`) and a cross-check (`log.wargearProseOnly`: a prose
  line no group carries); a footnote only the prose carries (Inquisitorial
  Agents, Catachan Command Squad) is still applied.
- Optional rule fields beyond §1, emitted only when set: `forbids` (model must
  NOT carry any of these; also linked into `exclusiveWith` when another rule
  hands that item out), `nModel` (per_n counts only this model type: "For every
  5 Inquisitorial Agents"), `picks` (choices each taking model may make: "up to
  two of the following"; cap × picks), `distinct` (no duplicate choice on one
  model), `choiceMax` (+ `choiceMaxN`): unit-wide limit per choice, ×
  floor(size / choiceMaxN) when set ("once per unit unless it contains 20
  models, in which case twice" = `choiceMax 1, choiceMaxN 10`). `condition` may
  carry `maxModels` as well as `minModels` ("9 or fewer", "contains 10
  models" = both). An item may carry `count` (> 1) for "2 heavy bolters".
- **unparsed[]**: instructions the grammar cannot represent (an OR between
  replaced items, "three of the following", "For each Helbrute fist", "You can
  select one of the following options" with whole sentences as options).
  Listed per unit in `log.wargearUnparsed`; never dropped.
- **defaultsByModel** `{ "<model>": [{id, name, count}] }` (per one model) and
  **defaultsBySize** (summed over `modelsBySize`) come from the GDC "equipped
  with" lines so defaults and rules share names; Default Wargear groups (when
  there is one per composition entry) and 40kdc defaults are fallbacks.
- **itemCosts**: MFM; a GDC option `cost > 0` fills an item MFM does not price
  (`log.wargearCostFromGdc`), MFM wins where both do (`log.wargearCostDisagree`).
- Item ids: the id MFM's cost sits under, else the 40kdc id for that printed
  name, else `kebab(name)`. Names matching no weapon or wargear ability are
  still emitted and logged (`log.wargearItemUnmatched`).
- Tests: `node --test 'pipeline/tests/*.test.mjs'` (fixtures frozen from real
  sheets). Coverage report: `node pipeline/tests/wargear-coverage.mjs [--list]`
  (groups turned into rules, needs `/work/work/gdc.json`; `--prose` measures
  the fallback). Both run in `node:22-slim` with the app at `/w` and
  `~/sites/base/yaab-data` at `/work`.

## 4. Intermediate formats

`work/gdc.json`: `{ version, updated, factions: { "<gdc file id>": { file, name,
datasheets: [raw GDC datasheet with `_slug`], stratagems, enhancements,
detachments, rules } } }` — raw GDC records, plus a `_slug` (lower-kebab of the
English name) on every record. No reshaping beyond that. The default input is
the committed snapshot `data/gdc/11th/gdc/<file>.json`; `extract/gdc.mjs --from
remote` fetches `sources.json` `gdc.rawBase` instead (§10 "Known gap").

`work/mfm.json`: `{ fetched, pages: n, units: { "<mfm faction slug>|<mfm unit
name>": { points: [{cost, models, unit_count_min, unit_count_max}], items:
{ "<item name as printed>": pts } } }, meta: { unitsPriced, wargearPriced,
unmatchedRows } }`. Keyed by what MFM prints; no 40kdc ids anywhere.
`extract/mfm.py` exits 2 when its sanity gate fails and 3 on a fetch/parse
failure; pages are cached for 6 hours in `yaab-data/cache/mfm`.

`work/dc.json`: `{ sha, factions: { "<40kdc faction id>": { units: { "<unit id>":
{ name, wargearProfile-inputs (options, budgets, compositions, defaults),
weapon/wargear names the options reference } }, alliedRules, forceDispositions,
detachments: { "<id>": { name, stratagem_ids, enhancement_ids, game_modes } } } } }`.
The sha is `DC_SHA`, else the checkout's `.sha` file, else `.git/HEAD`;
`sources.json` pins it.

## 5. aliases.json

```json
{ "factions": { "<gdc file id>": { "factionId": "<golden _factionId>", "mfm": "<mfm faction slug>", "dc": "<40kdc faction id>" } },
  "units":    { "<factionId>/<gdc _slug>": { "mfm": "<mfm unit name>", "dc": "<40kdc unit id>" } },
  "items":    { "<factionId>/<gdc _slug>/<item slug>": "<mfm item name>" } }
```

Faction entries may also carry `unitsInto` (a chapter file whose datasheets live
under `adeptus-astartes`), `alsoFactionIds`, `mfmAlso` (further MFM pages to
search) and `dcAlso` (further 40kdc faction dirs for shared chassis); unit
entries may carry `dcFaction`. The file's `_comment` is the field reference.

Default join is the normalised name (lowercase, strip apostrophes and
punctuation, drop a leading article). An alias is needed only where that fails
(a GW rename, a name MFM prints differently). `validate` reports a stale alias.
A GW rename that no alias bridges shows up as missing data, not wrong data.

## 6. Validator (`validate.mjs`, exit 1 on any failure)

1. Schema: every faction file validates against `schema/faction.schema.json`.
2. Coverage: every unit has ≥1 `modelStats` row with M/T/SV/W/LD/OC; every
   non-Legends unit has ≥1 weapon or ≥1 ability; every detachment has ≥1 rule
   with text and ≥1 stratagem; every enhancement has text.
3. Pricing: `points` and `squadOptions` equal the MFM row for every priced
   unit; every MFM row joins a unit or is listed in `report.unpricedMfmRows`;
   `_unpriced` units are listed; `alwaysCost > 0` only for ids in
   `ALWAYS_COST_ALLOWLIST`.
4. Joins: every alias resolves; every `gdcLeadBy` target names a unit in the
   faction (or an ally). Wargear prose the rule parser could not read is
   LISTED as `wargear-unparsed` (shown as text in the picker, not enforced),
   never a FAIL; so are `wargear-prose-not-in-gdc-groups`,
   `wargear-rules-from-prose-fallback` and `wargear-cost-mfm-vs-gdc`.
5. Parity vs `current/` (or the golden set when none exists): per-faction unit
   counts, per-unit `points`/`squadOptions`/`ordinal`, `modelStats` rows,
   weapon names, ability names, keyword sets, detachment names, stratagem and
   enhancement counts. Every difference goes in `report.parity[]` with a
   category. FAIL categories (`FAIL_CATS` in `parity.mjs`): `unit-missing`,
   `points-differs-from-mfm`, `stat-rows-lost`, `weapons-lost`, `text-lost`
   (had text, now empty), `ability-missing`. LISTED categories (build passes):
   `points-changed`, `text-changed`, `ability-renamed`, `keyword-changed`,
   `extra-unit`, `extra-weapon`, `extra-ability`, `strat-count-changed`,
   `enh-count-changed`, `det-missing`, `det-extra`, `stat-row-renamed`,
   `id-changed`. A FAIL item is waived only when it appears in
   `pipeline/parity-accepted.json` (category, faction, unit, value, reason);
   `node validate.mjs <id> --write-accepted` regenerates that file from a
   candidate's FAIL items and is for a reviewed cutover only, never the daily
   run.
6. Freshness: GDC `compatibleDataVersion` and MFM `unitsPriced` not lower than
   the current manifest's; the pinned core-rules glossary loaded and matches its
   `sources.json` md5.

## 7. Loader (browser)

`js/data/dataset-loader.js` reads `?data=candidate:<id>` (else `current`),
fetches `data/dataset/<which>/manifest.json`, then the faction files (all 34, in
parallel), and installs them as `window.BSData.loadAllFactions()` resolving to
the array. It does no merging, overlaying or fixing. It also installs the two
small surfaces renderers still call: `WahapediaParser._internal.foldKey`
(`js/app/attachments.js`) and a `window.DC.abilityText` / `DC.abilities.get`
glossary store derived from the dataset's core abilities, weapon
`_keywordDefs` and `App.CORE_STRATAGEMS` (`js/ui/glossary.js`).
`window.YAAB_DATASET` holds the loaded manifest. `js/gdc.js` is an empty stub
nothing calls. `sw.js` leaves `/data/` alone and Caddy serves `/data/dataset/*`
with `no-cache`, so an approve is visible on the next load.

## 8. CLI (`app/pipeline/yaab-data`)

`build` (extract all → build → candidate dir, prints id) · `validate <id>` ·
`report <id>` (writes `report.md`; `--mail` sends it via the mailer only when
the candidate differs from current) · `approve <id> [--force]` (refuses unless
the candidate's `report.json` is ok; copies current → `previous/`, candidate →
`current/` atomically under a lock, prunes `previous/` to 5) · `rollback [<n>]`
(1 = newest previous; the replaced current is kept in `previous/`) · `list` ·
`preview <id>` (prints the URL). `--app <path>` selects the tree whose
`data/dataset/` is read and written: `approve` and `rollback` default to the
live app (`~/sites/sites/yetanotherarmybuilder/app`), every other command to
the tree the script lives in. Pipeline code always comes from the tree the
script lives in.

## 9. Parity acceptance (reviewing a candidate)

A candidate is acceptable when it has zero un-waived items in the FAIL
categories of §6.5 and every LISTED item is attributed to GDC or MFM being the
owner (a GDC wording change, an MFM price move). Then it is loaded on the live
site with `?data=candidate:<id>` (`yaab-data preview <id>` prints the URL) and
compared with current in the browser on a fixed set of armies
(`scripts/verify/dataset-parity.mjs`, `CANDIDATE=<id>`) before approving. Part 2
of that script writes to the fixture account, so it signs in once per origin
(login gate: `docs/AUTH-GATE.md`).

## 10. Daily job and couplings

`~/sites/base/yaab-data-daily.sh` runs from cron at 05:25 UTC. It holds
`~/sites/base/.yaab-data.lock` (a second run skips), then: `yaab-data build` →
discard the candidate silently when its md5 (the last id segment) equals
current's → `validate` → the **cards guard** (`~/sites/sites/cards/scripts/check-dataset.sh
<candidate dir>`, informational: its output is appended to `report.md` under
`## Cards`) → `report` → mail. The mail goes out only when the candidate
differs from current, subject `[yaab data] candidate <id>: …`, prefixed
`[CARDS BREAKS]` when the guard failed, and it carries the approve command.
**The job never approves.** Not approving is the pause; there is no freeze file.
Log: `~/sites/base/yaab-data.log`; a failed build logs `BUILD FAILED`.
`YAAB_DATA_NO_MAIL=1` writes `report.md` without mailing.

Couplings (each breaks silently if the pipeline moves):

- `health-sweep.py` watches `yaab-data.log` for staleness (1.5 days).
- `bug-fixer.py` smoke-gates every unattended fix on `~/sites/base/dataset-dump.mjs`,
  which checks that every script `index.html` loads parses and that
  `data/dataset/current/` still yields ~34 factions with intact statlines.
- Backup: `data/dataset` is not in git and not in the config tarball; the
  media leg is its only copy (`MEDIA_GLOBS` in `~/sites/base/backup.env`
  carries `app/data/dataset/current`, uploaded with `rclone copy`). `previous/`
  and `candidate/` have no off-box copy.
- The cards site serves the approved dataset from yaab's tree at
  `/data/dataset/*`, so **approve and rollback change what cards shows too**;
  `~/sites/sites/cards/scripts/drift-check.sh` (05:40) files issues when yaab
  files cards ported change.
- Caddy serves `/data/dataset/*` with `no-cache` and hides `/pipeline/*`
  (`~/sites/base/conf.d/yetanotherarmybuilder.caddy`).

**Known gap (issue #138).** `extract/gdc.mjs` defaults to `--from snapshot`,
reading the committed `app/data/gdc/11th/gdc/` copy, and neither `yaab-data
build` nor the daily job passes `--from remote` or refreshes that copy. A new
GDC data version therefore never reaches a candidate until someone updates the
snapshot by hand.

## 11. Source lineage; pending app extraction (PR #135, not live)

**Only three independent lineages exist for 11e data**: (1) GW's official app
dump (`com.gamesworkshop.w40k` `assets/dump.json`) → GDC, 40kdc-data,
ListForge; (2) BSData hand-authored catalogues → New Recruit, GrimSlate (one
voice, not two); (3) Wahapedia's hand-curated 11e data (independence probable,
not proven; its CSV export is genuine 11e, earlier exports were 10e). GW's MFM
site and faction-pack PDFs sit above all three. Consequences: GDC agreeing with
40kdc is NOT corroboration (same source, a GW-side error is invisible to both);
right after a codex drop GDC updates within a day while the community sources
lag for weeks, so their agreement with the old values proves nothing; GDC
datasheets are matched by normalised name, so a GW rename shows up as missing
data, not wrong data. **In use:** GDC + MFM are primary, 40kdc is a pinned
snapshot (`pipeline/sources.json`), BSData is not used.

**Unit ids come from `data/dataset/current/`.** A build in a tree with no
`current/` (a fresh worktree) slugs 7 Custodes ids differently and looks like a
regression; test against a copy of the real `current/`.

### Pending — not live (PR #135, branch `app-extract`, draft)

Own pipeline replacing GDC: `apkeep` (APKPure, `-o acknowledge_dangers=true`;
the package is never run) → `.xapk` → base APK → `assets/dump.json` (plain
JSON, 131 tables, `metadata.data_version`; app release = data version, old
versions stay downloadable as `app@version`) → `extract/app.mjs` → GDC-shaped
records. Parity at data version 995 is exact: GW's one mismatched tag
(`+1<b>S</s>`, which GDC hand-fixed) is repaired by a generic markup rule in
`app.mjs` (branch DATASET.md §11.4). The dump store
`~/sites/base/yaab-data/app-dumps` is seeded (2.6.0–2.8.1, data 946–995), and
`yaab-data build --source app --app <live app>` run from the worktree
`~/yaab-worktrees/app-extract` builds a candidate through this path today.

**The app has no runtime data channel** (#141, checked on 2.8.1 / data 995): it
seeds its database only from the bundled `assets/dump.json`, and its own
network code covers battles (`api.w40k.apps.warhammer.com/battles/`), roster
upload, entitlements/subscriptions and sign-in, with no content host. So
dataslate rules reach the app only in a store release, and a dataslate can
show in MFM points days before the app path sees its rules. Re-check a new
release with `python3 -I scripts/app-channel-scan.py <package.xapk>`.

Go-live checklist (owner says go first): merge #135 (it conflicts with main);
swap in `~/sites/base/yaab-data-daily.sh.staged-app-extract`; add `backup.sh`
excludes for `sites/base/yaab-data/{app-dumps,bin,scratch}`; mirror both to
server-cron; update the site CLAUDE.md and `~/sites/CLAUDE.md`.
Follow-ups: #131 native build from the tables, #132 core rules from the dump,
#133 signature check + second source, #134 `scripts/verify/dataset-parity.mjs`
part 2 and the login gate.
