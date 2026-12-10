# CSS

How the stylesheets in `css/` are organised, which rules keep the cascade
predictable, the scale tokens every value snaps to, the breakpoints, and how to
prove a CSS change did not alter anything it should not have. File-by-file
module notes are in `MODULE-REFERENCE.md`; theme mechanics (how
`css/themes/brutalist.css` is loaded and what it overrides) are in
`ARCHITECTURE.md`; where to put a new rule is a checklist in `UI.md`.

## Cascade order

`index.html` links one stylesheet per file, in tiers, and that `<link>` order
**is** the cascade order. There is no `@layer`: cascade layers change how
specificity is compared, which would make the order proof below meaningless.
When two rules have equal specificity and match the same element, the later
file wins. The tier comment at the top of the link block in `index.html` is the
authoritative list; do not keep a second copy elsewhere.

| tier | what lives there | files |
|---|---|---|
| 0 tokens | `:root` custom properties, `@font-face`, `@keyframes` shared by more than one file | `tokens.css`, `keyframes.css` |
| 1 base | element defaults, buttons, forms, modal, panel, dropdown, toast | `base.css`, `buttons.css`, `dropdown.css`, `forms.css`, `modal.css`, `panel.css`, `toast.css` |
| 2 layout | app shell, topbar, mode shell, expand-pane, cold-start splash, settings drawer, auth, admin | `admin.css`, `auth.css`, `cold-start.css`, `expand-pane.css`, `mode-shell.css`, `settings-drawer.css`, `shell.css`, `topbar.css` |
| 3 components | one file per component, all of its states | `army-list.css`, `atmosphere.css`, `bug-report.css`, `changelog.css`, `command-palette.css`, `detail-pane.css`, `kotc.css`, `offline-pip.css`, `particle-fx.css`, `roster.css`, `unit-card.css` |
| 4 modes | one file per mode | `build-mode.css`, `cards-mode.css`, `play-mode.css`, `waha-mode.css` |
| 5 responsive | phone layout for everything (`@media (max-width: 820px)` and narrower) and the `.mobile-*` tab bar | `mobile.css` |
| 6 theme | not linked; `js/theme-boot.js` appends the chosen theme last, so it wins every equal-specificity tie | `themes/brutalist.css` |

Within a tier, files are alphabetical unless a file's header comment says why
not. Every file starts with a header comment naming its tier, what it owns, and
how many rules it holds on behalf of another file.

### Rules

- **One file per component, no patch files.** Do not add a late "polish" or
  "fixes" file to win a tie; fix the rule where it lives.
- **A rule lives with the owner of its subject compound** (the last compound
  selector). `#play-mode .detail-section-title` is Details-pane styling and
  belongs in `detail-pane.css`; a mode file holds only rules whose subject is
  the mode's own class.
- **Inside a file**, rules read base, variants, hover, selected, selected:hover,
  faction themes, then media queries, reduced-motion last, except where the
  cascade forbids it.
- **A rule that cannot sit with its owner** (it must keep its place relative to
  an equal-specificity rule in another file) stays in that other file and carries
  a `/* order: ... */` comment naming the rule it must follow or precede; the
  file header counts them. Do not move one back to its owner without running the
  order check below.
- **Never raise specificity to dodge an order conflict** (`.a.a`, doubled ids,
  extra ancestors added only to win). If two rules must keep their order, they
  live in the same file, in that order.
- A new component gets its own tier-3 file, linked from `index.html` in that
  tier's alphabetical slot with the same `?v=` stamp (see `CACHING.md`).
- The service worker needs no change when a stylesheet is added or moved.

## Scale tokens

Sizes, spacing, radii, shadows, tracking and translucent overlays snap to
scales defined once at the top of `css/tokens.css`. Change density or type
there, not per file, and use the token in new CSS rather than a literal.

| property | tokens |
|---|---|
| `font-size` | `--fs-2xs` 10px, `--fs-xs` 11, `--fs-sm` 12, `--fs-md` 13, `--fs-base` 14, `--fs-lg` 16, `--fs-xl` 18, `--fs-2xl` 22, `--fs-3xl` 28, `--fs-display` 48 |
| `padding`, `margin`, `gap`, `inset`/`top`/`left`/... | `--sp-1` 2px through `--sp-15` 64px (`--sp-4` 8px, `--sp-6` 12px, `--sp-8` 16px) |
| `border-radius` | `--radius-xs` 3px, `--radius-sm` 4, `--radius` 6, `--radius-lg` 10, `--radius-pill` 999 |
| `box-shadow` (plain elevation only) | `--shadow-sm`, `--shadow`, `--shadow-lg`, `--shadow-xl` |
| `letter-spacing` | `--tr-tight` .02em, `--tr-normal` .04, `--tr-wide` .06, `--tr-wider` .08, `--tr-widest` .12 |
| white-on-dark fills and borders | `--ov-1` .04 alpha through `--ov-6` .25 |
| black fills and borders | `--sh-1` .15 alpha through `--sh-4` .6 |

What stays literal on purpose:

- Print geometry: anything in `mm`/`pt` and everything under `@media print`
  (the printable card templates, `.dcc-*` in `cards-mode.css`).
- 1px hairlines, `0`, `%`, `vw`/`vh`, `em`/`rem`, `clamp()`, `auto`.
- The `820px` breakpoint value.
- Coloured glows, inset shadows, focus rings and faction accent shadows
  (`var(--accent...)`); only plain `0 Ypx Bpx rgba(0,0,0,a)` elevation shadows
  use the `--shadow*` tokens.
- Faction colours, named accents and gradients.

Colours come from the theme tokens (`--bg`, `--panel-bg`, `--text`, `--accent`,
`--border`, ...), never from a literal, so every theme is covered by
construction.

## Breakpoints

- **Phone: `max-width: 820px`.** Every phone rule lives in `mobile.css`
  (tier 5). The bottom tab bar replaces the three-column desktop layout and the
  topbar is hidden.
- **Narrow-tablet band: 821-860px.** Too narrow for the three-column grid, too
  wide for the tab-bar layout. Army, Units and Details stack in a flex column
  and the page scrolls. The rules are bounded to `(min-width: 821px) and
  (max-width: 860px)` (`base.css`, `shell.css`, `expand-pane.css`,
  `build-mode.css`, `panel.css`) so their `height: auto` / `max-height` do not
  leak into the phone layout. The column is a flex container with `!important`
  and id selectors, not a one-column grid: the panels carry `grid-row: 2`, so in
  a one-column grid they auto-place into implicit columns and the Army panel
  collapses to zero width; the ids also beat `expand-pane.css`'s `!important`
  column templates.
- **Topbar squeeze: 821-900px.** The topbar is still shown but its content is
  wider than the bar, so Settings and Help drop to icon-only and the gaps
  tighten (`topbar.css`). A `max-width: 960px` rule there stops the brand block
  from pushing the modes off the row.
- Any other threshold is deliberate and carries a comment saying why. Do not
  "align" a stray breakpoint to 820 unless it really means "phone".

Reduced motion is honoured twice: the `prefers-reduced-motion` media query and
the in-app `body.reduce-motion` class; a new animation needs both (see
`base.css` for the global switch and `play-mode.css` for a component example).

## Proving a CSS change

A pure move, merge or tidy must not change what any element computes to. Three
scripts in `scripts/verify/` prove that. Run them whenever a rule moves between
files, a file is added, merged or reordered, or a tie-break could have changed.
A small edit that only changes values does not need them.

### 1. `css-order-check.py`: did the cascade order survive?

```
git archive HEAD css index.html | tar -x -C /tmp/old      # the old tree
scripts/verify/css-order-check.py /tmp/old . [matches.json.gz] [--max N] [--quiet] [--empty-disjoint]
```

A tree is a directory holding `index.html` and `css/`. Stylesheets are read in
`<link>` order, then `css/themes/brutalist.css` last. For every pair of
declarations where the old order had D1 before D2 with the same property (a
shorthand and its longhand count as the same), the same `!important` flag, equal
specificity, the same pseudo-element and selectors that can match the same
element, D1 must still precede D2 in the new tree. Every violated pair is
printed and the exit code is 1. It also fails on declarations that disappeared
without being provably dead, declarations that appeared, selectors that
vanished, and lost or reordered `@keyframes`, `@font-face` and `:root` tokens.
Pure python3.

Without a `matches.json.gz` (the match map written by the capture below) it
assumes every pair can match the same element, which is the strict mode and is
enough for a small edit. With one, only pairs that really co-match are checked.

### 2. `css-cascade.mjs`: capture computed styles and the match map

```
BROWSE_ENV="FIXTURE_USER FIXTURE_PASS CSS_FROM" \
  ~/sites/base/browser/browse.sh run scripts/verify/css-cascade.mjs <outdir>
```

Drives the live app through a fixed list of states in several themes and widths
and writes, per `<theme>-<width>-<state>.json.gz`, every element's computed
style (plus `::before`/`::after` with content), and once per run
`matches.json.gz`: for each selector, the set of elements it matched in any
state. Two selectors can co-match when their sets intersect.

- The site is behind the login gate, so the run needs `FIXTURE_USER` and
  `FIXTURE_PASS` (from `~/sites/base/yaab-fixture.env`) forwarded with
  `BROWSE_ENV`; without them it stops at the `/login` redirect. It is
  read-only against the app, but it does sign in as that account.
- `CSS_FROM=/out/candidate` serves `index.html` and every `css/*` request from
  that directory (copied into the output directory before the run) instead of
  the live server, so a candidate tree is measured without touching live.
- `THEMES` (default `grimdark,brutalist,brutalist-dark`), `WIDTHS` (default
  `1440,390`), `STATES` (default all) narrow the run.
- States: `00-boot`, `01-empty`, `02-build`, `02h-card-hover`,
  `02s-selected-hover`, `02f-focus`, `02x-export-menu`, `02a-army-hover`,
  `03-army-phone` (phone only), `04-cards`, `05-play`, `06-waha`, `08-drawer`,
  `09-palette`, `10-changelog`, `11-glossary`. A state that cannot be reached
  is reported, not skipped silently.
- Animations, transitions and the caret are switched off during capture so two
  runs of the same CSS are identical.

### 3. `css-cascade-diff.mjs`: did anything compute differently?

```
node scripts/verify/css-cascade-diff.mjs <beforeDir> <afterDir>
```

Plain node, no browser. For every state present in both capture directories it
reports missing or extra elements and each property whose value differs, as
`state  path (tag#id.classes)  prop: before -> after`, collapsing repeats
(`xN`). Exit 1 on any difference; a clean run prints
`N states, M elements, 0 differences`.

### The routine for a no-visual-change CSS edit

1. Capture the live app (the before set) with `css-cascade.mjs`.
2. Make the edit in a copy of the tree; capture it again with `CSS_FROM` (the
   after set, and the `matches.json.gz`).
3. `css-order-check.py <old> <new> matches.json.gz` reports 0 violations and no
   lost selector, keyframe, font or token.
4. `css-cascade-diff.mjs <before> <after>` reports 0 differences.
5. After deploying, run the page suites that touch the CSS (`scripts/play-e2e.mjs`,
   `scripts/pwa-check.mjs`, `scripts/verify/*.mjs`) and shoot the affected pages
   in all three themes at desktop and phone widths.

A change that is meant to look different (a token value, a density change) is
reviewed by eye in all three themes at both widths instead; the capture diff
would just list the intended changes.
