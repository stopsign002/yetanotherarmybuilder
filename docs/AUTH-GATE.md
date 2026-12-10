# Login gate

yaab is not publicly visible. Every request to `yaab.thewheeliebois.com` needs a signed-in, **approved** yaab account, except the sign-in page, the few static files it needs, and the `/api/*` auth routes it calls. Accounts are yaab's own: register, the owner approves in the admin panel, sign in. Owner decision (2026-11-02): yaab is no longer publicly visible.

Server side of the contract (`GET /auth/me`, the 401/403 answers): [api/README.md](../../api/README.md), "Consumers". Client behaviour after sign-in: [AUTH.md](AUTH.md).

## 1. Caddy (`~/sites/base/conf.d/yetanotherarmybuilder.caddy`)

- `handle_path /api/*` goes to `yaab-api:3000` with the `/api` prefix stripped. The API keeps its own per-route auth; `/api/auth/login|register|recover|logout|me` are reachable signed out.
- `@public path /login /login/* /css/tokens.css /js/vendor/fonts/* /img/*` is served from `app/` with no auth (`/login` is `no-cache`).
- Everything else goes through `forward_auth yaab-api:3000 { uri /auth/me }`. A `401` or `403` becomes `302 /login?next={uri}`. The shared `wb_session` cookie is stripped from the forward_auth request as well as from `/api/*`; yaab's own `yaab_sid` is forwarded, which is how `/auth/me` answers `200`.
- The gate therefore covers `index.html`, `sw.js`, every JS and CSS file and `/data/dataset/*`, so the game data is not downloadable signed out. Host jobs that need it (the pipeline, the bug fixer's `dataset-dump.mjs` smoke test) read `data/dataset/` from disk and are not affected. `sw.js` keeps network-first for navigations (a comment in it says why), so a signed-out device cannot keep showing a stale shell.
- Only an approved, non-revoked account can hold a session: login refuses pending accounts, and revoking deletes the user's sessions, so `/auth/me` answers `401` for both.

## 2. Sign-in page (`login/index.html`, `login/login.js`, `login/login.css`)

Static and buildless, no framework. The site CSP applies (`script-src 'self'`), so the JS is an external file with no inline handlers. It loads `/css/tokens.css` and the Cinzel fonts from `/js/vendor/fonts/`, uses the dark palette (no theme switcher), title "Sign in · YAAB".

Four panes, one visible at a time, switched without reloads:

1. **Sign in** (default): `POST /api/auth/login`. `200` goes to `next`; `401` "Wrong username or password."; `403 pending_approval` "Your account is waiting for approval…"; `429` "Too many attempts, wait a minute."; anything else "Sign-in failed (HTTP n)."
2. **Create account**: username (hint text states the format), password, confirm; `POST /api/auth/register`. A `200` with `recoveryCode` replaces the pane with the code in a large monospace box, a Copy button, a "write this down" note and "your account now waits for approval". Other errors show the API's `error` text.
3. **Recover**: username, recovery code, new password; `POST /api/auth/recover`. A `200` shows the NEW code, then "Continue" goes to `next`.
4. **Recovery code** (the display pane used by 2 and 3).

`next` is the `next` query parameter only if it is a same-origin path (starts with `/`, not `//` or `/\`, not `/login`), else `/`. Errors live in one `<p role="alert">` per pane, buttons disable while a request is in flight, and every control is a styled `.btn`.

## 3. In the app

- `App.Auth.init()` on a `401` or an answer without a username redirects to `/login?next=<here>`. A network error keeps the offline path, so a cached shell still opens offline.
- `handleSessionExpired()` and sign-out (`logout()`, and "Remove local data" after its wipe) also land on `/login`.
- Browser scripts run through `browse.sh` hit the gate and see the sign-in page. The suites sign in with an owner-approved fixture account (`claude_verify`): `FIXTURE_USER` and `FIXTURE_PASS` (from `~/sites/base/yaab-fixture.env`, passed with `BROWSE_ENV="FIXTURE_USER FIXTURE_PASS"`). `scripts/verify/_lib.mjs` `login(page)` posts `/api/auth/login` before navigating, and `boot()` prints `FAIL boot: redirected to /login` if the gate still wins. The account is real, on the live database: tag and clean up what it creates, and never create or approve an account from a script.
