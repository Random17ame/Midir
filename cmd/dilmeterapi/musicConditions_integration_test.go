package main

import (
	"database/sql"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

// Full replay regression using the same NDJSON path as saved-session exports.
func TestSavedMusicApplicationReplacement(t *testing.T) {
	previousDB := db
	testDB, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	db = testDB
	defer func() { testDB.Close(); db = previousDB }()
	if _, err = db.Exec(`CREATE TABLE players (id INTEGER PRIMARY KEY, name TEXT, race_id INTEGER)`); err != nil {
		t.Fatal(err)
	}
	const start int64 = 1790000000
	base := func(id eventId, entity string, offset int64) eventBase {
		return eventBase{EventId: id, Id: entity, At: start + offset}
	}
	enable := func(id uint32, offset int64, meta string) *eventCharacterConditionEnable {
		return &eventCharacterConditionEnable{eventBase: base(eventIdCharacterConditionEnable, "123456", offset), CCId: id, MetaData: meta}
	}
	hit := func(offset int64) *eventDamage {
		return &eventDamage{eventBase: base(eventIdDamage, "123456", offset), TargetId: "99999", SkillId: 100, Damage: 100, AtMs: (start + offset) * 1000}
	}
	records := []iEvent{
		&eventEntityAppear{eventBase: base(eventIdEntityAppear, "123456", 0), Name: "Fixture Player", RaceId: 8001},
		&eventEntityAppear{eventBase: base(eventIdEntityAppear, "99999", 0), Name: "Fixture Boss", RaceId: 7602, MaxHP: 1000, CurrentHP: 1000},
		hit(1), enable(680, 2, "MCMBAMAX:f:55;"), enable(193, 3, ""), enable(192, 4, "LSMA:f:35;MFCP:f:40;"), enable(680, 5, "MCMBAMAX:f:62;"),
		&eventCharacterConditionDisable{eventBase: base(eventIdCharacterConditionDisable, "123456", 8), CCId: 680}, hit(10),
	}
	file := filepath.Join(t.TempDir(), "music.ndjson")
	f, err := os.Create(file)
	if err != nil {
		t.Fatal(err)
	}
	enc := json.NewEncoder(f)
	for _, record := range records {
		if err := enc.Encode(record); err != nil {
			f.Close()
			t.Fatal(err)
		}
	}
	if err = f.Close(); err != nil {
		t.Fatal(err)
	}
	summary, err := GenerateSummaryFromFile(file)
	if err != nil {
		t.Fatal(err)
	}
	p := summary.Players["123456"]
	if p == nil {
		t.Fatal("player absent")
	}
	conditions := p.OverallStats.Conditions
	if conditions[680] == nil || conditions[192] == nil || conditions[193] == nil {
		t.Fatal("missing overlapping songs")
	}
	iv := conditions[680].Intervals
	if len(iv) != 2 || iv[0].Start != start+2 || iv[0].End != start+5 || iv[0].MetaData != "MCMBAMAX:f:55;" || iv[1].Start != start+5 || iv[1].End != start+8 || iv[1].MetaData != "MCMBAMAX:f:62;" {
		t.Fatalf("incorrect reconstructed intervals: %+v", iv)
	}
	if summary.TotalDamage != 200 || len(p.DamageEvents) != 2 {
		t.Fatal("damage evidence changed")
	}
}
