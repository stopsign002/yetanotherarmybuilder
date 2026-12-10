# Admin panel and bug reports (client)

The client side of site administration: the operator panel (`js/app/admin.js`), the operator banner (`js/app/pending-approval-banner.js`), the topbar bug-report modal (`js/app/bug-report.js`), and the account-approval flow as the user sees it. The server contract is in [api/README.md](../../api/README.md) (sections "Admin", "Bugs", "Auth"); this file does not repeat routes, caps or status codes.

The site is approval-gated: anyone can register, but nobody can sign in until an admin approves the account. The operator is the account with `is_admin`; admins are made in the database, and the panel has no promote button on purpose, so a compromised admin account cannot hand out the keys.

## 1. Approval flow, as the client sees it

- Register shows the one-time recovery code and, because the response carries `pending: true`, a "waiting for approval" note instead of signing in (`Auth.register` skips the auto-sign-in). The sign-in page does the same ([AUTH-GATE.md](AUTH-GATE.md)).
- Login answers `403 { error: "pending_approval" }` or `403 { error: "revoked" }`. The modal has wording for both states ("Your account has been revoked. Contact the site admin."); the sign-in page words only `pending_approval` and shows "Sign-in failed (HTTP 403)" for `revoked`. A revoked user's live session starts answering `401` and the app runs the session-expired path ([AUTH.md](AUTH.md)).
- `GET /auth/me` and `POST /auth/login` return `is_admin`; `Auth.isAdmin()` reads it, and the **Admin…** menu entry appears only for admins. Permissions are re-checked on the server for every `/api/admin/*` call.

## 2. Panel behaviour (`js/app/admin.js`)

Tabs: Pending, Users, Images, Reports (bug reports). Admin routes return arrays with no server pagination.

- **Pending and Users:** Pending lists accounts awaiting approval (Approve); Users lists everyone with a status pill and Revoke, or Reinstate for a revoked account (it calls the approve route). Admin accounts get no Revoke button. Revoke confirms through `UI.askDialog`.
- **Images:** the response holds every user's data URLs, so it is the heaviest request the panel makes. The client paginates **client-side**, 20 per page (`IMG_PAGE`), with Previous / Next above and below the grid, so only 20 `<img>` elements exist at a time; the download is still the whole list. The page resets to 1 on every tab load and is clamped after a delete.
- **Reports:** Open / Fixed / All tabs filter in memory. Rows show a "Feature request" pill for `kind: 'feature'`, the diagnostics, and the attachment inline (image or video) from `attachment_url`, which is an admin-only route.
- **Load failures:** a failed load (network, 5xx) shows an error state with a **Retry** button; it is never rendered as "No open reports" or "No users". A `403` closes the panel ("Admin access denied"); a `401` runs the session-expired path.
- **Stale responses:** every load carries a request token, so a response that arrives after the user switched tab (or reloaded) is discarded and tab A's rows cannot paint under tab B.
- **Dialogs:** revoke, delete-image and delete-report confirm through `UI.askDialog` (styled `.modal`, a `.btn-outline` Cancel beside a `.btn-danger` primary). There is no native `prompt()` or `confirm()` in `admin.js`. **Mark fixed** asks for an optional note in the same dialog, and **Cancel aborts without sending the request**.
- **Mark fixed sends email.** The hourly fixer mails the reporter (if they left an address) when a report becomes fixed, including one an admin fixes by hand, so a mis-click is not free. `fix` and `unfix` return the updated record; the client merges what it receives and falls back to a local patch only if the response is just `{ ok: true }`.

## 3. Operator banner (`js/app/pending-approval-banner.js`)

For admins only: "N accounts are waiting" and "N bug reports are waiting", with "Review accounts" (opens the Pending tab) and "Review bugs" (opens the Reports tab) buttons. It polls `GET /admin/users/pending-count` and `GET /admin/bugs/open-count` every 60 seconds while an admin is signed in and the tab is visible (a hidden tab does not poll). If the pending-count request fails or is not OK it falls back to counting `GET /admin/users` itself. A `401` or `403` stops the poll until the next auth change.

## 4. Image moderation

Admins list and delete any user's card-back image from the Images tab. The user-facing library is in [CARDS_IMAGES_API.md](CARDS_IMAGES_API.md).

## 5. Bug reports and attachments (client)

Users submit from the topbar bug-report icon (`js/app/bug-report.js`) to `POST /api/bugs`; the server stores them in `bug_reports` and the admin panel's Reports tab reviews them. Signed-in users only; a `401` runs `App.Auth.handleSessionExpired`.

- **Fields:** `kind` (`bug` or `feature`), `title` (200), `description` (4000, the textarea carries `maxlength`), `diagnostics`, optional `email` (the reporter's address, used only for the "fixed" note; a malformed one is a `400`), and an optional attachment.
- **Two request shapes:** JSON when there is no attachment; `multipart/form-data` with the same text fields plus a file part named `attachment` when there is one. The client checks the file against `MAX_ATTACH` (50 MB) before sending and the server enforces image-or-video only (SVG refused, `415`) and 50 MB (`413`).
- **Diagnostics length:** the server truncates anything over 16,000 characters; it never rejects. The client still trims first, to `MAX_DIAG` minus its own marker length plus the marker, so the total stays within the cap on both paths.
- **Server-side limits the user can hit:** 5 reports an hour (`429`), 10 open reports, 200 MB of attachments in total (`413`), and `507` when the server's disk is low (JSON-only reports still go through). The modal shows the server's `error` text. The numbers are in [api/README.md](../../api/README.md), "Bugs".
- **Attachments are admin-only.** The row stores a server-generated filename, never a URL; the admin list derives `attachment_url` (`/api/admin/bugs/<id>/attachment`), which streams the file under a sandbox CSP. The files live under `data/bug-attachments` on the host and are kept out of the nightly backup on purpose.
- **Triage:** `~/sites/base/bug-fixer.py` runs hourly, owns `fix_mode`, `fix_report`, `escalated_at`, `attempts` and `notified_at`, and is the only sender of reporter notifications. The API sends no mail on submission.
