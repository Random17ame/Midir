package main

import (
	"encoding/json"
	"net/http/httptest"
	"testing"
)

func TestNamingActivitySnapshot(t *testing.T) {
	a := NewAggregator()
	const player uint64 = 123456
	const opponent uint64 = 9007199254740993 // verify IDs remain exact strings
	a.mu.Lock()
	a.recordNamingActivity(player, opponent, 200)
	a.recordNamingActivity(player, opponent, 200)
	a.recordNamingActivity(player, 0, 100)
	a.recordNamingActivity(0, opponent, 200)
	a.recordNamingActivity(player, opponent, 0)
	a.mu.Unlock()
	if a.GetSummary().NamingActivity != nil || a.GetLiveSummary(false).NamingActivity != nil || a.GetLiveSummary(true).NamingActivity != nil {
		t.Fatal("naming evidence leaked into ordinary summaries")
	}
	snapshot := a.GetNamingSummary().NamingActivity
	points := snapshot["123456"]
	if len(snapshot) != 1 || len(points) != 2 || points[0].At != 100 || points[0].RelatedID != "" || points[1].At != 200 || points[1].RelatedID != "9007199254740993" {
		t.Fatalf("incorrect naming snapshot: %+v", snapshot)
	}
	// Snapshot must not alias capture-owned data; clear must reset evidence.
	points[0].At = 500
	if a.GetNamingSummary().NamingActivity["123456"][0].At != 100 {
		t.Fatal("snapshot aliases activity")
	}
	pub := &eventPublisher{aggregator: a}
	for _, query := range []string{"", "?naming=1"} {
		w := httptest.NewRecorder()
		handleGetLiveSummary(pub)(w, httptest.NewRequest("GET", "/summary"+query, nil))
		var summary FightSummary
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &summary) != nil || (len(summary.NamingActivity) > 0) != (query != "") {
			t.Fatalf("invalid naming route response: %s", query)
		}
	}
	a.Clear()
	if len(a.GetNamingSummary().NamingActivity) != 0 {
		t.Fatal("old activity survived Clear")
	}
}

func TestSavedNamingRecipientProjection(t *testing.T) {
	summary := FightSummary{Players: map[string]PlayerStats{"123456": {ID: "123456", Name: "Existing Player"}}}
	entities := map[string]eventEntityAppear{
		"123457": {Name: "Recipient Only", RaceId: 8001},
		"123458": {Name: "Shield Only", RaceId: 8002},
	}
	events := []eventDamage{
		{eventBase: eventBase{At: 100, Id: "987654"}, TargetId: "123456", Damage: 50},
		{eventBase: eventBase{At: 102, Id: "123456"}, TargetId: "123457", Damage: -20},
		{eventBase: eventBase{At: 102, Id: "123456"}, TargetId: "123457", Damage: -20},
		{eventBase: eventBase{At: 103, Id: "987654"}, TargetId: "123457", Damage: 0},
	}
	saved := &SessionSummaryData{NamingActivity: map[string][]namingActivityPoint{"123458": {{At: 104}}}}
	attachSavedNamingActivity(&summary, events, entities, saved)
	if len(summary.NamingActivity) != 3 || len(summary.NamingActivity["123457"]) != 1 || summary.NamingActivity["123456"][0].RelatedID != "987654" || summary.NamingActivity["123458"][0].At != 104 {
		t.Fatalf("invalid saved evidence: %+v", summary.NamingActivity)
	}
	if summary.NamingParticipantNames["123457"] != "Recipient Only" || summary.NamingParticipantNames["123458"] != "Shield Only" || len(summary.Players) != 1 {
		t.Fatalf("recipient-only identity changed ordinary report rows: %+v", summary.NamingParticipantNames)
	}
}
