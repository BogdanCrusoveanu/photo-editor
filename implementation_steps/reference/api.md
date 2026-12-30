# API

JSON in camelCase under `/api`. Request and response types are Rust structs exported with ts-rs. Everything except
`health`, `register` and `login` needs a session. Another user's object answers 404, never 403.

## Errors

`{ "error": { "code": "EMAIL_TAKEN", "message": "Readable sentence", "fields": { "email": "..." } } }` (`fields` optional)

| Status | Codes |
|---|---|
| 400 | `BAD_REQUEST` |
| 401 | `UNAUTHENTICATED`, `INVALID_CREDENTIALS` |
| 403 | `REGISTRATION_CLOSED`, `CROSS_SITE_REQUEST` |
| 404 | `NOT_FOUND` |
| 409 | `EMAIL_TAKEN`, `REVISION_CONFLICT`, `ASSET_IN_USE` |
| 413 | `FILE_TOO_LARGE`, `IMAGE_TOO_LARGE`, `QUOTA_EXCEEDED` |
| 415 | `UNSUPPORTED_IMAGE`, `UNSUPPORTED_FONT` |
| 422 | `VALIDATION_FAILED` |
| 429 | `RATE_LIMITED`, `CUTOUT_BUSY` |
| 500 | `INTERNAL` (details go to the log only) |
| 503 | `CUTOUT_UNAVAILABLE` |

## Limits

| Thing | Limit |
|---|---|
| Upload | 25 MB; JPEG, PNG or WebP |
| Image | 12,000 px per side and 50 megapixels |
| Image for a mask | 5 MB, 2048 px per side |
| Font | 10 MB, TTF or OTF, 100 files per user |
| Design document | 2 MB, 500 items, 16 to 8000 px per side |
| Names | 1 to 120 characters after trimming |
| Email | at most 254 bytes |
| Password | 10 to 128 characters |
| Login and register | burst of 10 per address, then one every 6 s |

axum's default body limit is 2 MB, so set `DefaultBodyLimit` per route: 26 MB for photos, 11 MB for fonts, 5 MB for
masks, 2 MB plus 64 KB for designs.

## Health

`GET /api/health` → `{ status: "ok", cutoutAvailable: boolean }`

## Auth

`User = { id, email, displayName, createdAt }`, `Me = User & { storageUsed, storageQuota }` in bytes; used counts photos
and fonts

| Call | Result |
|---|---|
| `POST /api/auth/register` `{ email, password, displayName }` | 201 `User`, signed in |
| `POST /api/auth/login` `{ email, password }` | 200 `User` |
| `POST /api/auth/logout` | 204 |
| `GET /api/auth/me` | 200 `Me` |

## Account

| Call | Result |
|---|---|
| `PATCH /api/account` `{ displayName }` | 200 `User` |
| `POST /api/account/password` `{ currentPassword, newPassword }` | 204; other sessions end |
| `POST /api/account/delete` `{ password }` | 204; removes rows and files |

A wrong `currentPassword` or `password` answers 422 `VALIDATION_FAILED` with that field.

## Assets

Photos (`kind: upload`) and PNGs made in the app (`kind: cutout`, shown to users as "My PNGs").

`Asset = { id, kind, name, mime, byteSize, width, height, sourceAssetId, createdAt }`

| Call | Result |
|---|---|
| `POST /api/assets` multipart: `file`, optional `name`, `kind`, `sourceAssetId` | 201 `Asset`; 200 with the existing one if the same photo was uploaded before (only `kind: upload`) |
| `GET /api/assets?kind=&q=&cursor=&limit=50` | 200 `{ items, nextCursor }`, newest first; `q` searches names, ignoring capitals and accents |
| `GET /api/assets/{id}` | 200 `Asset` |
| `PATCH /api/assets/{id}` `{ name }` | 200 `Asset` |
| `GET /api/assets/{id}/file` and `/thumb` | image bytes, `Cache-Control: private, max-age=31536000, immutable` |
| `DELETE /api/assets/{id}` | 204, or 409 `ASSET_IN_USE` |

In the list, `nextCursor` is `null` on the last page. `q` is split into words and a name must contain each of the first
5, in any order. A `limit` outside 1 to 100 or a broken `cursor` answers 400 `BAD_REQUEST`, and so does an empty
`kind`, `limit` or `cursor`: leave out what is not set.

On upload a `name` over 120 characters is cut, not refused. Without a usable one the file name is used, then "Photo".

A `sourceAssetId` that is not one of the user's assets answers 422 `VALIDATION_FAILED` with that field.

## Cutout

`POST /api/cutout/mask` with a JPEG, PNG or WebP as body → 200 `image/png`, 8-bit grey, same width and height as the image
sent. White = keep. The image and the mask are never written to disk. Needs a session.

The body is at most 5 MB (`FILE_TOO_LARGE`) and 2048 px per side (`IMAGE_TOO_LARGE`); other types give
`UNSUPPORTED_IMAGE`. One mask is computed at a time and four requests may wait, further ones get `CUTOUT_BUSY`.
Without a model, or with a broken one, the answer is `CUTOUT_UNAVAILABLE`. `cutoutAvailable` is false then, but a broken
file is only noticed by the first request that loads it.

## Fonts

`Font = { id, family, weightMin, weightMax, italic, byteSize, createdAt }`

| Call | Result |
|---|---|
| `GET /api/fonts` | 200 `{ items: Font[] }`, by family, then weight |
| `POST /api/fonts` multipart: `file` | 201 `Font`; replaces the same family, weight and italic |
| `GET /api/fonts/{id}/file` | font bytes, cached like photos |
| `DELETE /api/fonts/{id}` | 204 |

The weights of a font are kept within 100 to 900, which is what a design can ask for. A 101st file answers 413
`QUOTA_EXCEEDED`; replacing one of the 100 still works.

## Designs

`DesignSummary = { id, name, width, height, shape, revision, hasThumbnail, createdAt, updatedAt }`, `Design = DesignSummary & { doc }`;
`shape` is the one of the document

| Call | Result |
|---|---|
| `GET /api/designs?cursor=&limit=50` | 200 `{ items: DesignSummary[], nextCursor }`, last changed first |
| `POST /api/designs` `{ name, doc }` | 201 `Design` |
| `GET /api/designs/{id}` | 200 `Design` |
| `PUT /api/designs/{id}` `{ revision, doc }` | 200 `DesignSummary`, revision + 1; 409 if `revision` is not current |
| `PATCH /api/designs/{id}` `{ name }` | 200 `DesignSummary`; revision unchanged |
| `POST /api/designs/{id}/duplicate` | 201 `Design`, named "… copy" |
| `DELETE /api/designs/{id}` | 204 |
| `PUT /api/designs/{id}/thumbnail` PNG body, up to 1 MB | 204 |
| `GET /api/designs/{id}/thumbnail?v={revision}` | `image/png`; 404 until one is uploaded |

A design name is checked like any name: empty or over 120 characters is 422. A duplicate's name is shortened to fit.
`width` and `height` are whole numbers. A `doc` that fails a check answers 422 with the field `doc`, and one over 2 MB
413 `FILE_TOO_LARGE`. A thumbnail over 4096 px per side answers 413 `IMAGE_TOO_LARGE`. The list takes `cursor` and `limit` like the list of assets. `v` only makes the address new: the
thumbnail is sent with an `ETag` and `Cache-Control: private, no-cache`, as it is replaced after its revision is saved.
