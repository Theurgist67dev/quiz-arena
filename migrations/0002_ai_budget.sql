-- One-time budget ledger for Sakelar AI calls.
-- The hard ceiling is initialized to Rp17,922 for this experiment.
CREATE TABLE IF NOT EXISTS ai_budget (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  limit_idr INTEGER NOT NULL CHECK (limit_idr > 0),
  spent_idr INTEGER NOT NULL DEFAULT 0 CHECK (spent_idr >= 0),
  reserved_idr INTEGER NOT NULL DEFAULT 0 CHECK (reserved_idr >= 0),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

INSERT OR IGNORE INTO ai_budget (id, limit_idr, spent_idr, reserved_idr)
VALUES (1, 17922, 0, 0);
