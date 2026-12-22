# Database and files

SQLite at `{APP_DATA_DIR}/app.db`. Connection settings: `foreign_keys` on, WAL journal, `synchronous = NORMAL`,
busy timeout 5 s, 8 connections. Ids are UUID v7 text. Times are Unix milliseconds (UTC) as INTEGER.

## Schema

```sql
CREATE TABLE users (
  id            TEXT PRIMARY KEY NOT NULL,
  email         TEXT NOT NULL UNIQUE,          -- trimmed and lower-cased by the server
  display_name  TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  session_epoch INTEGER NOT NULL DEFAULT 0,    -- raise by 1 to sign out every session
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
) STRICT;

CREATE TABLE assets (
  id              TEXT PRIMARY KEY NOT NULL,
  user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source_asset_id TEXT REFERENCES assets(id) ON DELETE SET NULL,  -- the original of a cutout
  kind            TEXT NOT NULL CHECK (kind IN ('upload', 'cutout')),
  name            TEXT NOT NULL,               -- shown to the user, can be changed
  name_key        TEXT NOT NULL,               -- name in lower case without accents, for search
  mime            TEXT NOT NULL CHECK (mime IN ('image/png', 'image/jpeg', 'image/webp')),
  byte_size       INTEGER NOT NULL,
  width           INTEGER NOT NULL,            -- after applying EXIF orientation
  height          INTEGER NOT NULL,
  sha256          TEXT NOT NULL,
  created_at      INTEGER NOT NULL
) STRICT;
-- The same upload is stored once. Saved PNGs may repeat, because each has its own name.
CREATE UNIQUE INDEX assets_same_upload ON assets (user_id, sha256) WHERE kind = 'upload';
CREATE INDEX assets_by_user ON assets (user_id, created_at DESC, id DESC);

CREATE TABLE designs (
  id             TEXT PRIMARY KEY NOT NULL,
  user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name           TEXT NOT NULL,
  width          INTEGER NOT NULL,             -- copied from doc, for listing
  height         INTEGER NOT NULL,
  doc            TEXT NOT NULL CHECK (json_valid(doc)),
  schema_version INTEGER NOT NULL,
  revision       INTEGER NOT NULL DEFAULT 1,
  has_thumbnail  INTEGER NOT NULL DEFAULT 0,
  created_at     INTEGER NOT NULL,
  updated_at     INTEGER NOT NULL
) STRICT;
CREATE INDEX designs_by_user ON designs (user_id, updated_at DESC, id DESC);

CREATE TABLE design_assets (                   -- which photos a design uses
  design_id TEXT NOT NULL REFERENCES designs(id) ON DELETE CASCADE,
  asset_id  TEXT NOT NULL REFERENCES assets(id),
  PRIMARY KEY (design_id, asset_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX design_assets_by_asset ON design_assets (asset_id);

CREATE TABLE fonts (                           -- fonts added by users (story 063)
  id         TEXT PRIMARY KEY NOT NULL,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  family     TEXT NOT NULL,
  weight_min INTEGER NOT NULL,                 -- equal to weight_max for a fixed font
  weight_max INTEGER NOT NULL,
  italic     INTEGER NOT NULL CHECK (italic IN (0, 1)),
  mime       TEXT NOT NULL CHECK (mime IN ('font/ttf', 'font/otf')),
  byte_size  INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (user_id, family, weight_min, weight_max, italic)
) STRICT;
```

`design_assets.asset_id` deliberately has no `ON DELETE RESTRICT`. The default is checked at the end of the statement,
so deleting a user can cascade through designs and assets. `RESTRICT` would fail at once.

The `tower_sessions` table is created by `SqliteStore::migrate()`.

## Files

| What | Path under `APP_DATA_DIR` |
|---|---|
| Photo, original bytes | `assets/{user_id}/{asset_id}` |
| Photo thumbnail, 400 px WebP | `assets/{user_id}/{asset_id}.thumb` |
| Design thumbnail, 512 px PNG | `thumbs/{user_id}/{design_id}` |
| Font added by a user | `fonts/{user_id}/{font_id}` |
| AI model | `models/isnet-general-use.onnx` |

Paths are built from ids only, never from a name the user typed or a file name. Write to a `.tmp` file, then rename.
Create: file first, then the row; if the insert fails, delete the file. Delete: row first, then the file.
