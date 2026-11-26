# Glossary — click any core ability or weapon ability to read what it does

Owner, 2026-10-25: "I want all instances of ability keywords and weapon
skills to be clickable and bring up a description of what it is. For example,
stealth being listed in a detachment enhancement. Right now I have to go
somewhere else to look up what stealth means."

Module: `js/ui/glossary.js` (loaded by `index.html` right after
`js/ui/helpers.js` and before `js/ui/detail.js`). Styles: the `.glossary-term`
and `#glossary-pop` rules in `css/detail-pane.css`. Per-module exports:
`docs/MODULE-REFERENCE.md`.

## Data

The module reads `window.DC.abilityText` and `window.DC.abilities`, a small
store `js/data/dataset-loader.js` derives from the loaded dataset (`docs/DATASET.md`
§7): every core unit ability (`isCore`), every weapon's `_keywordDefs` entry and
`App.CORE_STRATAGEMS`, keyed by parameter-free id (`feel-no-pain`,
`sustained-hits`, `anti`, `deep-strike`, …) as `{ faction: 'core', raw_text }`.
`DC.abilities.get(id)` returns a display name only for ids whose printed name
is not just the title-cased id (`"Close-quarters"`); otherwise the glossary
title-cases the id (`benefit-of-cover` → "Benefit of Cover", small words
lower-cased). The store is built lazily on the first lookup and rebuilt when
the number of loaded factions changes. The text is GW's own, carried in the
dataset; when the store has no `anti` entry the module supplies one synthesised line.

Prose mentions come in three forms: bolded (`**Stealth**`, rendered by
`UI.mdBold` as `<strong>Stealth</strong>`), plain ("gains the Stealth ability"),
and bracketed capitals as 11e prose writes them (`[DEVASTATING WOUNDS]`,
`[SUSTAINED HITS 1]`).

## Contract

1. **Index.** Built on first use from the store: every id with
   `faction === 'core'`, collapsed to its base id (the shortest hyphen-prefix
   that is itself a core id), with `name` from `DC.abilities` when present else
   title-cased, and `text` = `raw_text || effect`. `anti` gets a synthesised
   core text with "<KEYWORD>" and "N+" placeholders. `UI.glossary.lookup(nameOrId)`
   → `{id, name, text, title}` or `null`: exact id, exact name
   (case-insensitive), then the name with a trailing parameter stripped
   ("Sustained Hits 2", "Feel No Pain 5+", "Scouts 6\"", "Rapid Fire 1",
   "Anti-Infantry 4+" → `anti` with the parameter kept in the title).
2. **Linking prose.** `UI.linkGlossary(html)` wraps mentions in
   `<button type="button" class="glossary-term" data-glossary="<id>">…</button>`
   without touching text inside tag attributes or inside an existing
   `button`/`a`/`script`/`style`. Whole words, longest term first. Rules that
   avoid false links:
   - Inside `<strong>` any term matches, case-insensitive.
   - Outside `<strong>` a term matches only in Title Case ("Lone Operative",
     "Stealth") or in brackets.
   - The single words that are also ordinary words — `Leader, Support, Hover,
     Heavy, Pistol, Assault, Blast, Lance, Psychic, Precision, Torrent, Melta,
     Scouts, Cleave, Smokescreen` — match outside `<strong>` only when followed
     by " ability"/" abilities" or preceded by "the "/"has "/"gains "/"gain "/"have ",
     and never when followed by another capitalised word ("Heavy Intercessor
     Squad", "Assault Intercessors" never link).
   - A trailing parameter directly after the term (` 5+`, ` 2`, ` D6`, ` 6"`)
     is part of the button label.
   `UI.mdBold` is wrapped at load (`UI.mdBold = s => UI.linkGlossary(base(s))`),
   which covers every renderer that goes through it (unit abilities, wargear,
   rule/stratagem/enhancement detail, detachment sheet, Play, Waha). Cards mode
   also goes through it; `#cards-mode .glossary-term` is neutralised in CSS
   (inherit font and colour, no border, `pointer-events: none`) so printed
   cards are unchanged.
3. **Chips.** The weapon-keyword (`.weapon-kw-tag`) and core-ability
   (`.core-ability-tag`) chips are `<button type="button">` elements built in
   `js/ui/datasheet-parts.js`, carrying `data-glossary` when the term is known
   and keeping their `data-tooltip`. A document-level click delegate on
   `.weapon-kw-tag, .core-ability-tag, .glossary-term` opens the popover (also
   on Enter/Space): lookup by `data-glossary`, then by the tag's text, then a
   fallback to the tag's `data-tooltip` text with the tag's label as the title.
   The hover tooltip still works on desktop.
4. **Popover.** One singleton `#glossary-pop` (`role="dialog"`,
   `aria-modal="false"`, labelled by its title): the term as written ("Feel No
   Pain 5+"), the rule text rendered through the ORIGINAL `mdBold` (no nested
   linking), and a × button (`aria-label="Close"`). Desktop (>820px): anchored
   under the clicked element, clamped to the viewport, max-width 360px,
   `position: fixed`, above the detail panes and below modals; closes on ×, Esc,
   outside click or another term. Phone (≤820px): a bottom sheet (full width,
   scrollable, safe-area padding) with the same close paths, registered with
   `App.backTrap.opened('glossary', close)` / `closed('glossary')` so hardware
   Back closes it. Focus moves to the popover on open and returns to the term
   on close. Styling uses tokens only; check every theme.
5. **Term styling.** `.glossary-term`: inline, inherits font and colour,
   dotted accent underline, no background, `cursor: pointer`; hover/focus →
   solid underline and a faint accent wash; inside `<strong>` it stays bold.
   The chips keep their own look plus `cursor: pointer` and a focus-visible
   ring.
6. **No writes.** The module reads `DC` and the DOM only; no storage, no
   `App.state`.

## Checking a change

Run a `~/sites/base/browser/browse.sh run` script at 1440 and 390 (signed in:
`docs/AUTH-GATE.md`). Pick a unit with Stealth and a weapon with Lethal Hits;
assert both chips are `<button>`s and that clicking the Stealth chip opens
`#glossary-pop` whose text equals `DC.abilityText.stealth.raw_text`, Esc closes
it, and the Lethal Hits chip shows the lethal-hits text. Assert
`UI.linkGlossary('Heavy Intercessor Squad has Lethal Hits and the Stealth
ability. Assault Intercessors. **Leader**')` links Lethal Hits, Stealth and
Leader only. In Waha open a detachment whose enhancement mentions Stealth and
assert the link opens a bottom sheet on a phone and `history.back()` closes it.
In Play expand a stratagem and click a linked term. Build's Add to Army still
works.
