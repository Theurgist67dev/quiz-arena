-- QUIZ ARENA persistent player identity, groups, and match history.
-- Secrets are stored only as SHA-256 hashes by the Worker API.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS players (
  id TEXT PRIMARY KEY,
  player_code TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL CHECK(length(display_name) BETWEEN 1 AND 20),
  avatar_key TEXT NOT NULL DEFAULT 'avatar-01',
  recovery_hash TEXT NOT NULL,
  auth_token_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1))
);

CREATE INDEX IF NOT EXISTS idx_players_player_code ON players(player_code);

CREATE TABLE IF NOT EXISTS groups (
  id TEXT PRIMARY KEY,
  invite_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 40),
  owner_player_id TEXT NOT NULL REFERENCES players(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1))
);

CREATE TABLE IF NOT EXISTS group_members (
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  joined_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (group_id, player_id)
);

CREATE INDEX IF NOT EXISTS idx_group_members_player ON group_members(player_id);

CREATE TABLE IF NOT EXISTS games (
  id TEXT PRIMARY KEY,
  host_player_id TEXT REFERENCES players(id),
  group_id TEXT REFERENCES groups(id),
  status TEXT NOT NULL DEFAULT 'completed' CHECK(status IN ('completed','void')),
  started_at TEXT,
  completed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_games_completed ON games(status, completed_at);

CREATE TABLE IF NOT EXISTS game_results (
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  player_id TEXT NOT NULL REFERENCES players(id),
  placement INTEGER NOT NULL CHECK(placement >= 1),
  score INTEGER NOT NULL DEFAULT 0,
  is_winner INTEGER NOT NULL CHECK(is_winner IN (0,1)),
  recorded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (game_id, player_id)
);

CREATE INDEX IF NOT EXISTS idx_game_results_player ON game_results(player_id);
CREATE INDEX IF NOT EXISTS idx_game_results_wins ON game_results(player_id, is_winner);

-- Stats are derived from completed match records, not manually editable counters.
CREATE VIEW IF NOT EXISTS player_stats AS
SELECT
  p.id AS player_id,
  p.player_code,
  p.display_name,
  p.avatar_key,
  COUNT(g.id) AS games_played,
  COALESCE(SUM(CASE WHEN g.id IS NOT NULL THEN gr.is_winner ELSE 0 END), 0) AS wins,
  CASE
    WHEN COUNT(g.id) = 0 THEN 0
    ELSE ROUND(100.0 * SUM(CASE WHEN g.id IS NOT NULL THEN gr.is_winner ELSE 0 END) / COUNT(g.id), 1)
  END AS win_rate,
  COALESCE(SUM(CASE WHEN g.id IS NOT NULL THEN gr.score ELSE 0 END), 0) AS total_score
FROM players p
LEFT JOIN game_results gr ON gr.player_id = p.id
LEFT JOIN games g ON g.id = gr.game_id AND g.status = 'completed'
WHERE p.is_active = 1
GROUP BY p.id;

CREATE VIEW IF NOT EXISTS global_leaderboard AS
SELECT *
FROM player_stats
ORDER BY wins DESC, win_rate DESC, total_score DESC, games_played ASC;

CREATE VIEW IF NOT EXISTS group_leaderboard AS
SELECT
  gm.group_id,
  ps.player_id,
  ps.player_code,
  ps.display_name,
  ps.avatar_key,
  ps.games_played,
  ps.wins,
  ps.win_rate,
  ps.total_score
FROM group_members gm
JOIN player_stats ps ON ps.player_id = gm.player_id
ORDER BY gm.group_id, ps.wins DESC, ps.win_rate DESC, ps.total_score DESC, ps.games_played ASC;
