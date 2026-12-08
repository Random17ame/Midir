"""SQL-only checkpoint verification against the authoritative v7 TS ranking.
Requires Python SQLite >=3.37 and Node + TypeScript (e.g. NODE_PATH=front/node_modules).
Does not claim to exercise database/sql or modernc's driver.
"""
import json
import os
from pathlib import Path
import random
import sqlite3
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
CATEGORIES = ['without-time-shift', 'with-time-shift']
DURATIONS = [10000, 30000, 60000]
ARCANAS = ['Alchemic Sharpshooter', 'Dark Diviner', 'Sacred Guardian']
BASE = 1790000000000
rng = random.Random(57)


def make_fixture():
    sessions = {}
    for i in range(80):
        name = f'session-{i:03d}.ndjson'
        start = BASE + i*86400000
        records = []
        for player in range(7):
            for arcana in ARCANAS:
                for cat in CATEGORIES:
                    for dur in DURATIONS:
                        if rng.random() > .16:
                            continue
                        # Discrete damage intentionally permits ties. Two casing
                        # variants retain the scorer's normalized character key.
                        display = f'Player {player}' if i % 2 else f'PLAYER {player}'
                        timestamp = start + rng.randrange(3)*1000
                        records.append(dict(playerName=display, playerId=str(player+1),
                            playerKey=display.lower(), arcanaName=arcana, timeShiftCategory=cat,
                            damage=rng.randrange(1,11)*100000+0.125, hits=rng.randrange(1,30),
                            startMs=timestamp, endMs=timestamp+dur, sessionId=name,
                            sessionName=f'Synthetic {i}', sessionStartMs=start))
        # Keep an indexed empty recording and an exact tie across recordings.
        if i == 0:
            records = []
        if i in (1,2):
            records.append(dict(playerName='Tie Player',playerKey='tie player',arcanaName=ARCANAS[0],
                timeShiftCategory=CATEGORIES[0],damage=1234.5,hits=2,startMs=BASE+123,endMs=BASE+10123,
                sessionId=name,sessionName=f'Synthetic {i}',sessionStartMs=start))
        sessions[name] = dict(signature=json.dumps([name,start//1000,None,100,200],separators=(',',':')),records=records)
    return dict(version=7,sessions=sessions)


def query_sql(arcana,category,duration,lower,upper,player=None):
    args = [category,duration]
    filters = []
    if arcana != 'Mixed':
        filters.append('b.arcana_name = ?'); args.append(arcana)
    if lower is not None or upper is not None:
        filters.append('r.recording_start_ms > 0')
    if lower is not None:
        filters.append('r.recording_start_ms >= ?'); args.append(lower)
    if upper is not None:
        filters.append('r.recording_start_ms < ?'); args.append(upper)
    if player is not None:
        filters.append('b.player_key = ?'); args.append(player)
    sql=(HERE/'query.sql').read_text().replace('/*PARTITION*/','r.seq' if player is not None else 'b.player_key',1)
    sql=sql.replace('/*FILTER*/',' AND '+' AND '.join(filters) if filters else '',1)
    return sql,args


ORACLE = r'''
const fs=require('node:fs'), vm=require('node:vm'), ts=require('typescript');
const input=JSON.parse(fs.readFileSync(0,'utf8'));
const source=fs.readFileSync(input.source,'utf8');
const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const mod={exports:{}};
vm.runInNewContext(js,{module:mod,exports:mod.exports,require:()=>({})});
const {rankBurstRecords}=mod.exports;
const out=input.queries.map(([arc,cat,duration,lower,upper,player])=>{
 const sessions=Object.fromEntries(Object.entries(input.index.sessions).filter(([id,s])=>{
   const ms=JSON.parse(s.signature)[1]*1000;
   return (lower===null||ms>=lower)&&(upper===null||ms<upper);
 }));
 if(player===null)return rankBurstRecords({version:7,sessions},arc,cat,duration);
 return Object.values(sessions).flatMap(s=>rankBurstRecords({version:7,sessions:{x:s}},arc,cat,duration).filter(r=>r.playerKey===player)).sort((a,b)=>b.damage-a.damage||a.startMs-b.startMs);
});
process.stdout.write(JSON.stringify(out));
'''


def insert_recording(conn, session_id, entry):
    start = json.loads(entry['signature'])[1]*1000
    cur=conn.execute('INSERT INTO recordings(session_id,signature,recording_start_ms,session_name) VALUES (?,?,?,?)', (session_id,entry['signature'],start,'Synthetic session'))
    seq=cur.lastrowid
    for i,r in enumerate(entry['records']):
        conn.execute('INSERT INTO burst_records VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)', (seq,i,r['playerKey'],r['playerName'],r.get('playerId'),r['arcanaName'],r['timeShiftCategory'],r['endMs']-r['startMs'],r['damage'],r['hits'],r['startMs'],r['endMs'],r['sessionName'],r.get('sessionStartMs')))


def identity(row):
    return (row['session_id'],row['player_key'],row['arcana_name'],row['category'],row['duration_ms'],row['damage'],row['hits'],row['start_ms'],row['end_ms'],row['player_name'],row['player_id'],row['session_name'],row['session_start_ms'])


def expected_identity(r):
    return (r['sessionId'],r['playerKey'],r['arcanaName'],r['timeShiftCategory'],r['endMs']-r['startMs'],r['damage'],r['hits'],r['startMs'],r['endMs'],r['playerName'],r.get('playerId'),r['sessionName'],r.get('sessionStartMs'))


def main():
    index=make_fixture()
    queries=[]
    for arc in ARCANAS+['Mixed']:
        for cat in CATEGORIES:
            for dur in DURATIONS:
                for lower,upper in [(None,None),(BASE+20*86400000,None),(None,BASE+21*86400000),(BASE+20*86400000,BASE+21*86400000)]:
                    for player in (None,'player 0'):
                        queries.append([arc,cat,dur,lower,upper,player])
    oracle=json.loads(subprocess.check_output(['node','-e',ORACLE],input=json.dumps(dict(source=str(ROOT/'front/src/utils/burstLeaderboard.ts'),index=index,queries=queries)).encode()))
    with tempfile.TemporaryDirectory() as d:
        path=Path(d)/'leaderboards.db'
        conn=sqlite3.connect(path);conn.row_factory=sqlite3.Row
        conn.execute('PRAGMA foreign_keys=ON');conn.execute('PRAGMA journal_mode=WAL')
        conn.executescript((HERE/'schema.sql').read_text())
        with conn:
            for id,entry in index['sessions'].items():insert_recording(conn,id,entry)
        count=conn.execute('SELECT COUNT(*) FROM burst_records').fetchone()[0]
        for q,want in zip(queries,oracle):
            sql,args=query_sql(*q)
            rows=conn.execute(sql,args).fetchall()
            got=[identity(row) for row in rows]
            expected=[expected_identity(r) for r in want]
            assert set(got)==set(expected), (q,got,expected)
            assert len(got)==len(expected)
            assert [(r['damage'],r['start_ms']) for r in rows]==[(r['damage'],r['startMs']) for r in want],q
        for arc,idx in [(ARCANAS[0],'arcana_rank'),('Mixed','mixed_rank')]:
            sql,args=query_sql(arc,CATEGORIES[0],10000,None,None)
            plan=' '.join(str(tuple(row)) for row in conn.execute('EXPLAIN QUERY PLAN '+sql,args))
            assert idx in plan,plan
        # Explicit empty recordings survive. Foreign-key deletion removes only
        # derived rows. A failed replacement rolls back prior deletion/revision.
        assert conn.execute('SELECT COUNT(*) FROM recordings').fetchone()[0]==80
        id='session-001.ndjson'
        seq=conn.execute('SELECT seq FROM recordings WHERE session_id=?',(id,)).fetchone()[0]
        old=conn.execute('SELECT COUNT(*) FROM burst_records WHERE recording_seq=?',(seq,)).fetchone()[0]
        try:
            with conn:
                conn.execute('UPDATE metadata SET revision=revision+1')
                conn.execute('DELETE FROM burst_records WHERE recording_seq=?',(seq,))
                conn.execute('INSERT INTO burst_records VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',(seq,0,'a','A',None,ARCANAS[0],CATEGORIES[0],20000,100,1,BASE,BASE+20000,'x',BASE))
        except sqlite3.IntegrityError: pass
        else: raise AssertionError('Invalid duration accepted')
        assert conn.execute('SELECT revision FROM metadata').fetchone()[0]==0
        assert conn.execute('SELECT COUNT(*) FROM burst_records WHERE recording_seq=?',(seq,)).fetchone()[0]==old
        with conn:conn.execute('DELETE FROM recordings WHERE seq=?',(seq,))
        assert conn.execute('SELECT COUNT(*) FROM burst_records WHERE recording_seq=?',(seq,)).fetchone()[0]==0
        assert conn.execute('PRAGMA integrity_check').fetchone()[0]=='ok'
        # Independent SQLite check of staged generation publication semantics.
        # Use a separate database, then replace the primary in a single tx.
        stage=sqlite3.connect(Path(d)/'stage.db');stage.row_factory=sqlite3.Row
        stage.execute('PRAGMA foreign_keys=ON');stage.executescript((HERE/'schema.sql').read_text())
        entries=list(index['sessions'].items())[::-1]
        with stage:
            for sid,entry in entries:insert_recording(stage,sid,entry)
        old_catalog=[tuple(r) for r in conn.execute('SELECT session_id,signature FROM recordings ORDER BY seq')]
        def publish(fail=False):
            with conn:
                assert conn.execute('UPDATE metadata SET revision=revision+1 WHERE singleton=1 AND revision=0').rowcount==1
                conn.execute('DELETE FROM recordings')
                for i,row in enumerate(stage.execute('SELECT * FROM recordings ORDER BY seq')):
                    seq=conn.execute('INSERT INTO recordings(session_id,signature,recording_start_ms,recording_id,session_name) VALUES(?,?,?,?,?)',tuple(row)[1:]).lastrowid
                    for b in stage.execute('SELECT * FROM burst_records WHERE recording_seq=? ORDER BY record_seq',(row['seq'],)):
                        conn.execute('INSERT INTO burst_records VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',(seq,*tuple(b)[1:]))
                    if fail and i==3:raise RuntimeError('synthetic interruption')
        try:publish(True)
        except RuntimeError:pass
        else:raise AssertionError('expected publication rollback')
        assert [tuple(r) for r in conn.execute('SELECT session_id,signature FROM recordings ORDER BY seq')]==old_catalog
        assert conn.execute('SELECT revision FROM metadata').fetchone()[0]==0
        publish()
        assert [r[0] for r in conn.execute('SELECT session_id FROM recordings ORDER BY seq')]==[sid for sid,_ in entries]
        assert conn.execute('SELECT revision FROM metadata').fetchone()[0]==1
        assert conn.execute('SELECT count(*) FROM burst_records').fetchone()[0]==count
        assert conn.execute('PRAGMA integrity_check').fetchone()[0]=='ok'
        assert not conn.execute('PRAGMA foreign_key_check').fetchall()
        stage.close();conn.close()
        print('Separate SQLite workspace: publication rollback, ordered replacement, revision and integrity passed.')
        print(f'{len(queries)} SQL/TypeScript query parity cases passed ({count} synthetic records, 80 sessions); indexed plans, rollback, empty recordings, cascade and integrity passed.')


if __name__=='__main__': main()
