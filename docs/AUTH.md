# AUTH.md

The client side of accounts: `App.Auth`, the auth modal, the topbar account menu, sign-out, and how the page reacts when the server says the session is gone. The server contract (routes, status codes, limits, session and cookie mechanics, the CSRF defence) is in [api/README.md](../../api/README.md) and is not repeated here. The sign-in page and Caddy gate are in [AUTH-GATE.md](AUTH-GATE.md); the cloud sync that depends on auth is in [SYNC.md](SYNC.md).

Files: `js/app/auth.js`, `js/ui/auth-modal.js`, `js/ui/auth-button.js`, `js/app/signed-out-banner.js`, `js/app/pending-approval-banner.js`, `login/login.js`.

## 1. Model

Username and password only: no email, no email reset, no OAuth. Register returns a one-time recovery code and **no session**; the account is `pending` until an admin approves it. Login and recover set an httpOnly Secure SameSite=Lax cookie `yaab_sid`, valid 365 days and renewed while in use. The cookie is the source of truth on the client. Everything else (the `yaab_auth_session_hint` localStorage value, `App.Auth._user`) is cosmetic UI state derived from it. A lost recovery code together with a lost password is an unrecoverable account, by design.

Because the site sits behind the login gate, a signed-out visitor never reaches the app: signing in, creating an account and recovering happen on `/login` (`login/login.js`, see AUTH-GATE.md). The modal flows below remain in the app for the cases the gate does not cover (change password, the recovery-code view, and a device that is offline with no stored hint).

## 2. `App.Auth` (`js/app/auth.js`)

All calls are same-origin `fetch` to `/api/auth/*` with `credentials: 'same-origin'`, JSON in and out. `jsonFetch` always sends `Content-Type: application/json`, so **every POST must carry a body** (`{}` at minimum): Fastify answers `400` to a JSON content type with an empty body before the route runs. It throws an `Error` with `.status` and `.data` on non-2xx.

| Function | Behaviour |
|---|---|
| `init()` | Shows any queued flash toast, primes the user from the hint, then `GET /auth/me`. A username in the answer sets the user (with `is_admin`). A `401` or an answer without a username clears the user and redirects to `/login?next=<here>`. A network error keeps the hint, so the app opens offline and Sync treats it as offline. |
| `getCurrentUser()`, `isSignedIn()`, `isAdmin()` | Read `_user`. `is_admin` always comes from the server, never from the hint. |
| `register(u, p)` | `POST /auth/register`; returns `{ username, recoveryCode, pending }`. The caller must show the code at once. It signs in only when `pending` is false, which the server never returns today. |
| `login(u, p)` | `POST /auth/login`; sets the user from the response, or re-fetches `/me` when no username comes back. |
| `logout(opts)` | `POST /auth/logout` with body `{}` (errors swallowed), clears the user with `{ reason: 'logout' }`, then redirects to `/login` unless `opts.redirect === false`. No dialog. |
| `signOut()` | The one user-facing sign-out; the topbar menu and the Settings drawer both call it. See section 5. Returns `{ removedData, cancelled }`. |
| `recover(u, code, newPw)` | `POST /auth/recover`; the server ends every other session, issues a fresh cookie and a NEW recovery code. The client sets the user, learns `is_admin` from `/me` in the background, and returns the response so the caller can show the new code. |
| `changePassword(old, new)` | `POST /auth/change-password`. The server answers `401` both for a dead session and for a wrong old password, so on a `401` the client asks `/me`: if that is `401` too, it calls `handleSessionExpired()` and tags the error `sessionExpired: true`; otherwise the old password was wrong. |
| `onChange(fn)` | Subscribe to user changes; the listener gets `(user, meta)` and `meta.reason` is `'expired'` or `'logout'` for sign-outs. Returns an unsubscribe function. |
| `handleSessionExpired()` | The single funnel for "the server says my cookie is dead": if signed in, clear the user with `{ reason: 'expired' }`, toast "Your session expired — sign in again to keep syncing." and redirect to `/login?next=<here>`. |
| `primeFromHint()` | Sets `_user` from the hint without firing `onChange`. |

`setUser()` is the single funnel for state changes: it updates `_user`, mirrors or clears the hint and fires listeners. Do not write `_user` directly. `login` / `register` / `recover` 401s are wrong credentials, not dead sessions, and never call `handleSessionExpired`.

Sync's `apiFetch` calls `handleSessionExpired()` for a `401` from any `/api/*` request. Admin, bug-report, Cards mode, the pending-approval banner (which also stops polling on a `401` or `403` until the next auth change, and does not poll while the tab is hidden) and `changePassword` do the same. Do not swallow a `401` in a feature module; route it through that funnel.

## 3. Auth modal (`js/ui/auth-modal.js`)

`UI.showAuthModal(mode, opts)` renders into the single backdrop `#modal-auth`.

| Mode | Notes |
|---|---|
| `'login'` (default) | Username and password; links to register and recover. |
| `'register'` | Username (`[A-Za-z0-9_.-]{3,32}`) and password twice. On success it moves in place to the recovery-code view. |
| `'recovery-code'` | **Locked**: no ×, and Escape and backdrop taps are ignored, until "I have saved this" is ticked and Done pressed. `showAuthModal` and `showAuthChoice` calls made meanwhile wait. The code is written with `textContent` only, never `innerHTML`, and is never logged. Copy and Download-as-.txt buttons. `opts.recovered` words it for the post-recover case. |
| `'recover'` | Username, recovery code, new password. On success it shows the NEW code in the locked view, the user is signed in, and the old code is dead. The modal locks before the request, so a dialog the sign-in triggers (sync's account-switch question) queues behind the code. |
| `'change-password'` | Old password and new password twice. A `429` says "Too many attempts". |

`UI.showAuthChoice({ title, message, choices: [{ id, label, className }], cancelId, dismissible })` renders a choice dialog in the same backdrop and resolves with the chosen id (or `cancelId` on ×, Escape or a backdrop tap when `dismissible`; a non-dismissible one has no × and ignores all three). Every choice is a real `.btn` (`btn-accent`, `btn-danger`, `btn-outline`). It is used by `signOut()` and by sync's account-switch gate. The app never uses `confirm()` for these.

Two patterns every renderer shares:

1. **`form="<FORM_ID>"` on submit buttons.** The submit button is rendered into `.modal-footer`, a sibling of the `<form>`, because the footer is pinned at the bottom of the modal. A submit button outside its form does nothing without a matching `form` attribute. Each renderer defines `const FORM_ID = 'auth-form-<view>'`.
2. **`setBody()` unwraps the outer `.modal`.** Renderers return `<div class="modal">…</div>`; `setBody()` replaces the inner contents with that node's children so `.modal` is never nested (a nested one ignored the outer `max-height` and pushed the footer off screen on phones).

Password inputs are cleared before the `await` in every submit handler so cleartext does not sit in the DOM during the request. Inputs cap at `maxlength="128"`; the server accepts 8 to 256.

## 4. Topbar button (`js/ui/auth-button.js`)

Registers through `App.hooks.armyToolbarActions` with `region: 'icon'`, which is special-cased so this one button stays on the topbar shelf while other icon-region buttons go to Settings. The generic mounter's placeholder is replaced in the `bootstrap` hook by `buildSignedOut()` or `buildSignedIn(username)`, and the same hook starts the init chain:

```js
App.Auth.init().catch(()=>{}).finally(() => App.Sync.init());
```

Sync needs Auth's resolved state, so never call `Sync.init` before `/me` settles. The button uses the class `topbar-action-btn` (not `topbar-icon-btn`) and re-renders from `App.Auth.onChange`. `.auth-menu[hidden] { display: none; }` in `css/auth.css` must stay, or the menu is always visible.

Signed-in menu items: **Sync now** (`App.Sync.syncNow()`: re-arms parked ops, cuts a backoff short, pulls, drains), **Admin…** (admins only), **Change password**, **Sign out**.

## 5. Sign-out (`App.Auth.signOut()`)

A styled dialog (`UI.showAuthChoice`): **Keep local data**, **Remove local data**, **Cancel**. Cancel, ×, Escape and a backdrop tap do nothing and leave the user signed in. If sync has queued changes the dialog says how many and whether they can still be uploaded.

- **Keep:** `logout()`, toast. Everything stays on the device, still tagged with this account in `yaab_sync_owner`, so a different account signing in later is asked what to do with it (SYNC.md section 9) instead of absorbing it. The sync queue is kept for this account's next sign-in.
- **Remove**, in this order: (a) while still signed in, `App.Sync.drainNow(8000)` pushes the queue (it gives up early on an error or when offline); (b) `logout({ redirect: false })`; (c) `App.Sync.wipeAccountData()` resets the in-memory army list and removes every key in `App.Sync.ACCOUNT_LOCAL_KEYS`; (d) the page navigates to `/login`, a fresh load that drops every module's in-memory copy of the bag, which would otherwise write the removed data back. A flash toast stored in `sessionStorage.yaab_flash_toast` is shown once by the next `Auth.init()` and warns if some changes could not be uploaded.

The wipe list lives only in `App.Sync.ACCOUNT_LOCAL_KEYS` (derived from the synced-key list). Never copy it into a call site: two hand-copied lists drifted once and leaked one user's queue into the next user's cloud account. A new sign-out entry point calls `signOut()`.

## 6. Banners

`signed-out-banner.js` shows a strip when a session is lost while the page is open, and a dot on the mobile More tab. With the gate in place a lost session normally redirects to `/login` first, so the strip matters only where the redirect cannot run. `pending-approval-banner.js` is the operator banner: pending accounts and open bug reports, polled every 60 s for admins (see [ADMIN_API.md](ADMIN_API.md)).

## 7. Don't break

- The cookie name is `yaab_sid`; renaming it signs everyone out and breaks the Caddy gate and the cards site.
- Every POST through `jsonFetch` carries a body (`{}` at minimum).
- The recovery-code view stays locked until acknowledged; do not add a × or an Escape path to it.
- The recovery code is rendered with `textContent` only, never logged, never round-tripped after register or recover.
- Sign-out goes through `App.Auth.signOut()`; keep Cancel non-destructive and never reintroduce `confirm()`.
- `App.Auth.init()` gates `App.Sync.init()`.
- Render functions wrap their tree in `<div class="modal">`, and submit buttons keep their `form` attribute.
- Do not rely on the JSON content type as a CSRF defence. The real defence is the server's host-only `SameSite=Lax` cookie ([api/README.md](../../api/README.md), "Auth and sessions").

## 8. Verifying

Scripts run through `browse.sh` hit the gate; give them the fixture account as described in [AUTH-GATE.md](AUTH-GATE.md).
