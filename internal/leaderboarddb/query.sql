-- FILTER and PARTITION are replaced only by fixed fragments in store.go.
WITH candidates AS (
    SELECT r.session_id, r.signature, r.recording_id, r.recording_start_ms,
           b.player_key, b.player_name, b.player_id, b.arcana_name,
           b.category, b.duration_ms, b.damage, b.hits, b.start_ms, b.end_ms,
           b.session_name, b.session_start_ms, r.seq AS recording_seq, b.record_seq,
           ROW_NUMBER() OVER (PARTITION BY /*PARTITION*/
              ORDER BY b.damage DESC, b.start_ms, r.seq, b.record_seq) AS winner
    FROM burst_records b JOIN recordings r ON r.seq = b.recording_seq
    WHERE b.category = ? AND b.duration_ms = ? /*FILTER*/
)
SELECT session_id, signature, recording_id, recording_start_ms,
       player_key, player_name, player_id, arcana_name, category,
       duration_ms, damage, hits, start_ms, end_ms, session_name, session_start_ms
FROM candidates WHERE winner = 1
ORDER BY damage DESC, start_ms, player_key, recording_seq, record_seq
