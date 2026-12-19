# Decisions that were reversed

One line each: what we do now, what it replaced, and why. Read this before
"restoring" something that looks missing. The current design is documented in
the topic docs; this file only records why it is not the old way.

## Game data

- We build game data with `pipeline/` into a gitignored `data/dataset/` that a
  person approves. (Was the 40kdc `js/vendor/dc-bundle.js` + `js/data/dc-adapter.js`
  + overlay layers, committed and auto-deployed weekly by `yaab-pipeline.sh`,
  until 2026-10-31; changed because corrections could live in three places with
  the later one silently winning, the validator checked shape but not values,
  and every deploy was a ~13 MB commit.)
- We take GW's app data (below) and the MFM as primary for every faction, with
  40kdc only as a pinned snapshot for what the app records have no structured
  form of. (Was 40kdc primary
  with GDC as a per-faction overlay until 2026-10-31; changed because 40kdc lags
  codex drops by weeks and carried 10th-edition leftovers.)
- We extract GW's app data ourselves (`pipeline/extract/app-fetch.py` downloads
  the app package, `extract/app.mjs` turns its `assets/dump.json` into the same
  GDC-shaped records; `sources.json` `primary: "app"`), keeping the GDC
  snapshot only as the `--source gdc` fallback and parity oracle. (Was GDC's
  published conversion, read from a committed snapshot, until 2026-12-10;
  changed because the dump is the source GDC and 40kdc both derive from, GDC is
  one maintainer's unpublished converter that hand-edits GW's text, and nothing
  refreshed yaab's snapshot, so new data versions never reached a candidate.)
- We have no corrections layer; `pipeline/aliases.json` only joins names.
  (Was stat/text/points override files plus hand maps in the adapter until
  2026-10-31; changed because hand-patched values drift from GW's data and hide
  the real source bug.)
- We go live only by `yaab-data approve <id>`; not approving is the pause.
  (Was a `~/sites/base/DATA-FREEZE` file that stopped the auto-refresh, from
  2026-09-17 until 2026-10-31; changed because a freeze file is a hidden global
  switch, where an approve is a reviewed diff.)
- `yaab-data approve <id>` deletes every candidate built at or before `<id>`.
  (Was never pruned, approve leaving even the approved candidate behind, until
  2026-12-12; changed because `candidate/` grew without bound — 11 dirs,
  223 MB — on a disk-tight box, yaab#142.)
- We do not cache factions in IndexedDB and never bump `DB_VERSION` for a data
  change; the loader fetches `data/dataset/` on every load. (Was a parsed-faction
  cache invalidated by `DB_VERSION` bumps until 2026-10-31; changed because the
  server-side dataset plus `no-cache` revalidation makes a client cache pure
  staleness risk.)
- We clone allied units into each host faction file at build time
  (`pipeline/build.mjs`). (Was attached lazily in the browser by `dc-adapter.js`
  until 2026-10-31; removed with the adapter.)
- We take the MFM as the only oracle for points, and the owner's oracle for
  Leader/Support attachments. (Owner ruling 2026-09-10; GDC or 40kdc saying an
  option is free is the source being wrong, not a conflict to research.)

- Keyword checks (Rule of Three, King of the Colosseum, enhancement
  eligibility, the roster's Battleline chip, cards and TTS keywords) read an
  entry's effective keywords, `App.effectiveKeywords`, which adds GW's
  detachment / allegiance / warlord grants. (Was the printed `unit.keywords`
  only until 2026-12-12; changed because GW grants Battleline, god keywords
  and CHARACTER by choice, and the owner ruled that the Battleline filter
  follows the selected detachment. `docs/CONDITIONAL-KEYWORDS.md`.)

## Service worker and caching

- We run a real app-shell service worker: network-first navigations with no
  timeout, stale-while-revalidate assets, `/api/` and `/data/` never touched.
  (Was a cache-first precaching worker until 2026-04-27, then the `sw-kill.js`
  kill switch until 2026-08-16; changed because cache-first made every fix need
  a version bump and two reloads, "works in a private window but not my normal
  browser". It came back because Chrome will not offer "Install app" without a
  fetch handler.)
- We have no navigation timeout. (The fuel/meds pattern raced a 1500 ms timer;
  dropped because a slow connection then got the stale shell, and slow is not
  offline.)

## Site and structure

- The whole site is login-gated: Caddy `forward_auth` to `GET /auth/me`, signed
  out → `/login`. (Owner, 2026-11-02. Was public until then.)
- We load every feature module eagerly with a `<script defer>`. (Was a
  `js/app/lazy-modules.js` placeholder loader; removed, a new module is one more
  script tag.)
- Waha always lists Legends datasheets, each marked with an amber "L". (Owner,
  2026-12-19. Was only when Build's Legends toggle was on; changed because Waha is
  for looking things up, and a unit you can't find reads as missing data.)
- Play mode has no wound tracker: "wounds are tracked on the board, not in the
  app". (Owner request 2026-09-24 removed the earlier wounds stepper.)
