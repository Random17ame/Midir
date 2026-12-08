package leaderboarddb

import (
	"encoding/json"
	"math"
	"reflect"
	"strings"
	"testing"
)

func fixture(id string, day int64, scores ...Record) Recording {
	sig, _ := json.Marshal([]any{id, day, nil, 100, 200})
	if scores == nil {
		scores = []Record{}
	}
	for i := range scores {
		scores[i].SessionID = id
		scores[i].SessionName = "Synthetic session"
	}
	return Recording{SessionID: id, Signature: string(sig), RecordingStartMs: day * 1000, SessionName: "Synthetic session", Records: scores}
}
func hitRecord(player, arcana, category string, duration, start int64, damage float64) Record {
	return Record{PlayerKey: strings.ToLower(player), PlayerName: player, ArcanaName: arcana, Category: category, StartMs: start, EndMs: start + duration, Damage: damage, Hits: 1}
}
func TestValidation(t *testing.T) {
	valid := func() Recording {
		return fixture("session-a.ndjson", 1790000000, hitRecord("Player A", "Alchemic Sharpshooter", "without-time-shift", 10000, 1790000000000, 10))
	}
	if err := validateRecording(valid()); err != nil {
		t.Fatal(err)
	}
	if err := validateRecording(fixture("session-empty.ndjson", 1790000000)); err != nil {
		t.Fatal(err)
	}
	tests := map[string]func(*Recording){
		"live":         func(r *Recording) { r.SessionID = "live-session.ndjson" },
		"path":         func(r *Recording) { r.SessionID = "../session-a.ndjson" },
		"signature":    func(r *Recording) { r.Signature = "[]" },
		"date":         func(r *Recording) { r.RecordingStartMs++ },
		"null records": func(r *Recording) { r.Records = nil },
		"wrong owner":  func(r *Recording) { r.Records[0].SessionID = "session-other.ndjson" },
		"mixed winner": func(r *Recording) { r.Records[0].ArcanaName = "Mixed" },
		"bad duration": func(r *Recording) { r.Records[0].EndMs++ },
		"bad category": func(r *Recording) { r.Records[0].Category = "all" },
		"nan":          func(r *Recording) { r.Records[0].Damage = math.NaN() },
		"infinite":     func(r *Recording) { r.Records[0].Damage = math.Inf(1) },
		"zero hit":     func(r *Recording) { r.Records[0].Hits = 0 },
		"duplicate":    func(r *Recording) { r.Records = append(r.Records, r.Records[0]) },
	}
	for name, mutate := range tests {
		t.Run(name, func(t *testing.T) {
			r := valid()
			mutate(&r)
			if validateRecording(r) == nil {
				t.Fatal("accepted invalid entry")
			}
		})
	}
}
func TestQueryConstruction(t *testing.T) {
	from, to := int64(100), int64(200)
	q := Query{Arcana: "Alchemic Sharpshooter", Category: "without-time-shift", DurationMs: 10000, FromMs: &from, ThroughExclusiveMs: &to, PlayerKey: "x' OR 1=1 --"}
	sql, args, err := querySQL(q, true)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(sql, q.PlayerKey) || !strings.Contains(sql, "PARTITION BY r.seq") || !strings.Contains(sql, "b.arcana_name = ?") || !strings.Contains(sql, "r.recording_start_ms < ?") {
		t.Fatal(sql)
	}
	if !reflect.DeepEqual(args, []any{q.Category, q.DurationMs, q.Arcana, from, to, q.PlayerKey}) {
		t.Fatal(args)
	}
	q.Arcana = "Mixed"
	sql, args, err = querySQL(q, false)
	if err != nil || strings.Contains(sql, "b.arcana_name = ?") || !strings.Contains(sql, "PARTITION BY b.player_key") || len(args) != 4 {
		t.Fatal(sql, args, err)
	}
	q.DurationMs = 20000
	if _, _, err = querySQL(q, false); err == nil {
		t.Fatal("invalid duration accepted")
	}
}
