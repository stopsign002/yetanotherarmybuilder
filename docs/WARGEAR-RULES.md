# Wargear rules — datasheet option text as structured rules, shown as an inventory with warnings

The Wargear inventory in the picker is a full list of every weapon a unit can
carry, with counts the player sets freely. The datasheet's own option text is
parsed into structured rules (§1-§2); the picker compares the inventory with
those rules and warns when it goes over a limit (§5). Points are the MFM's
(`itemCosts`); how they are charged is in `docs/DATASET.md` §3 "Points".

## 1. Schema — `unit.wargearProfile.rules[]`

```
rule = {
  id: "<unit.id>-wr-<g>[.<k>]",    // g = 1-based index of the non-default GDC option group, .k = clause of a
                                   // compound group; stable across builds. Rules from the prose fallback use
                                   // the source-line index; rules from 40kdc options use "-wr-dc<k>"
  text: "<the source line verbatim>",
  kind: "replace" | "add",          // add = "can be equipped with" (nothing removed)
  model: "<model type name>" | null, // null = single-model unit ("This model…") or unit-wide ("All models…")
  scope: "per_n" | "fixed" | "any", // how max is read
  n: 5,                             // per_n only: "For every N models"
  max: 2,                           // per_n: K per N (floor(size / n) * K); fixed: absolute; any: ignored
  replaces: [{id,name}, ...],       // AND: every listed item leaves the model ("boltgun and power weapon")
  choices: [[{id,name}, ...], ...], // OR of AND-bundles ("1 autopistol and 1 chainfist" is one bundle)
  requires: [{id,name}, ...],       // "equipped with a boltgun can be equipped with…" / "If this model is equipped with…"
  locks: [{id,name}, ...],          // "This model's boltgun cannot be replaced" → the taker's listed items are locked
  exclusiveWith: ["<rule id>", ...],// footnote "*You cannot select both of these options for the same model" /
                                    // "The same model cannot be equipped with more than one of these wargear options"
  condition: { minModels: 10 } | null // "If this unit contains N or more models, …" (maxModels too)
}
profile.unparsed: ["<line>", ...]   // lines the parser could not turn into a rule (shown as prose, not enforced)
```

Optional fields (`forbids`, `nModel`, `picks`, `distinct`, `choiceMax`,
`choiceMaxN`, item `count`) are listed in `docs/DATASET.md` §3 "wargearProfile".

Item `{id,name}` uses the sheet's own weapon/wargear names: `name` as printed
on the datasheet (first-letter case as in `unit.weapons[].name` /
`wargearAbilities[].name`), `id` = the MFM / 40kdc id for that name on this
sheet, else `kebab(name)`. A choice item whose name matches no weapon row and
no wargear ability is still emitted (the picker shows it; the export emits it
as a Wargear ability) and logged under `log.wargearItemUnmatched`.

Default loadouts come from `gdcComposition`'s "equipped with" lines when
present ("Every model is equipped with: …", "The Plague Champion is equipped
with: …"), then GDC's Default Wargear groups, then 40kdc defaults, so defaults
and rules agree on names. There is no `options[]` or `budgets[]` on the profile.

## 2. Parser (`pipeline/wargear-rules.mjs`, called from `build.mjs` `wargearProfile()`)

`parseWargearGroups(groups, ctx)` is the primary path: GDC's structured
`wargearOptions` groups, each instruction parsed by the same clause grammar.
`parseWargearRules(lines, ctx)` parses the flattened `gdcWargear` prose and is
the fallback for a sheet with no groups (`log.wargearFromProse`). Both return
`{ rules, unparsed }`, with `ctx = { unitId, modelNames, itemNames,
singleModel }`; a prose line is one rule, and a compound line ("For every 5
models in this unit: ◦ <clause> ◦ <clause>") yields one rule per bullet.
(`pipeline/wargear-rules.mjs` still describes `parseWargearRules` as the main
entry point and its rule ids as `-wr-<n>` by line; that header predates the
groups path.)

Phrasings the grammar covers:

- `This model's X can be replaced with (one of the following: ◦ A ◦ B | 1 A)` → replace, model null, fixed max 1.
- `This model can be equipped with (1 A | up to N A | one of the following: …)` → add, fixed max 1 or N; "up to N A" = max N of the single choice.
- `For every N models in this unit, 1 <M>'s X can be replaced with …` → replace, per_n, max 1.
- `For every N models in this unit, up to K <M> can each have their X replaced with …` → per_n, max K.
- `For every N models in this unit, (1|up to K) <M> can (each )?be equipped with …` → add, per_n.
- `Any number of <M> can each have their X replaced with …` → replace, any.
- `Any number of <M> can each be equipped with …` → add, any.
- `The <M>'s X can be replaced with …` / `The <M> can have their X replaced with …` → replace, model M, `scope:"fixed", max:null` meaning "every model of that type".
- `The <M> can be equipped with (1|up to N) A` → add, model M, fixed.
- `1 <M>('s X can be replaced with | can have (its|their) X replaced with | can be equipped with) …` → fixed max 1 on model M.
- `Up to N <M> can each …` → fixed max N.
- `All (of the )?models in this unit can each have their X replaced with …` → any, model null.
- `One <M> (equipped with X) can be equipped with 1 A. This model's X cannot be replaced.` → add, fixed 1, requires X, locks X.
- `If this unit contains N or more models, …<any of the above>` → condition.minModels.
- `If this model is equipped with X, its Y can be replaced with …` → requires X.
- `… X and Y replaced with …` → replaces AND; `◦ 1 A and 1 B` → bundle choice.
- Footnotes `*You cannot select both of these options for the same model.` /
  `The same model cannot be equipped with more than one of these wargear options.`
  apply `exclusiveWith` to the rules marked `*`; without asterisks, to the
  largest group (≥2) of rules sharing model, kind, scope, n and requires (GDC
  sorts a sheet's wargear lines alphabetically, so a footnote's position says
  nothing about which rules it governs).
- `Each model's`, `Every model's` → any, model null. `its`/`their` are
  interchangeable; curly and straight apostrophes both; "weapon" plurals
  ("bubotic weapons") are names, not plurals.

Numbers: "1", "2", "up to 2", "one", "two". Model names: longest match from
`ctx.modelNames` (composition), plural tolerant ("Plague Marines" ↔ "Plague
Marine"). Item names: matched against `ctx.itemNames` case-insensitively with
the leading count and trailing "." stripped; unmatched names are still emitted
as items. Anything the grammar does not recognise goes to `profile.unparsed`
and `log.wargearUnparsed` (per unit, in the build log), never dropped.
`pipeline/validate.mjs` lists `wargear-unparsed` as a LISTED (not FAIL)
category with the count.

Tests: `pipeline/tests/wargear-rules.test.mjs` (node:test, fixtures frozen from
real sheets: Plague Marines, Intercessor Squad, Deathwatch Veterans, Battle
Sisters Squad, Grey Knights Terminator Squad, Navis Armsmen, Inquisitorial
Agents, Exaction Squad, Leman Russ Battle Tank, Terminator Squad, Necron
Warriors, Necron Immortals, Boyz, Kabalite Warriors, Fire Warriors). Coverage:
`pipeline/tests/wargear-coverage.mjs` prints groups turned into rules over every
unit; the bar is ≥ 95 % parsed.

## 3. Rule arithmetic and old-entry migration

The caps the picker warns about (§5) read a rule as follows:

1. **Rule cap** for a rule at unit size `size`: `per_n` → `floor(size/n) * max`;
   `fixed` → `max`, or the model type's count when `max` is null; `any` → the
   model type's count (or `size` when `model` is null). An unmet `minModels`
   condition hides the rule.
2. **Model availability**: for model type M (or the whole unit when `model` is
   null), the items a rule replaces must still be carried by that many models
   (default count at this size, minus models that took a rule whose `locks`
   contain the item). `kind:"add"` rules consume a model too; no model takes
   two swaps from different rules unless they touch different items.
3. **Exclusivity**: rules in one `exclusiveWith` set share one pool; a model can
   take only one of them.
4. **Requires**: a take needs a model that still carries every `requires` item.

**Migration** of saved entries that name 40kdc option ids
(`plague-marines-wgo-mfm-4`): `js/app/entry-rehydrate.js` re-points each old row
to the rule choice whose item names equal the row's `items`, preferring the rule
whose `replaces` names equal the old option's (when known), then the same model
type; unmatched rows stay as they are (still count in points and export) and are
reported once to the console. Rows that land on the same choice are merged.

Expected caps at 10 Plague Marines (1 Champion + 9 Plague Marines, every model
boltgun + plague knives); the table is the fixture of
`scripts/verify/wargear-rules.mjs` and `wargear-rules-unit.mjs`:

| rule | cap |
|---|---|
| Champion boltgun → plasma gun / plasma pistol / bolt pistol | 1 total across the three |
| Champion plague knives → power fist / bubotic weapons | 1 total |
| Icon of despair (add, requires boltgun, locks it) | 1 |
| Heavy plague weapon (up to 2 per 5) | 4 |
| Bubotic weapons on Plague Marines (up to 2 per 5) | 4 |
| Meltagun / plague belcher / plasma gun (1 per 5, one choice set) | 2 total |
| Plague spewer (1 per 5) | 2 |
| Blight launcher (1 per 5) | 2 |
| All Plague Marine boltgun swaps + icon together | ≤ 9 |

At 7 models every "per 5" cap is 1 (floor(7/5) = 1), heavies 2.

## 4. Readers of `wargearProfile`

`js/app/wargear-picker.js` (inventory, warnings), `js/app/entry-rehydrate.js`
(migration, §5/§6 loadout upgrade), `js/army.js` (`setLoadout`,
`getEntryCopyWargearPts`), `js/app/tts-export.js` (allocates the loadout to
models), `js/ui/cards-mode.js` (effective loadout), `js/ui/army-list.js`
(warning badge), `js/ui/detail.js`, `js/storage.js` (loadout slot in army
codes). The picker still accepts a legacy `options[]` profile and maps it onto
the rule shape; the dataset no longer emits one.

## 5. Inventory v2 — counts, not swaps (owner decision; the picker warns, it never caps)

"Set the weapon pick to not limit the weapon selections but warn if they
appear over the limit. People will need to manually lower their amount of
default guns. Truly a full inventory of guns."

- **Every row has − N +**, default items included. Nothing is ever disabled
  or capped (floor at 0 only). Rows: default items first (in default order),
  then every item any rule offers (deduplicated; an item that is both a
  default and an option appears once, in the defaults block). Chips: model
  type when all rules offering the item name the same model; the cap text
  ("up to 2 per 5", "1 per 5", "1 only", "any") stays on option rows as
  information.
- **Storage**: `entry.loadout = [{ id, name, count }]`, the complete
  inventory (defaults with their counts, extras, zeros omitted). `army.js`
  gets `setLoadout(index, loadout)`; `entry.wargear` is no longer written.
  Migration on read (`entry-rehydrate.js`): `loadout` missing and `wargear`
  present → loadout = defaults at the entry's size − replaced + added, then
  the entry is saved with `loadout`. A brand-new pick starts from the
  defaults at the chosen size; changing size on an unsaved pick resets to
  that size's defaults; changing size on a saved entry keeps the counts.
- **Points**: `getEntryCopyWargearPts` = `max(0, Σ itemCosts[id] × count)`
  over the loadout (`alwaysCost` added as today). For an untouched default
  loadout this equals today's priced-default base, so no army total moves.
- **Warnings** (rendered under the list in the composition-warning style,
  `.wgp-warnings`, and a small "wargear" warning badge on the army entry):
  1. *Slot*: for each default item D with rules that replace it, let R(D) =
     items whose rule `replaces` includes D; if count(D) + Σ count(R(D)) ≠
     default(D): "Boltgun: 13 weapons for 10 models — lower the boltgun count
     when you add swaps" (or "… only 8 for 10 models"). When D is itself
     what another default swaps into (Crisis Fireknife: plasma rifle ⇄
     missile pod, so 2 plasma rifles a model is legal), D's extras sit in
     the other default's slot, so D's own slot counts min(count(D),
     default(D)) — otherwise one extra is charged to both slots.
  2. *Cap*: for each non-default item X, extras(X) = count(X) − default(X);
     allowed(X) = Σ cap(rule) over rules whose choices include X
     (per_n → floor(size/n)×max, fixed → max or the model count, any → the
     model count × k, where k is how many of the replaced item one model
     carries — "each of its shuriken cannons" — unless the text says "one
     of their/its …"), minus what other items sharing those rules already used
     (split fairly: a rule's cap is shared across its choices, so compute
     per rule: Σ extras of its choice items ≤ cap, attributing an item to
     the first rule that offers it). Message: "Heavy plague weapon: 5 taken,
     the datasheet allows up to 4 (up to 2 per 5 models)".
  3. *Requires / locks*: count(icon) > count(boltgun) → "Icon of despair
     needs a model that still carries a boltgun".
  4. *Exclusive*: Σ counts of items in an `exclusiveWith` group > model
     count → "Only one of these per model".
  5. *Size*: a rule whose size condition is unmet ("If this unit contains
     10 models") offers no row at that size; an item already held keeps its
     row and warns "only with 10 models". No warning for the Champion's single swap beyond its block
     (covered by cap with the model count 1).
  None → no warnings block.
- **Export** (`tts-export.js`): allocate the loadout to models: for each
  model-type block, items any of its rules offer (or that are defaults only
  of that type) go to that type; remaining default items are spread over the
  remaining models; the Champion/Sergeant block is filled first. Over-limit
  inventories still export (extra items go on extra models in order).
- **Verify** (`scripts/verify/wargear-rules.mjs`, signed in, NO_FIXTURE when
  the dataset carries rules): steppers are never disabled; adding 3 reapers
  without touching flayers shows the slot warning, lowering flayers to 7
  clears it; Plague Marines at 10: 5 heavies shows the cap warning, 4 does
  not; icon 1 with boltgun 0 shows the requires warning; points unchanged
  for defaults and correct for a priced swap (Intercessor Sergeant power
  fist if priced, else any priced item on another sheet); Add to Army saves
  `loadout`; an old-format entry migrates to the same loadout; TTS export
  NO_POST run allocates 7 flayers + 3 reapers over 10 Warriors.

## 6. Per-model-type blocks (owner decision)

"There needs to be options for all the different types of models in a
unit. There's only one entry for plasma gun, so there's no way to say I want
it on the champion but not on the plague marine."

- **One inventory block per model type** (from `modelsBySize[size]`, in
  composition order; single-type units show one block with no heading).
  Block heading: the model type name and its count ("Plague Champion · 1",
  "Plague Marines · 9"). Each block lists that type's default items
  (`defaultsByModel[type]` × count of that type at this size) and every
  item any rule with `model === type` offers (rules with `model === null`
  offer their items in every block). An item offered to two types appears
  in both blocks as separate rows (Plasma gun under the Champion AND under
  the Plague Marines).
- **Storage**: `entry.loadout = [{ id, name, count, model }]` where `model`
  is the model type name (omitted/null for single-type units). Points: Σ
  over all rows, unchanged. **Migration** of rows without `model` (today's
  saved loadouts and old `wargear` rows): defaults go to each type up to
  that type's default count (Champion first), extras go to the type whose
  rules offer the item; an item both types' rules offer goes to the larger
  type; anything left over goes to the largest type. Saved once, then the
  entry carries `model`.
- **Warnings** are computed per block with that block's counts: slot
  ("Plague Champion: Boltgun 0 and swaps 2 for 1 model"), cap (per_n uses
  the unit size, fixed-per-type uses the block count), requires/locks and
  exclusives per block. Messages name the block.
- **Export** reads `model` directly (no allocation heuristic when every
  row carries one; fall back to today's heuristic when it does not).
- **Army entry badges**: differences from the default, prefixed with the
  type when the unit has several ("Champion: plasma gun", "3× gauss reaper").
- **Verify** (`scripts/verify/wargear-rules.mjs`, NO_FIXTURE on live):
  Plague Marines at 10 shows two blocks; +1 Plasma gun in the Champion
  block leaves the Plague Marines' Plasma gun at 0 and vice versa; a
  Champion plasma gun with Champion boltgun still 1 warns in the Champion
  block only; the Plague Marines block's heavy cap still 4; Add to Army
  saves `model` on every row; TTS export puts the plasma gun on the
  Champion model (NO_POST run, inspect the registry JSON); an old entry
  without `model` migrates (Champion keeps 1 boltgun + 1 knives, marines
  the rest); Necron Warriors (single type) look exactly as before.
