# Caching, cache-busting and the service worker

Three layers keep a fix from getting stuck behind a cached copy of old code.
They compose rather than compete: layer 1 decides freshness, layer 2 changes the
URL so a stale copy cannot be matched at all, and layer 3 (the service worker)
only ever adds an offline fallback. It is network-first for navigations and
never cache-first for anything, so it cannot override the other two.

Storage keys, including the one Cache API entry, are listed in
`docs/STORAGE.md`.

## Layer 1: revalidation headers (the guarantee)

The host Caddy vhost (`~/sites/base/conf.d/yetanotherarmybuilder.caddy`, block
`@code`) sends `Cache-Control: no-cache` for `/`, `*.html`, `*.js`, `*.css`,
`/manifest.json` (an exact path, never `*.json`), `*.svg`, `*.png` and
`/data/dataset/*`. The browser keeps its copy but must revalidate with
`If-None-Match` on every load: Caddy answers `304` when unchanged and `200` with
fresh bytes when changed. A fix is therefore live on the next ordinary reload,
and `*.js` covers `/sw.js`, which matters most (see rule 1 below).

Deliberately not covered: the woff2 fonts, which are effectively immutable.
`/login*` is sent `no-cache` by its own matcher.

`/data/dataset/*` is served `no-cache` so a `yaab-data approve` or `rollback` is
visible on the next load. The dataset is served from disk by Caddy; the service
worker never touches `/data/` (rule 4).

## Layer 2: version stamp

`scripts/stamp-assets.mjs` appends `?v=<App.CHANGELOG.version>` to every local
`js/` and `css/` reference in `index.html`: 128 URLs today (95 scripts, 33
stylesheets). The version is read from `js/data/changelog-data.js`, so there is
one source of truth. One run also rewrites:

- the `build <version>` text in `#boot-build` on the boot splash, so "am I
  running the new code?" is answerable by looking at the loading screen;
- `const VERSION` in `sw.js` (`yaab-shell-<version>`), the cache name.

The stamp changes the URL itself each release, which covers heuristic and proxy
caches that ignore `no-cache`. Facts to keep in mind:

- **Run `node scripts/stamp-assets.mjs` after every changelog version bump** and
  stage `index.html` **and** `sw.js` with the code change. `--check` exits 1 on a
  stale `index.html`, `sw.js` or build id; nothing runs it automatically (there
  is no CI).
- It is idempotent: an existing `?v=` is replaced, not duplicated.
- Font preloads are skipped on purpose so their URLs keep matching the CSS
  `@font-face` URLs.
- It only rewrites `src=`/`href=` attributes that are literally in
  `index.html`. Two things therefore carry their stamp another way:
  `js/theme-boot.js` appends the theme stylesheet and borrows the `?v=` off the
  `css/tokens.css` link; `js/app/sw-register.js` registers `/sw.js` with **no**
  version, and must stay that way (a changed worker URL creates a second
  registration instead of updating the first).
- `--data <hash>` suffixes the token as `<version>-d<hash>`; the v2 data flow
  does not use it.
- **Data-only deploys need no stamp.** An approve swaps files under
  `data/dataset/current/`, which Caddy serves `no-cache` and the worker never
  touches. **Do not bump the changelog version for a data refresh:**
  `js/app/changelog.js` lights the "What's new" dot by comparing
  `App.CHANGELOG.version` with `yaab_changelog_seen`, so a bump would badge every
  user over an unchanged changelog.

Forgetting layer 2 degrades gracefully but not completely. Layer 1 still
revalidates, but with an un-moved `?v=` the worker's stale-while-revalidate
serves the old copy of each asset for one load before the revalidated one lands,
so a user can see one stale load. It never becomes a permanent stale-fix bug.

## Layer 3: the app-shell service worker (`sw.js`)

Why it exists: Chrome offers "Install app" only when a worker with a fetch
handler is registered, and offline support follows from it. Boot needs only the
app's own code (the dataset is not cached, see rule 4, and user data is in
`localStorage`), so with the worker a repeat visit boots with no network.
Registration is fire-and-forget (`js/app/sw-register.js`, on `window.load`, with
`updateViaCache: 'none'`); without a worker the app behaves exactly as before.

**The four rules** (the full text is the comment at the top of `sw.js`):

1. **`sw.js` is never cached by itself.** Caddy sends `no-cache` for `*.js`, the
   registration passes `updateViaCache: 'none'`, and `ours()` refuses to
   intercept `/sw.js`. A cached worker cannot be replaced by a fixed one, and
   this is what keeps `sw-kill.js` reachable.
2. **Navigations are network-first with no timeout.** The cached shell is served
   only when the fetch actually fails. A timer cannot tell "slow" from
   "offline" and would pin a slow device to a stale shell: do not add one. A
   hanging network hangs the navigation, exactly as it would with no worker. The
   shell is stored under the fixed key `/index.html` (never per request URL:
   shared armies arrive as `/?a=YAAB1:...`, so per-URL keys would grow without
   bound) and only when the response is a real 200.
3. **Static assets are stale-while-revalidate, never cache-first.** The lookup
   is an exact match (never `ignoreSearch`), so a new `?v=` URL is a guaranteed
   miss and goes to the network. The cache self-heals within one extra load even
   if `VERSION` never moves. A revalidated response is written only when its
   `ETag` differs, to avoid rewriting the whole shell to disk on every load.
4. **`/api/` and `/data/` are never touched.** `/api` is user data behind an
   auth cookie. `/data` holds the generated dataset (`/data/dataset/*`) and the
   frozen GDC snapshot the pipeline keeps as a fallback. Because the worker
   never intercepts `/data/`, an approve or rollback shows on the very next load with no
   `VERSION` bump, and `?data=candidate:<id>` can never be served stale. The
   flip side: game data is not available offline, so a first offline visit has
   no data. `js/data/*` is under `/js/`, not `/data/`, so it **is** cached (the
   loader, the stratagem data, the changelog).

Login gate: Caddy gates the shell, so a signed-out navigation is a 302 to
`/login`. Rule 2 is what stops a signed-out device from showing a stale cached
shell forever; a genuine network failure still falls back to the shell
(`docs/AUTH-GATE.md`).

**`SHELL` is deliberately tiny**: `/`, `/index.html`, `/manifest.json` and the
icons under `/img/`. It is the offline navigation fallback, not a precache
list. Every stamped file `index.html` references is requested on every load
anyway, so rule 3 caches them on the first load for free (about 2.6 MB of
scripts and styles plus the shell). **Do not add files to `SHELL` when you add a
module.**

**`VERSION` is the cache name and carries the `?v=` token**, written by
`stamp-assets.mjs` in the same pass as `index.html`. The coupling is
load-bearing: the Cache API keys on the full URL including the query, so a
release rotates every stamped URL at once, and if `VERSION` did not move with
them `activate()` would never delete the superseded generation. Never hand-edit
it. `activate()` deletes every cache whose name is not `VERSION`, then claims
clients; `install` calls `skipWaiting()`.

## Rollback

- **L1: stop new installs.** Revert `js/app/sw-register.js` to a no-op. Existing
  installs keep working correctly (rules 2 and 3 mean they still see every
  deploy). Cleans nothing up.
- **L2: remove it everywhere.** `cp sw-kill.js sw.js`, revert `sw-register.js`,
  run `node scripts/stamp-assets.mjs`, commit, push. Every client drops the
  worker and all caches on its **next navigation**, guaranteed by the three
  mechanisms in rule 1. Leave it in place **at least 30 days** before restoring
  `sw.js` from git, so rarely used devices are cleaned up too.
  `sw-kill.js` calls `event.waitUntil` around its async cleanup; without it the
  browser may terminate the worker at the first `await` and the kill switch
  kills nothing.
- **L3: one device.** The console one-liner at the bottom of `sw.js`:
  unregister every registration, then delete every cache.

A stale worker is the usual cause of "works in a private window but not my
normal browser, and a hard refresh doesn't help". Rules 1 to 3 are the design
that prevents it; if it recurs, use L3 on that device and look for a rule that
was relaxed.

## Verifying

`~/sites/base/browser/browse.sh run ./scripts/pwa-check.mjs <outdir>` runs 25
checks against the live site in headless Chrome: installability, cache hygiene
(one cache, its name equal to the live `?v=` stamp, nothing under `/api` or
`/data`) and an offline reload. It is read-only. **Known gap:** the script does not
call `login(page)` from `scripts/verify/_lib.mjs`, and the site is login-gated
(`docs/AUTH-GATE.md`: `/sw.js` and the shell are behind the gate), so run as is it
exercises what a signed-out visitor gets rather than the signed-in shell. Add the
sign-in before relying on its cache-hygiene and offline results.

The test that matters is not in that script, because it needs a real deploy
between two page loads: bump `version` in `js/data/changelog-data.js`, run
`stamp-assets.mjs`, deploy, then do an **ordinary reload** (F5, not
Ctrl+Shift+R, DevTools closed) and confirm the change is visible on that load.
Do it twice; a stale-shell failure has shown up only on the second deploy.
