# Conditional keywords (contract)

GW's app data grants some keywords only under a condition (`conditional_keyword`
in the app dump; DATASET.md §11). yaab applies all of them.

## Kinds

| Condition (dump column) | Example | Where it is applied |
|---|---|---|
| `requiredRosterFactionKeywordId` only | DEATHWING / RAVENWING on Dark Angels units | **Pipeline**: `unit.chapterKeywords` (`{"Dark Angels": ["Deathwing"]}`), because chapter armies share the Space Marines datasheet; the builder adds them for the army's chapter (static) |
| `requiredDetachmentId` | Battleline in some detachments, Shadow Legion, Deathwatch Non-Character, Contagion Engines, Burrower | **Builder**: when the army's selected detachments include it |
| `requiredAllegianceAbilityId` | Khorne / Nurgle / Tzeentch / Slaanesh / Chaos Undivided (Mark of Chaos, Daemonic Allegiance); CHARACTER picks (Steel Hammer, Subterranean Assault, Houndpack Lance) | **Builder**: when the unit entry's chosen allegiance matches |
| `requiredWarlordMiniatureId` (+ detachment) | Tempestus Scions Battleline in Bridgehead Strike with a Tempestor Prime warlord | **Builder**: when the army's warlord is the datasheet that miniature belongs to (the Tempestor Prime is a model of the Militarum Tempestus Command Squad; yaab picks warlords per entry, not per model) and the detachment matches |

## Dataset (additive to DATASET.md §1; both keys always present on every unit)

```
conditionalKeywords: [ { keyword, detachment: <name>|null, allegiance: <name>|null, warlord: <datasheet name>|null } ]
allegiance: null | { group, mandatory, detachment: <name>|null, min, max, options: [ { name, wargear: <item name>|null } ] }
```

- Names, not ids: Army stores detachments by name. `warlord` is the warlord miniature's datasheet name.
- `app.mjs` carries them on the `gdc.json` datasheet record as `choiceKeywords` and `allegiance`; `build.mjs`
  copies them to the unit (DATASET.md §11.4).
- Static rows (roster faction only) are NOT repeated here; they are in `chapterKeywords`.
- A group with a `detachment` exists only while that detachment is selected.
- An option with `wargear` (Soul Grinder) is picked like any other, and the pick equips that weapon: GW's
  ability text reads "This model is additionally equipped with: …". (It cannot be read off the loadout: yaab's
  Soul Grinder loadout does not list those four weapons.) The picker says "Each choice equips its weapon".
- `validate.mjs` checks the shape (both keys present on every unit), that every row has a condition, that an
  `allegiance` is one of the unit's options and a `warlord` a unit of the faction, and that every detachment
  name exists in the faction. A detachment that exists only in another faction is listed, not failed: Shadow
  Legion is a Chaos Daemons detachment whose rows sit on Heretic Astartes sheets (the Chaos Space Marines copy
  of the sheet names it), and the shared Space Marines Outrider Squad carries Dark Angels' Darkflight Pursuit.

## Builder

- **Army data** (contract: `Army.toJSON`/`fromJSON`, add to the field list or it is dropped):
  - `entry.allegiance`: the chosen option name, or absent.
  - `army.warlordEntryId`: the entry id of the warlord, or absent.
  - YAAB1 export: a 9th tuple slot for `allegiance` and a top-level `w` = the warlord's INDEX into `e` (an
    index, so it does not force the 5th `[entryId, parent]` slot on), each written ONLY when the army uses
    them, so an army without them encodes byte-identically (bookmarked share URLs keep working).
  - `addUnit`'s stacking key includes `allegiance`.
- **`js/app/effective-keywords.js`** (new, hook-first): `App.effectiveKeywords(entry, army)` returns a NEW
  array (never mutate `entry.unitData`, the shared dataset object), cached per entry + selection. It also takes
  a bare unit (roster cards; no allegiance grants) and folds in the static `chapterKeywords`, so there is one
  way to get keywords. Also `App.entryAllegiance`, `App.isWarlord`, `App.allegianceWarnings`.
  Entry-level consumers switch to it: `validation.js hasKeyword` (Rule of Three Battleline exemption,
  Character), `kotc.js hasKw` (Battleline cap, Epic Hero, Infantry), `detail.js` (enhancement eligibility,
  `keywordsMissing`, keyword chips), `cards-mode.js` footer, `tts-export.js`.
- **Roster Battleline filter** follows the selected detachment (owner, 2026-12-12).
- **UI** (`js/ui/army-role.js`): an allegiance picker on a unit entry whose unit has an active `allegiance`
  group, and a "Warlord" toggle on one CHARACTER entry per army, both in the Details pane's add box when an army
  entry is open (toggle buttons in the site's `.btn` styling; pressing the pressed option clears it), plus
  "Warlord" / allegiance badges on the army list. `validation.js` also re-checks on `selectionChange`, since a
  detachment toggle changes keywords without touching an entry.
- **Unpicked mandatory allegiance**: no god keyword and a validation warning "Choose a Mark of Chaos"
  (or the group name). Never default (owner, 2026-12-12). Group `min`/`max` limits warn too.
- Leader attachment (reads `gdcLeadBy`) and stratagems (not matched to units) are unaffected.

## Out of this change

- cards (`cards.thewheeliebois.com`) reads `unit.keywords` and decodes 8 YAAB1 slots: it ignores the new
  slot safely, and printed cards show printed keywords until cards ports the helper (cards issue).

## Done means

- Static: DEATHWING on Captain in Terminator Armour in a Dark Angels army; Deathwing Assault is eligible.
- Dynamic: picking Khorne on a Chaos Space Marines unit makes Khorne-only enhancements eligible; choosing a
  detachment that grants Battleline lifts the Rule-of-Three cap for those units and shows them under the
  Battleline filter; the Tempestus case follows the warlord toggle; an unpicked mark warns.
- An existing saved army and an old YAAB1 code load unchanged; an army without the new fields exports the
  same code as before.
