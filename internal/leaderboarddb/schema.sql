-- Dedicated derived index. Apply only to a new, verified leaderboard database.
CREATE TABLE metadata (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    scoring_version INTEGER NOT NULL CHECK (scoring_version > 0),
    revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0)
) STRICT;
INSERT INTO metadata(singleton, scoring_version) VALUES (1, 7);
CREATE TABLE recordings (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL UNIQUE,
    signature TEXT NOT NULL,
    recording_start_ms INTEGER NOT NULL CHECK (recording_start_ms >= 0),
    recording_id TEXT,
    session_name TEXT NOT NULL
) STRICT;
CREATE TABLE burst_records (
    recording_seq INTEGER NOT NULL REFERENCES recordings(seq) ON DELETE CASCADE,
    record_seq INTEGER NOT NULL CHECK (record_seq >= 0),
    player_key TEXT NOT NULL CHECK (length(player_key)>0),
    player_name TEXT NOT NULL CHECK (length(player_name)>0),
    player_id TEXT,
    arcana_name TEXT NOT NULL CHECK (length(arcana_name)>0 AND arcana_name <> 'Mixed'),
    category TEXT NOT NULL CHECK (category IN ('with-time-shift','without-time-shift')),
    duration_ms INTEGER NOT NULL CHECK (duration_ms IN (10000,30000,60000)),
    damage REAL NOT NULL CHECK (damage > 0 AND damage <= 1.7976931348623157e308),
    hits INTEGER NOT NULL CHECK (hits > 0),
    start_ms INTEGER NOT NULL CHECK (start_ms > 0),
    end_ms INTEGER NOT NULL CHECK (end_ms-start_ms=duration_ms),
    session_name TEXT NOT NULL,
    session_start_ms INTEGER CHECK (session_start_ms > 0),
    PRIMARY KEY (recording_seq, record_seq),
    UNIQUE (recording_seq, player_key, arcana_name, category, duration_ms)
) STRICT;
CREATE INDEX recording_date ON recordings(recording_start_ms, seq);
CREATE INDEX recording_identity ON recordings(recording_id) WHERE recording_id IS NOT NULL;
CREATE INDEX arcana_rank ON burst_records(category, duration_ms, arcana_name, player_key, damage DESC, start_ms, recording_seq, record_seq);
CREATE INDEX mixed_rank ON burst_records(category, duration_ms, player_key, damage DESC, start_ms, recording_seq, record_seq);
