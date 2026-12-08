"""Independent SQLite SQL contract test. Not a Go driver integration test."""
import json
import re
import sqlite3
import tempfile
from pathlib import Path

root = Path(__file__).parent
schema = (root / "schema.sql").read_text()
source = (root / "store.go").read_text()
upsert = re.search(r'const upsertEntry = `([^`]+)`', source).group(1)
select = re.search(r'const selectCatalog = "([^"]+)"', source).group(1)
with tempfile.TemporaryDirectory() as tmp:
    path = Path(tmp) / "sessions.db"
    conn = sqlite3.connect(path)
    conn.executescript(schema)
    conn.execute("PRAGMA application_id=0x4d534442")
    conn.execute("PRAGMA user_version=1")
    assert conn.execute("PRAGMA journal_mode=WAL").fetchone()[0] == "wal"
    conn.execute("INSERT INTO catalog_metadata VALUES(1,?)", ("logs",))
    for i in range(1200):
        metadata = json.dumps({"name": f"Fixture {i}", "startTime": 1790000000 + i})
        conn.execute(upsert, (f"session-{i:04}.ndjson", 1000, 1790000000000000000+i, 1790000000+i, "", metadata))
    conn.commit()
    assert len(conn.execute(select).fetchall()) == 1200
    assert conn.execute(select).fetchone()[0] == "session-1199.ndjson"
    plan = conn.execute("EXPLAIN QUERY PLAN SELECT filename FROM sessions WHERE start_time>=? ORDER BY start_time DESC,filename", (1790000010,)).fetchall()
    assert any("sessions_date" in row[-1] for row in plan), plan
    before = conn.execute(select).fetchall()
    try:
        with conn:
            conn.execute("DELETE FROM sessions WHERE filename=?", ("session-0000.ndjson",))
            conn.execute(upsert, ("session-0001.ndjson", -1, 0, 0, "", "{}"))
    except sqlite3.IntegrityError:
        pass
    else:
        raise AssertionError("invalid transaction succeeded")
    assert conn.execute(select).fetchall() == before
    with conn:
        conn.execute("DELETE FROM sessions WHERE filename=?", ("session-0000.ndjson",))
        conn.execute(upsert, ("session-0001.ndjson", 1200, 42, 1790000001, "recording-fixture", '{"name":"Renamed","startTime":1790000001}'))
    assert conn.execute("PRAGMA quick_check").fetchall() == [("ok",)]
    conn.close()
    with sqlite3.connect(path) as reopened:
        assert reopened.execute("SELECT count(*) FROM sessions").fetchone()[0] == 1199
        assert reopened.execute("SELECT size FROM sessions WHERE filename='session-0001.ndjson'").fetchone()[0] == 1200
        assert reopened.execute("PRAGMA application_id").fetchone()[0] == 0x4d534442
        assert reopened.execute("PRAGMA user_version").fetchone()[0] == 1
print("SQLite catalog schema/upsert, date index, rollback, durable reopen and ownership markers passed (1,200 synthetic rows)")
