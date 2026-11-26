# Cards mode: image library (client)

The client side of the card-back image library behind Cards mode ([js/ui/cards-mode.js](../js/ui/cards-mode.js)). The server contract (`/images*` routes, status codes, the 30-image and size caps, MIME allowlist, schema, rate limit) is in [api/README.md](../../api/README.md) under "Images"; this file covers how the client uses it.

**Anonymous users** keep their library in browser-local IndexedDB (`YaabDB.images`, owner `'anon'`). **Signed-in users** use the server, so the library follows them across devices ("prep cards on one computer, print from another"). The wrapper is `ImageStore` in `cards-mode.js`; it returns the same `{ id, name, dataUrl, addedAt }` shape either way. `id` is a number from the server and is compared through `String(id)`; `addedAt` is a millisecond epoch.

A second client uses the same routes: the standalone cards site (`cards.thewheeliebois.com`) proxies `GET`, `POST` and `DELETE /images*` to yaab-api, so those shapes are shared contract ([api/README.md](../../api/README.md), "Consumers").

## 1. How the client reads each answer

`GET /api/images` returns every row with its full data URL in one response (no pagination, no thumbnail endpoint). The client calls it once at Cards-mode mount and again on sign-in or sign-out. Unauthenticated callers get `401` and the client runs `App.Auth.handleSessionExpired()`.

`POST /api/images` (body `{ name, dataUrl }`):

| Status | Client reading |
|---|---|
| `200` | The created record is added to the library. |
| `400` `unsupported image type` | "Unsupported image type. Use PNG, JPEG, WebP or GIF." |
| other `400` (`name required`, `name too long`, `dataUrl required`) | "The server rejected that image (<error>)" |
| `401` | Sign-in expired toast. |
| `409 { error: 'limit', limit, count }` | "Library is full (30 images)". **Only a `409` means the library cap.** |
| `413` | "Image too large (max 5 MB)". A per-image cap, **not** the library cap. |
| other or 5xx, including `429` (the upload rate limit) | "The server couldn't save that image (error N)" |
| network failure | "check your connection" |

In every failure case the image is still applied to the current print job locally; it just is not saved to the library.

`DELETE /api/images/:id` returns `204`. A `404` means the id does not exist or belongs to another user.

The server accepts SVG; **the client does not offer it**: the file input is `accept="image/png,image/jpeg,image/webp,image/gif"` and the change handler re-checks `file.type` against that list (the `accept` attribute is only a hint; drag and drop and "All files" bypass it). The client slices the file name to 200 characters before sending. Every read and write is scoped to the signed-in user on the server; an `owner` or `username` sent by the client is ignored.

## 2. Client behaviour worth knowing

- **A failed library fetch is not an empty library.** `ImageStore.list()` resolves `null` on a network error, a 5xx or a 401 (an array only on success). `reloadSavedImages()` then marks the library *unavailable*, keeps the thumbnails it already had for that owner, and shows "Image library unavailable right now" with a Retry button. `rehydrateCardBack()` and preset loading leave `cardBack.activeId` and `enabled` alone in that state: clearing them would be persisted by `savePrefs()` and synced (the prefs live in `yaab_cards_prefs`, a synced bag key), wiping the user's choice on one transient failure. Only a *successful* list that lacks the id means "that image was deleted".
- **Preferences store only the image id** (`cardBack.activeId`); the bytes stay in the library and are resolved by `rehydrateCardBack()` after the list loads.
- **The fetch downloads every data URL** at mount for signed-in users; the table and every `GET` are as large as the library.

## 3. Not in scope

- **Migrating an anonymous library to a signed-in account.** The client does not auto-import IndexedDB images on sign-in.
- **Cross-user sharing.** Images are private to their owner (admins can list and delete any image, see [ADMIN_API.md](ADMIN_API.md)).
- **Image editing on the server.** The server stores and returns the bytes the client uploaded.
- **Sync-bag inclusion.** Images are not in the small KV bag (`/api/state`); they are too large.
