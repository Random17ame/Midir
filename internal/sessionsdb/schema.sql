-- Derived catalog only. Never apply to dilmeter.db or leaderboards.db.
CREATE TABLE catalog_metadata (
    singleton INTEGER PRIMARY KEY CHECK(singleton = 1),
    logs_directory TEXT NOT NULL
) STRICT;
CREATE TABLE sessions (
    filename TEXT PRIMARY KEY,
    size INTEGER NOT NULL CHECK(size >= 0),
    modified_ns INTEGER NOT NULL,
    start_time INTEGER NOT NULL CHECK(start_time >= 0),
    recording_id TEXT NOT NULL,
    metadata TEXT NOT NULL
) STRICT;
CREATE INDEX sessions_date ON sessions(start_time DESC, filename);
CREATE INDEX sessions_identity ON sessions(recording_id) WHERE recording_id <> '';
