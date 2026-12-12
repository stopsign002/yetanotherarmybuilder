# Export to Tabletop Simulator via Yellowscribe

yaab's **Export → Send to Tabletop Simulator** produces an 8-character code the Yellowscribe v2 mod accepts in Tabletop Simulator. Yellowscribe (https://yellowscribe.link, source https://github.com/ThePants999/Yellowscribe) builds the TTS datasheets from the uploaded file. It accepts BattleScribe `.rosz` or Rosterizer `.regiztry`, and `POST /makeArmyAndReturnCode?filename=<name>.regiztry` (the endpoint NewRecruit uses) turns a file into a code in one step. Codes expire after 10 minutes. The server sends no CORS headers, so the browser cannot call it: yaab-api forwards the file (route, limits and errors in [api/README.md](../../api/README.md), "Export").

## 1. The `.regiztry` yaab produces (`js/app/tts-export.js`)

A zip (STORED, no compression; one entry `roster.regiztry.json`) holding one
JSON document shaped for Yellowscribe's `bin/rosterizerParser.js`:

```
{ "assets": { "traits": [], "included": [ <unitAsset>... ] }, "errors": [] }
unitAsset = { "lineage": ["Unit"], "designation": "<datasheet name>",
  "name": <customName or null>, "aspects": {}, "classification": "Unit",
  "keywords": { "Faction": [<faction keywords>], "Keywords": [<other keywords>] },
  "assets": { "traits": [ <modelAsset>..., <unitAbilityAsset>... ], "included": [] } }
modelAsset = { "lineage": ["Model"], "classification": "Model",
  "designation": "<model type name>", "name": null, "aspects": {}, "quantity": N,
  "keywords": {}, "stats": { "M": S("6\""), "T": S("5"), "Sv": S("3+"), "W": S("2"),
  "Ld": S("6+"), "OC": S("2") },
  "assets": { "traits": [ <weaponAsset>..., <abilityAsset>... ], "included": [] } }
weaponAsset = { "lineage": ["Weapon"], "classIdentity": "Weapon",
  "classification": "Ranged Weapon" | "Melee Weapon", "designation": "<name>",
  "name": null, "aspects": {}, "quantity": 1, "keywords": {},
  "stats": { "Range": S("24\""), "A": S("2"), "BS": S("3+") | "WS": S("3+"),
  "S": S("4"), "AP": S("-1"), "D": S("1") },
  "assets": { "traits": [ <abilityAsset for each weapon keyword>... ], "included": [] } }
abilityAsset = { "lineage": ["Ability"], "classification": "Ability" | "Enhancement" | "Wargear",
  "designation": "<name>", "name": null, "aspects": {}, "text": "<rule text>",
  "keywords": { "Keywords": [] }, "assets": { "traits": [], "included": [] } }
S(v) = { "processed": { "format": { "current": v } } }
```

Mapping from a yaab army entry (see `js/army.js` entry shape, `docs/DATASET.md`
unit shape):

- **One unitAsset per entry**, `quantity`-expanded: an entry with `count` 2
  becomes two unitAssets. Attached leaders are their own unitAssets (the mod
  attaches in TTS). `designation` = `unit.name`; `name` = `entry.customName`.
- **Model types** from `unit.wargearProfile.modelsBySize[size]` when present, else from `unit.gdcComposition` lines of the form
  `"1 Intercessor Sergeant model"`, `"4-9 Intercessor models"`, `"1 Captain
  model"`: parse `<n>` or `<lo>-<hi>` + type name. Squad size = the entry's
  chosen size (`entry.squadLabel`/`selectedPts` → the matching
  `squadOptions[].models`, else `pointsOptions`/composition minimum). Fixed
  counts first, the open-range type takes the remainder. No composition →
  one model type named after the unit. Vehicles/monsters: one model.
- **Stats** per model type from `unit.modelStats` by name; when a type has no
  own row (Sergeant), use the row whose name is contained in the type name or
  the first row. Keys M T SV W LD OC → M T Sv W Ld OC.
- **Default loadout** from composition lines (else `unit.gdcLoadout`, else
  `wargearProfile.defaultsBySize`, else every weapon on every model, because a
  few datasheets carry no loadout) such as `"Every model is equipped with:
  A; B; C."` and `"The <type> is equipped with: ..."` (strip the leading count
  "1 "): names resolve to `unit.weapons` rows case-insensitively; a weapon
  with several profiles ("Plasma Pistol – Standard" / "– Supercharge") emits
  every profile whose name starts with the loadout name + " –". A loadout name
  that matches no weapon row becomes a Wargear abilityAsset (text from
  `unit.wargearAbilities` if present, else the name) so it is not lost.
- **Swaps** from `entry.wargear` (`{optionId, choice, count, items, label}`)
  against `unit.wargearProfile.rules` (legacy `options[]`): apply per copy to
  `count` models of the rule's model type (or the most numerous type when
  unconstrained), removing what is replaced and adding `items`, preferring
  models that still carry what is replaced and have not been touched yet, so a
  Sergeant's two swaps stack on the one Sergeant while three gauss reapers land
  on three different Warriors. A split-off group is named `"<type> w/ <gained>"`
  when its type has more than one group, so the TTS sheet tells the models
  apart. Ranged/melee from the weapon row's `_typeName`. Option rules are
  specified in [WARGEAR-RULES.md](WARGEAR-RULES.md).
- **Abilities**: every `unit.abilities[]` entry (core ones included, text
  from `description`) as unit-level abilityAssets; `unit.invulnSave` →
  ability "Invulnerable Save" text `"This model has a <n> invulnerable save."`
  (`invulnNote` appended when present); `entry.enhancements[]` → abilityAssets
  with classification "Enhancement" on the first model of the unit (name +
  description); `unit.wargearAbilities[]` as "Wargear" abilityAssets.
  Weapon keywords (`weapon.Keywords` split on ", ") → abilityAssets on the
  weapon with text from `weapon._keywordDefs[k]` (empty text allowed).
- **Keywords**: from the entry's effective keywords (`App.effectiveKeywords`:
  printed + chapter + detachment / allegiance / warlord grants,
  `docs/CONDITIONAL-KEYWORDS.md`). `keywords.Faction` = `[UI.factionShort(unit._factionName)]`
  plus the allegiance word if present in them (Imperium, Chaos,
  Xenos, Aeldari …: whatever `cards-mode.js` uses for its FACTION KEYWORDS
  footer — reuse that helper or copy its rule); `keywords.Keywords` = the rest.
- Markdown in texts (`**bold**`) is stripped to plain text (`UI.mdPlain`).

`App.TtsExport = { buildRegistry(army, opts) -> object, buildZip(obj, name)
-> Uint8Array, send(army) -> Promise<{code}>, open(army) }` (`open` is the menu
flow: build, send, show the modal or the download). `buildRegistry` is PURE
(no DOM, no fetch; takes `{ unitsById }` or reads `entry.unitData`) so a node
script can run it. The zip writer is a ~60-line STORED zip (local header,
central directory, EOCD, CRC-32 table); no library.

## 2. UI and flow

- Export menu (`js/ui/topbar-export.js` `mkItem`, plus the Settings drawer
  and command palette rows that mirror `btn-export-text`): **"Send to
  Tabletop Simulator"**, id `btn-export-tts`. Handler in `js/app/events.js`
  next to the other export buttons.
- Flow: build → `POST /api/export/tts` (body: the zip, `Content-Type:
  application/octet-stream`, header `X-Roster-Name`: the army name reduced to `[A-Za-z0-9 _-]`, spaces
  turned to `_`, at most 60 characters, plus `.regiztry`) →
  modal (reuse `#export-modal`'s structure/classes, own ids) showing the code
  in large monospace with a Copy button, the text "Paste this into the
  Yellowscribe v2 mod in Tabletop Simulator. The code expires in about 10
  minutes.", and a small "Yellowscribe is a third-party service" line with
  the link. On a failed send (network, 5xx, 502 `yellowscribe_unavailable`):
  toast the reason and offer **Download .regiztry** (same file; the friend
  uploads it at yellowscribe.link). Buttons styled like the rest of the
  modal's buttons, both themes.
- `scripts/verify/tts-export.mjs` is the check for the file format (node, no browser; run via docker
  `node:22-slim` with `app/` mounted): loads `data/dataset/current/
  adeptus-astartes.json` + `necrons.json`, builds a synthetic army of
  {Intercessor Squad ×10 with Sergeant thunder hammer + 2 grenade launchers,
  Captain in Terminator Armour with one enhancement, Necron Warriors ×10 with
  3 gauss reapers, a Leman Russ-like vehicle from any faction}, writes the
  zip to the out dir, POSTs it to `https://yellowscribe.link/getFormattedArmy
  ?filename=yaab.regiztry` and prints the parsed roster: assert unit count,
  model counts per unit (1 Sergeant + 9 Intercessors), the thunder hammer on
  exactly one model, 2 grenade launchers, 3 gauss reapers, the enhancement
  present, zero `errors`. Run it at most a handful of times (volunteer
  service). It needs no account anywhere.

## 3. Server and checks

The server side (`POST /export/tts`: signed in, 6 a minute, 1 MB octet-stream body, 15 s upstream timeout, `502 yellowscribe_unavailable`) is specified in [api/README.md](../../api/README.md) and not restated here. The client's `send()` reads `401` as "Sign in to send armies to Tabletop Simulator", `429` as "Too many sends; wait a minute and try again", `502` as "Yellowscribe is unavailable right now", and anything else as `Send failed (status)`; the modal then offers **Download .regiztry**.

The zip that `buildZip` makes is also what the **Download .regiztry** fallback hands the user.
