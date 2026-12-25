# DATASET.md — yaab game-data pipeline (contract)

The game data is built by `app/pipeline/`, outside the browser and outside git,
into one JSON file per faction under `app/data/dataset/`. A build produces a
**candidate**; nothing goes live until a person runs `yaab-data approve`. A
candidate is reviewed on the live site with `?data=candidate:<id>` (§9). The
design rationale (why GW's own app data + MFM, why no corrections layer) is in
§3, §11 and `docs/DECISIONS.md`.

This file is the one pipeline doc: unit shape (§1), layout (§2), source
ownership and the points/attachment rules (§3), intermediate formats (§4), the
alias table (§5), the validator (§6), the loader (§7), the CLI (§8), parity
acceptance (§9), the daily job and its couplings (§10), source lineage and the
app extraction that supplies the datasheet records (§11). Wargear option rules: `docs/WARGEAR-RULES.md`.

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
wargearProfile, keywords, chapterKeywords, conditionalKeywords, allegiance, wargearOptions, points, pointsOptions, squadOptions,
ordinal, description, isLegends, _unpriced, attachmentRole, gdcLeadBy,
_mfmPoints, _provisional, gdcLoadout, gdcWargear, gdcComposition,
gdcMeleeWeapons, gdcRangedWeapons`. Allied rows add `_factionId`, `_allyOf`,
`_allyNoEnhancements`.

- `type` is `"unit"`; `role` comes from the keywords; `wargearOptions` is
  always `[]` (the structure lives in `wargearProfile`, below).
- `chapterKeywords` is `{ <faction keyword>: [keyword, …] }`: keywords the unit
  has only in that faction's army, `{}` for most units. The key is the faction
  keyword as GW prints it, which is the tail of the chapter's `factionName`
  (`Dark Angels`). A Space Marines datasheet is one row shared by every
  chapter, so these cannot go into `keywords`: a Captain in Terminator Armour
  is DEATHWING only in a Dark Angels army. `js/app/effective-keywords.js`
  (`App.effectiveKeywords`) adds the army chapter's list to an entry's
  keywords. Source: §11.4 "Conditional keywords".
- `conditionalKeywords` is `[{ keyword, detachment, allegiance, warlord }]`
  (`[]` for most units): keywords the unit gains only by the player's
  choices. Each condition is a name or `null`, and every non-null one must
  hold: `detachment` (a detachment name) is among the army's selected
  detachments, `allegiance` is the option the entry picked from the unit's
  `allegiance` group, `warlord` is the datasheet name of the army's warlord.
  `allegiance` is `null` or `{ group, mandatory, detachment, min, max,
  options: [{ name, wargear }] }`: the unit's allegiance group (Mark of Chaos,
  Daemonic Allegiance, Steel Hammer / Subterranean Assault / Houndpack Lance
  Keywords). A group with a `detachment` exists only while that detachment is
  selected; `min`/`max` are GW's limits on how many units of the army take an
  option; `wargear` names the weapon the option equips (Soul Grinder). The
  builder applies both through `App.effectiveKeywords`; the contract is
  `docs/CONDITIONAL-KEYWORDS.md`. Source: §11.4 "Conditional keywords".
- `stats` is the FIRST stat profile and equals `modelStats[0]`. `modelStats` has
  one row per distinct statline (multi-profile units such as Marneus Calgar +
  Victrix Honour Guard carry two or more). An Objective Control that parses
  negative is written `'-'`.
- `invulnSave` is e.g. `"4+"`; `invulnNote` is the footnote text.
- `weapons` are plain objects `{ name, _typeName, Range, A, S, AP, D, WS|BS }`
  with `_keywordDefs` where the weapon has keywords. `abilities` are
  `{ name, description, isCore, id }`. GW flags some abilities Aura, Psychic,
  Pain or Bondsman (`isAura` / `isPsychic` / `isPain` / `isBondsman` on the
  `gdc.json` record); the name then carries the tag as GW prints it,
  `"Paladin’s Duty (Bondsman)"`, `"Mindshock Pod (Aura, Psychic)"`,
  `"Pain Parasite (Pain)"` (Drukhari; GW's faction pack prints it so), whether
  or not GW's own name already had it. `id` is still built from GW's name.
  The Bondsman army rule and its stratagems select models by that tag.
- `description` is always `''` (kept for the shape).
- **Two weapon consumers.** `gdcRangedWeapons` / `gdcMeleeWeapons` are GW's
  numbers as printed; the card renderers (`js/ui/detail.js`,
  `js/ui/cards-mode.js`) read them. `weapons` is the structured copy the
  calculators read (`damage-calc.js`, `list-coach.js`, `matchup.js`,
  `analytics.js`, `synergy.js`, `deployment-planner.js`). Both are built from
  the same GDC rows, so they cannot diverge; keep both. Legends rows built
  from 40kdc have only `weapons` (both gdc arrays are `[]`), so a renderer
  treats an empty gdc pair as "no GDC rows" and falls back to `weapons`.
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
  extract/gdc.mjs                  28 GDC files → work/gdc.json  (the frozen fallback, `build --source gdc`)
  extract/app-fetch.py             GW's app package → app-dumps/ (host python3; §11.3)
  extract/app.mjs                  stored app dump → work/gdc.json, same GDC record shape (§11.4)
  extract/mfm.py                   MFM site → work/mfm.json (name-keyed, no 40kdc)
  extract/dc.mjs                   pinned 40kdc checkout → work/dc.json
  build.mjs                        work/*.json + aliases → candidate
  wargear-rules.mjs                datasheet wargear text → structured rules (docs/WARGEAR-RULES.md)
  validate.mjs                     schema + invariants + parity → report.json
  parity.mjs                       dataset-vs-dataset diff (validate.mjs imports it)
  parity-accepted.json             parity FAIL items a person has accepted (§6.5)
  report.mjs                       human diff vs current → report.md (+ mail body)
  yaab-data                        bash CLI: build | fetch-app | validate | report | approve | rollback | list | preview
  schema/faction.schema.json       JSON Schema for one faction file
  tests/                           wargear-rules.test.mjs, wargear-coverage.mjs, fixtures,
                                   app-parity.mjs + markup-dryrun.mjs (§11.2)
app/data/gdc/11th/gdc/             committed GDC snapshot (data 995): the `--source gdc` input and the
                                   app path's parity oracle (§11.6); nothing refreshes it
app/data/dataset/                  gitignored, served, generated: never hand-edit
  current/<factionId>.json         what the live app loads
  current/manifest.json
  candidate/<id>/...               same layout; `?data=candidate:<id>` previews it;
                                   `approve <id>` deletes every candidate at or before <id>
  previous/<ts>-<id>/              last 5 replaced datasets, for rollback
~/sites/base/yaab-data/
  work/                            extractor outputs, scratch
  cache/mfm/                       MFM page cache
  golden/                          the reference dump (§1)
  checkouts/40kdc-data             the pinned 40kdc checkout (a plain copy carrying a `.sha` file)
  checkouts/abilities-index.json   pinned 40kdc ability-text index (fallback text)
  core-rules.json                  pinned core-rules glossary (Deep Strike, Deadly Demise X, …)
  app-dumps/, bin/apkeep           stored app data dumps + the pinned downloader (§11.2)
```

Candidate id: `YYYYMMDD-HHMM-<dataVersion>-<md5 of the dataset, 8>`, where the
data version is `work/gdc.json` `version` (GW's `data_version`, e.g. 1008).
`manifest.json`: `{ id, builtAt, sources: { gdc: {version, updated, files},
app: {...} (app path only, §11.4), mfm: {fetched, unitsPriced, wargearPriced},
dc: {sha} }, factions: [{id, name, units, detachments}], md5 }`.

The host has no node: every `.mjs` runs as
`docker run --rm --user <uid:gid> -v <app>:/app -v ~/sites/base/yaab-data:/work -v <app>/data/dataset:/dataset -w /app/pipeline node:22-slim node <script>`
(`node_run` in `yaab-data`). `mfm.py` and `app-fetch.py` run with the host
`python3` (stdlib only; `app-fetch.py` with `-I`).

## 3. Source ownership (the builder's only rule)

GW's own app data and the MFM site (GW's official points document) are the
primary sources. The app data is GW's database dump shipped inside the
Warhammer 40,000 app (`assets/dump.json`), which we extract ourselves
(`extract/app-fetch.py` + `extract/app.mjs`, §11; `sources.json`
`primary: "app"`). It is what GW's app renders from, so it is codex-current
with each store release; the community-maintained 40kdc data lags codex drops
by weeks and carried 10e leftovers (phantom abilities, 10e weapon profiles,
stale keywords and leader links, whole detachments with the wrong
stratagems). 40kdc is therefore a pinned snapshot that fills only what the app
records have no structured form of (wargear option structure, allied rules,
force dispositions, game-mode flags).

`app.mjs` writes the app data in **Game Datacards' record shape** (GDC was the
community converter yaab read before §11), so in this table and below "GDC"
means those GDC-shaped records in `work/gdc.json`, field names included.
`yaab-data build --source gdc` fills the same file from the frozen GDC snapshot
instead; the builder cannot tell which source it read.

| Field group | Owner | Fallback / cross-check |
|---|---|---|
| datasheet set, names, keywords, `isLegends`, `role`, `type`, `transportCapacity`, `attachmentRole` | GDC `datasheets` (`imperialArmour` → legends flag; `role` from keywords) | — |
| `chapterKeywords` | GDC datasheet `conditionalKeywords`, which `app.mjs` fills from GW's `conditional_keyword` static grants (§11.4); the frozen GDC snapshot has none, so `--source gdc` builds `{}` | — |
| `conditionalKeywords`, `allegiance` | GDC datasheet `choiceKeywords` / `allegiance`, which `app.mjs` fills from GW's choice-gated `conditional_keyword` rows and allegiance tables (§11.4); `--source gdc` builds `[]` / `null` | — |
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
detachments, rules } } }` — GDC-shaped records, plus a `_slug` (lower-kebab of
the English name) on every record. No reshaping beyond that. On the app path
`extract/app.mjs` writes it from the newest stored dump, with the extra
top-level keys of §11.4. With `--source gdc`, `extract/gdc.mjs` writes it from
the committed snapshot `data/gdc/11th/gdc/<file>.json` (`--from remote` fetches
`sources.json` `gdc.rawBase` instead).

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
   Conditional keywords (`join-conditional-keyword`, FAIL): every own unit has
   both `conditionalKeywords` and `allegiance`; every row has a condition; an
   `allegiance` names one of the unit's own options; a `warlord` names a unit
   of the faction; a `detachment` (row or group) names a detachment of the
   faction. A detachment that exists only in ANOTHER faction is LISTED as
   `conditional-detachment-other-faction`, not failed (Shadow Legion is a
   Chaos Daemons detachment whose rows sit on Heretic Astartes sheets; the
   shared Space Marines Outrider Squad carries Dark Angels' Darkflight
   Pursuit); one that exists nowhere FAILS.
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
6. Freshness: the data version (`sources.gdc.version`: GW's `data_version` on
   the app path, GDC's `compatibleDataVersion` on the gdc path) and MFM
   `unitsPriced` not lower than the current manifest's; the pinned core-rules glossary loaded and matches its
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

`build [--source app|gdc]` (extract all → build → candidate dir, prints id;
`--source` defaults to `sources.json` `primary`, which is `app`; `app` runs
`fetch-app` first, and a failed fetch is a WARN, the build continuing from the
newest stored dump, §11.7; `gdc` reads the frozen GDC snapshot) ·
`fetch-app [--check] [--version X.Y.Z] [--import PATH [--app-version V]]`
(download and store GW's app data dump, or import a package from disk, §11.3) ·
`validate <id>` · `report <id>` (writes `report.md`; `--mail` sends it via the
mailer only when the candidate differs from current) · `approve <id> [--force]`
(refuses unless the candidate's `report.json` is ok, `--force` overriding after
the review in §9; copies current → `previous/`, candidate → `current/`
atomically under a lock, prunes `previous/` to 5, then deletes every
`candidate/` dir whose id sorts at or before `<id>`, the approved one included,
since its copy is now `current/`; newer candidates are kept for review) · `rollback [<n>]` (1 =
newest previous; the replaced current is kept in `previous/`) · `list` ·
`preview <id>` (prints the URL). `--app <path>` selects the tree whose
`data/dataset/` is read and written: `approve` and `rollback` default to the
live app (`~/sites/sites/yetanotherarmybuilder/app`), every other command to
the tree the script lives in. Pipeline code always comes from the tree the
script lives in.

## 9. Parity acceptance (reviewing a candidate)

A candidate is acceptable when it has zero un-waived items in the FAIL
categories of §6.5 and every LISTED item is attributed to the app data or MFM
being the owner (a GW wording change, an MFM price move). Then it is loaded on
the live site with `?data=candidate:<id>` (`yaab-data preview <id>` prints the
URL) and compared with current in the browser on a fixed set of armies
(`scripts/verify/dataset-parity.mjs`, `CANDIDATE=<id>`) before approving. Part 2
of that script writes to the fixture account, so it signs in once per origin
(login gate: `docs/AUTH-GATE.md`).

**FAIL items that are GW's own errata.** A dataslate or FAQ that removes an
ability or a weapon shows up as `ability-missing` / `weapons-lost`, which are
FAIL categories. Check each one against GW's errata, which the same dump
carries in its `faq` table (`localisations.en.errataHeader` / `errataText`,
e.g. `zcat <dump>.json.gz | jq '.data.faq[] | .localisations.en'`). When every
FAIL item matches an erratum, approve with `yaab-data approve <id> --force`;
an item no erratum explains is a pipeline bug and blocks the approve. Do not
add such items to `parity-accepted.json`: once approved they are the new
current and stop showing.

## 10. Daily job and couplings

`~/sites/base/yaab-data-daily.sh` runs from cron at 05:25 UTC. It holds
`~/sites/base/.yaab-data.lock` (a second run skips), then: `yaab-data build`
(app source: fetch the newest app package first, §11.7) → discard the
candidate silently when its md5 (the last id segment) equals current's →
`validate` → the **cards guard** (`~/sites/sites/cards/scripts/check-dataset.sh
<candidate dir>`, informational: its output is appended to `report.md` under
`## Cards`) → `report` → mail. The mail goes out only when the candidate
differs from current, subject `[yaab data] candidate <id>: …`, prefixed
`[CARDS BREAKS]` when the guard failed, and it carries the approve command.
**The job never approves.** Not approving is the pause; there is no freeze file.
Log: `~/sites/base/yaab-data.log`; a failed build logs `BUILD FAILED`.
`YAAB_DATA_NO_MAIL=1` writes `report.md` without mailing.

**App-source staleness mail.** An unchanged candidate is discarded without
mail, so a dead download source would otherwise be silent. Whether or not the
candidate changed, the job then reads `~/sites/base/yaab-data/app-dumps/last-check.json`;
when its `failingSince` is 3 or more days old it mails `[yaab data] APP SOURCE
UNREACHABLE since <date>` on day 3 and every 7th day after (at most once a
day, remembered in `app-dumps/.stale-mailed`); with `YAAB_DATA_NO_MAIL=1` it
logs `would mail:` instead. No file, or `ok: true`, means nothing happens.
This does not catch APKPure lagging a store release (§11.3): the check
succeeds, it just lists an older version. The next mail covers that.

**Store-ahead mail.** Also on every run, `~/sites/base/yaab-store-check.py`
asks Apple's lookup API
(`itunes.apple.com/lookup?bundleId=com.gamesworkshop.w40k&country=us`) for the
store `version` and `currentVersionReleaseDate` and compares it with the
newest `appVersion` in `app-dumps/index.json`. When the App Store is ahead and
the release is 24 h or more old, it also reads the version from the Google Play
page (`play.google.com/store/apps/details?id=com.gamesworkshop.w40k`, embedded
in the HTML as `[[["2.9.0"]]`), because the import route needs an Android
phone and GW can ship a release to iOS only (2.9.1 on 2026-12-23 never reached
Play). If Play is not ahead of the stored dump it only logs `waiting for an
android release`; if Play is ahead, `<V>` is the Play version; if the page
cannot be fetched or parsed (no single version match), it decides on the App
Store alone. The job then mails `[yaab data] app <V> released, APKPure still at
<W>: import from a phone (§11.3)` once per version and source (remembered as
`<V> play` or `<V> appstore` in `app-dumps/.store-ahead-mailed`;
`YAAB_DATA_NO_MAIL=1` logs `would mail:`). Each run logs one `store check:`
line. A failed lookup only logs; it never fails the job.
`YAAB_STORE_LOOKUP_FILE=<json>` and `YAAB_PLAY_PAGE_FILE=<html>` feed the
script a canned lookup and Play page for testing.

Couplings (each breaks silently if the pipeline moves):

- `health-sweep.py` watches `yaab-data.log` for staleness (1.5 days).
- `bug-fixer.py` smoke-gates every unattended fix on `~/sites/base/dataset-dump.mjs`,
  which checks that every script `index.html` loads parses and that
  `data/dataset/current/` still yields ~34 factions with intact statlines.
- Backup: `data/dataset` is not in git and not in the config tarball; the
  media leg is its only copy (`MEDIA_GLOBS` in `~/sites/base/backup.env`
  carries `app/data/dataset/current`, uploaded with `rclone copy`). `previous/`
  and `candidate/` have no off-box copy. Candidates are regenerable and only
  `approve` prunes them (§8), so between approvals they pile up; any candidate
  dir older than `current/manifest.json`'s id is safe to delete by hand. `backup.sh` excludes
  `yaab-data/{app-dumps,bin,scratch}`: the stored dumps are not backed up,
  and every one except an `import` can be downloaded again as `app@version`.
- The cards site serves the approved dataset from yaab's tree at
  `/data/dataset/*`, so **approve and rollback change what cards shows too**;
  `~/sites/sites/cards/scripts/drift-check.sh` (05:40) files issues when yaab
  files cards ported change.
- Caddy serves `/data/dataset/*` with `no-cache` and hides `/pipeline/*`
  (`~/sites/base/conf.d/yetanotherarmybuilder.caddy`).

## 11. App extraction: GW's app data as the datasheet source

**Only three independent lineages exist for 11e data**: (1) GW's official app
dump (`com.gamesworkshop.w40k` `assets/dump.json`) → GDC, 40kdc-data,
ListForge; (2) BSData hand-authored catalogues → New Recruit, GrimSlate (one
voice, not two); (3) Wahapedia's hand-curated 11e data (independence probable,
not proven; its CSV export is genuine 11e, earlier exports were 10e). GW's MFM
site and faction-pack PDFs sit above all three. Consequences: GDC agreeing with
40kdc is NOT corroboration (same source, a GW-side error is invisible to both);
right after a codex drop the app data updates with the store release while the
community sources lag for weeks, so their agreement with the old values proves
nothing; datasheets are matched by normalised name, so a GW rename shows up as
missing data, not wrong data.

**In use:** GW's app dump, extracted by us, plus MFM are primary; 40kdc is a
pinned snapshot (`pipeline/sources.json`); BSData is not used (the whole GitHub
org 404s since 2026-11). Game Datacards (GDC), one maintainer's
unpublished converter of the same dump, is not read on the daily path: its
committed snapshot (data 995) stays as the `--source gdc` fallback and as the
parity oracle that proved our extraction (§11.6). We read the dump directly
because it is the source GDC and 40kdc both derive from; because GDC's mapping
is unpublished, so it cannot be checked, and it hand-edits GW's text (it
hand-fixed `+1<b>S</s>`, §11.4); and because yaab's copy of GDC was a committed
snapshot that nothing refreshed (#138), so a new data version never reached a
candidate.

The extraction is a **drop-in**: nothing downstream of `work/gdc.json`
changes. At data version 995 the dataset built from our extraction equals the
dataset built from the GDC snapshot exactly. Since 2026-12-10 the live dataset
comes from this path (first approved: `20261210-1353-1008-cb52d750`, app 2.9.0,
data 1008).

**Unit ids come from `data/dataset/current/`.** A build in a tree with no
`current/` (a fresh worktree) slugs 7 Custodes ids differently and looks like a
regression; test against a copy of the real `current/`.

**The app has no runtime data channel** (#141, checked on 2.8.1 / data 995): it
seeds its database only from the bundled `assets/dump.json`, and its own
network code covers battles (`api.w40k.apps.warhammer.com/battles/`), roster
upload, entitlements/subscriptions and sign-in, with no content host. So
dataslate rules reach the app only in a store release, and a dataslate can
show in MFM points days before the app path sees its rules. Re-check a new
release with `python3 -I scripts/app-channel-scan.py <package.xapk>`.

### 11.1 What the app ships

The release package of `com.gamesworkshop.w40k` (an `.xapk`: a zip of split
APKs; the base APK is `<package>.apk`) carries `assets/dump.json` in plain
JSON, ~36 MB: `{ metadata: { data_version }, data: { <table>: [rows] } }`, a
relational dump of 131 tables (datasheet, miniature, wargear_item_profile,
datasheet_ability, detachment, stratagem, enhancement, unit_composition,
wargear_option_group, loadout_choice_set, datasheet_bodyguard_group,
allied_faction, …). Text sits in each row's `localisations: { en: {...}, de:
… }`. No decompiling: two nested unzips. App releases map 1:1 to data versions
(2.6.0=946, 2.7.0=963, 2.7.1=972, 2.8.0=981, 2.8.1=995, 2.9.0=1008); the
GDC snapshot `app/data/gdc/11th/gdc/` says `compatibleDataVersion` 995.

The package is **untrusted input**: it is never installed, never executed,
never unpacked to disk beyond `dump.json`, and the downloaded file is deleted
after extraction.

### 11.2 Layout

```
app/pipeline/
  extract/app-fetch.py             host python3 (stdlib, run with -I): download + store the dump
  extract/app.mjs                  stored dump → work/gdc.json, GDC record shape
  tests/app-parity.mjs             the parity harness (11.6)
  tests/markup-dryrun.mjs          cleanMarkup over every stored dump's English text (11.4 Markup)
  app-parity-accepted.json         reviewed, reasoned differences (11.6)
~/sites/base/yaab-data/
  bin/apkeep                       pinned binary (sources.json app.apkeep: url + sha256)
  app-dumps/index.json             { package, dumps: [entry] }
  app-dumps/dump-<dataVersion>-<sha256[:8]>.json.gz
  app-dumps/last-check.json        { checkedAt, ok, newestListed, error, failingSince }
```

Index entry: `{ appVersion, versionCode, dataVersion, file, sha256, bytes,
fetchedAt, source }` — `sha256`/`bytes` are of the **uncompressed** dump;
`source` is `apk-pure` or `import`. Dumps are kept forever (10 MB each; the
history is our change feed). Identical content under two app versions is one
file and two entries. The store is seeded with 2.6.0–2.8.1 (data 946–995,
downloaded) and 2.9.0 (data 1008, imported from a phone).

### 11.3 `extract/app-fetch.py`

```
app-fetch.py --store DIR [--bin DIR] [--check] [--version X.Y.Z] [--import PATH [--app-version V]]
```

1. Ensure `<bin>/apkeep` (default bin: `<store>/../bin`): download
   `sources.json app.apkeep.url` when missing, verify `sha256`, chmod. A
   mismatch is fatal and leaves nothing behind.
2. `apkeep -l -a <package> -d apk-pure` → newest version (numeric sort on the
   dotted parts). `--version` overrides.
3. Newest already in the index → `app: up to date (app V, data N)`, exit 0.
   `--check` stops here either way and prints what it would fetch.
4. Otherwise download into a fresh temp dir (`-o acknowledge_dangers=true`;
   the danger is a tampered package, which is why nothing in it is ever run),
   read the outer zip → base APK → `assets/dump.json` **in memory** (also
   accept a plain `.apk`). Reject unless: it parses, `metadata.data_version` is
   an int, `data` has ≥ 100 tables, `data.datasheet` ≥ 900 rows, size ≥ 20 MB.
   A rejected dump is never stored (exit 4).
5. Write the `.json.gz` (gzip mtime 0) and `index.json` atomically (tmp +
   rename), delete the package, print one line:
   `app: stored data N (app V, sha XXXXXXXX)`.
6. `--import PATH` takes an `.xapk`, `.apk` or bare `dump.json` from disk
   through the same validation; `source: "import"` (pass `--app-version V`
   when the file does not say). An import, good or bad, leaves
   `last-check.json` alone: it says nothing about the download source.
7. Every run rewrites `last-check.json`. `failingSince` is the time of the
   first failure of the current streak, `null` when `ok`. Network or
   download-source failure: exit 3; a failed apkeep sha256 pin or a store that
   belongs to another package: exit 5. Stdout carries the one summary line;
   everything else goes to stderr.

**When APKPure lags a store release.** APKPure can list an older version for
days after GW ships one (on 2026-12-10 it still listed 2.8.1 while the stores
had 2.9.0 / data 1008). `fetch-app` then reports `up to date`, `last-check.json`
stays `ok`, and the APKPure check alone would stay quiet. The daily job's
store-ahead mail (§10) catches this: it fires once the App Store has been
ahead of every stored dump for 24 h and Google Play has the version too. The
route is a phone with the app updated from its store: enable Developer
options → Wireless debugging, `adb pair` / `adb connect` from the host
(`~/android/platform-tools/adb`; the "Pair with pairing code" dialog shows its
own IP:port, which changes with every new code, and the main screen shows the
connect port),
`adb shell pm path com.gamesworkshop.w40k` and **`adb pull` only the
`base.apk`** it lists (the dump is in the base APK; never install anything
from the host), then `yaab-data fetch-app --import base.apk --app-version
<V>` and delete the pulled file. The next build uses it as the newest dump.

### 11.4 `extract/app.mjs`

```
node extract/app.mjs [--dump PATH(.json|.json.gz)] [--store /work/app-dumps] [--out /work/work/gdc.json]
```

Default dump: the index entry with the highest `dataVersion` (ties: newest
`fetchedAt`). Output is **exactly** the `work/gdc.json` of §4 as `gdc.mjs`
writes it: same top-level keys, the same 28 file ids from
`sources.json gdc.files`, each faction `{ file, id, name, parent_name,
compatibleDataVersion, updated, datasheets, stratagems, enhancements,
detachments, rules: { army, detachment } }`, every record in the GDC record
shape with `_slug` (three added datasheet fields, `conditionalKeywords`, `choiceKeywords` and `allegiance`, below). Differences allowed at the top level only:
`from: "app"`, `ref: null`, `version` = the dump's `data_version`, `updated`
= the index entry's `fetchedAt`, and one new key

```
app: { package, appVersion, dataVersion, sha256, fetchedAt, source, lastCheck }
```

(`lastCheck` = the contents of `last-check.json`, or null.)

- English only is required (`{ en: … }`); other locales may be emitted when
  free, never at the cost of time.
- The dump has more datasheets than GDC publishes (1174 vs 1031 at 995).
  Every dump datasheet that is not emitted is counted under a **named rule**
  in `files.<file>.excluded` / top-level `excluded: { <rule>: n }`. No silent
  drops; no rule of the form "not in the GDC snapshot".
- The transform reads only the dump. It must not read `data/gdc/`, the golden
  set or a previous dataset — those are the oracle, and a transform that
  consults its oracle proves nothing. Name aliases go in `aliases.json` as
  for any source; there is no new hand file other than the accepted list in 11.6.
- GDC's converter is not published; the mapping is recovered from the pairs
  (dump N → GDC N). Where GDC evidently hand-edited or mis-converted, follow
  the **dump** and record the difference in the accepted list with the reason.
- One generic markup repair (owner, 2026-12-09): `clean()` runs
  `balanceInline`, which rewrites a closing inline tag (`b i u k s`) that
  matches nothing open, while an inline tag is open, into a close of the
  innermost open tag. GW's `+1<b>S</s>.` (War Tempered Artifice, data
  963–995) is the one English string it touches. A rule like this must stay
  generic and be dry-run over every stored dump's English text; a per-string
  fix is a corrections layer and is not allowed.
- **Markup** (2026-12-10). GW writes rule text in two markups, the
  older markdown form (`**NECRONS**`, `\n■ item`) and HTML (`<k>NECRONS</k>`,
  `<ul><li>item</li></ul>`), and moves strings between them from one data
  version to the next (1008 moved dozens, among them Reanimation Protocols).
  `gdc.json` keeps GW's text as it is (parity with GDC needs that);
  `build.mjs cleanMarkup` renders the HTML **into the markdown form**, so a
  string reads the same whichever markup GW used: `<k>x</k>` → `**X**`
  (upper case and bold, as the markdown writes keywords); `<b>` → `**…**`
  (nested spans, or spans with only spaces between, make one; edge whitespace
  moves outside); each `<li>` → its own line `■ ` (`◦ ` in a nested list), with
  no blank lines between items and the source's blank line before or after a
  list kept; `<br>` → a line break; every other tag is dropped. Single-`*`
  emphasis is dropped before the HTML becomes `**`. Every text field reaches
  the dataset through `cleanMarkup` (`C`, `plainText`, `listLines`,
  `composeRuleText`, and `leaderTargets`, which reads the rendered form), so a
  new path must use it too. (Until 2026-12-10 `<k>` became upper case without
  bold and `<li>` only a line break, so a string GW moved to HTML lost its bold
  keywords and its bullets and broke the cards guard; the rule was changed for
  both markups, which re-renders HTML strings at every data version.) A change
  to `cleanMarkup` is dry-run over every stored dump's English text with
  `tests/markup-dryrun.mjs` (exit 1 on a tag or placeholder left, or an
  unpaired `**` added). Frontend code that pattern-matches rule text must
  strip `**` first: keywords inside a clause are bold
  (`**TOMB BLADES** unit only.`), and the upgrade-enhancement parser
  (`App.upgradeTarget`, `js/app/detachment-picker.js`) matched nothing from
  this change until it did, so every upgrade read as Character-only.

- **Conditional keywords**. GW's `conditional_keyword` table gives a
  datasheet a keyword under a condition: columns `keywordId`, `datasheetId`
  and one or more of `requiredRosterFactionKeywordId`,
  `requiredDetachmentId`, `requiredAllegianceAbilityId`,
  `requiredWarlordMiniatureId`. Two kinds, both on the datasheet record as
  fields GDC's shape does not have:
  - A row gated **only** by `requiredRosterFactionKeywordId` is a static
    grant: in that faction's army the sheet always has the keyword (at
    995–1008: 20 Deathwing and 11 Ravenwing rows, all for the Dark Angels
    roster — GW's army rules The Deathwing / The Ravenwing). `app.mjs`
    (`conditionalKeywords`) emits them in row-id order as
    `conditionalKeywords: [{ keyword: { en }, faction }]` (absent when
    empty); `build.mjs` (`chapterKeywordsOf`) turns that into the unit's
    `chapterKeywords` (§1).
  - A row gated by a detachment, an allegiance ability or the warlord
    miniature depends on the player's choices. `app.mjs` (`choiceKeywords`)
    emits them in row-id order as `choiceKeywords: [{ keyword: { en },
    detachment, allegiance, warlord }]`, names not ids (the detachment's
    name, the allegiance ability's name, the warlord miniature's
    **datasheet** name: Tempestor Prime → Militarum Tempestus Command Squad);
    `build.mjs` (`choiceKeywordsOf`) copies them to `unit.conditionalKeywords`.
    `allegianceGroups` reads `datasheet.allegianceAbilityGroupId`,
    `allegiance_ability_group` (name, `isMandatory`, `detachmentId`,
    `min/maxRosterLimit`) and `allegiance_ability` (name, displayOrder,
    `requiresWargearItemId`) into the record's `allegiance`, which
    `allegianceOf` copies to `unit.allegiance`. At 1008: 75 detachment rows,
    245 allegiance rows, 1 warlord (+ detachment) row; no row combines the
    roster faction with a choice (such a row would be skipped).

  GDC's converter never read these tables, so every emitted grant and group
  is a Level 2 parity difference on the accepted list (§11.6).

`build.mjs` gains only: `GDC_JSON=<path>` (env) to read a `gdc.json` from
somewhere other than `WORK/gdc.json`, and `manifest.sources.app` = the `app`
object above when present. `manifest.sources.gdc` keeps its shape (the
validator's freshness rule §6.6 reads `sources.gdc.version`).

### 11.5 Hard invariant: ids do not move

Saved armies, cloud sync and the cards site key on the dataset's ids. For the
same data version the app-derived dataset must carry **byte-identical**
`unit.id`, `detachment.id`, enhancement `id`, `stratagemIds` and
`_factionId` values, and the same 34 faction files. An id that cannot be
reproduced is a blocker to report, never something to put on the accepted
list.

### 11.6 Parity (the acceptance test)

```
node tests/app-parity.mjs [--dump PATH] [--snapshot /app/data/gdc/11th/gdc] [--out DIR]
```

- **Level 1, records:** `work/gdc.json` from `gdc.mjs --from snapshot` vs from
  `app.mjs` for the same data version: per file, the datasheet / stratagem /
  enhancement / detachment / rule name sets, then every field `build.mjs`
  reads, deep-equal on the English value. Reports counts per field path.
- **Level 2, dataset:** `build.mjs` run twice with identical `mfm.json`,
  `dc.json`, `core-rules.json` and aliases, once per `gdc.json`; the 34 faction
  files compared deep. This is the level that decides.
- Writes `parity-report.json` + `parity-report.md` (per category: count, 10
  examples with faction/unit/path/baseline/ours). Exit 0 only when Level 2 has
  no difference outside `pipeline/app-parity-accepted.json`.
- Accepted list: `[{ match: { faction, unit?, path }, reason, verdict:
  "gdc-hand-edit" | "gdc-converter-bug" | "dump-newer" }]`. Each entry is one
  concrete difference (or one path pattern with a stated count), with evidence
  in `reason` a reader can check against the dump. It is reviewed line by
  line at sign-off; a broad pattern that swallows unexplained differences is
  a defect.

### 11.7 CLI and cron

- `yaab-data fetch-app [--check] [--version X.Y.Z] [--import PATH
  [--app-version V]]` runs 11.3 against `$YAAB_DATA_DIR/app-dumps`.
- `yaab-data build [--source app|gdc]`, default `sources.json primary`
  (`app`). `app`: `== fetch app` (a failed fetch is a WARN and the build
  continues from the newest stored dump; fatal only when no dump is stored),
  then `== extract app` (`extract/app.mjs`), then mfm / 40kdc / build.
  `gdc`: `extract/gdc.mjs` from the committed snapshot, then the same.
- `report.mjs` prints one source line from `manifest.sources.app` when
  present: `App source: app V, data N, fetched <date>; last check <date> ok`
  (or `FAILED: <error>`), and a first line `**APP SOURCE UNREACHABLE since
  <date>**` when `lastCheck.failingSince` is more than 3 days before
  `builtAt`.
- The daily job mails `APP SOURCE UNREACHABLE` when the download has failed
  for 3+ days, and `app <V> released, APKPure still at <W>` when the App Store
  has been ahead of every stored dump for 24 h and Google Play is ahead too
  (§10).

### 11.8 Not built yet

Each has an open issue in `stopsign002/yetanotherarmybuilder`: building
natively from the relational tables (structured wargear choices, unit
compositions, attachments, allies and dispositions, which would retire the
prose parser and the 40kdc pin; #131), core-rule text from the dump's
`rule_container` tables instead of the hand-built `core-rules.json` (#132),
and package signature verification plus a second automatic download source
(#133; until then a lagging APKPure is bridged by `fetch-app --import`, §11.3).
