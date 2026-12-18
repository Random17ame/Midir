package main

import (
	"bytes"
	"database/sql"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"strconv"
	"testing"
	"time"

	"github.com/Marcentus/Midir/packet"
)

func compatibilityPack(t *testing.T, op uint32, actor, victim uint64, skill uint16, at time.Time, encrypted, supportOnly bool) *packet.GamePacket {
	t.Helper()
	b, s, i, l, f := packet.NewMessageElemByte, packet.NewMessageElemShort, packet.NewMessageElemInt, packet.NewMessageElemLong, packet.NewMessageElemFloat
	nested := uint32(0x7925)
	if op == packet.CombatActionPackV2 {
		nested = 0x7924
	}
	head := func(entity uint64, kind uint8) packet.Message {
		return packet.Message{i(17), l(entity), b(kind), s(0), s(skill), s(0), s(0)}
	}
	a := append(head(actor, packet.CombatActionTypeAttacker), l(victim), i(0), b(0), b(0), i(0), i(0), i(0))
	actions := []packet.Message{a}
	if !supportOnly {
		h := append(head(victim, packet.CombatActionTypeTakeHit), i(packet.CombatActionHitOptionsCritical))
		if op == packet.CombatActionPackV2 {
			if encrypted {
				// Independently encrypted synthetic 321.5 HP / 11.25 wound / 7 mana.
				raw, e := hex.DecodeString("c90f5c2004d0b1fc15e46cb585179a1dbd92a554f29ff1bfa1914b38348157fc")
				if e != nil {
					t.Fatal(e)
				}
				h = append(h, b(1), i(32), packet.NewMessageElemBin(raw))
			} else {
				h = append(h, b(0), f(321.5), f(11.25), i(7))
			}
			h = append(h, i(0), f(0), f(0))
		} else {
			h = append(h, f(321.5), f(11.25), i(7), i(0), i(0), f(0), f(0))
		}
		h = append(h, b(0), i(0), l(actor), i(0), l(0), b(0))
		actions = append(actions, h)
	}
	msg := packet.Message{i(17), i(16), b(1), b(0), b(0), b(0), i(uint32(len(actions)))}
	for _, action := range actions {
		var buf bytes.Buffer
		if err := binary.Write(&buf, binary.BigEndian, nested); err != nil {
			t.Fatal(err)
		}
		if err := binary.Write(&buf, binary.BigEndian, actor); err != nil {
			t.Fatal(err)
		}
		buf.WriteByte(0)
		buf.Write(action.Bytes())
		msg = append(msg, i(uint32(buf.Len())), packet.NewMessageElemBin(buf.Bytes()))
	}
	return &packet.GamePacket{Op: op, At: at, Id: actor, Msg: msg}
}

func TestCombatCompatibilityLiveAndSaved(t *testing.T) {
	previousDB := db
	testDB, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	db = testDB
	defer func() { testDB.Close(); db = previousDB }()
	if _, err = db.Exec("CREATE TABLE players(id INTEGER PRIMARY KEY,name TEXT,race_id INTEGER); INSERT INTO players VALUES(101,'Fixture One',8001),(102,'Fixture Two',8001)"); err != nil {
		t.Fatal(err)
	}
	a := NewAggregator()
	p := &eventPublisher{aggregator: a, lastCombatAt: map[uint64]time.Time{}, logCh: make(chan iEvent, 32)}
	at := time.UnixMilli(1790000000123)
	a.entityCache[202] = &packet.EntityInfo{Id: 202, Name: "202", RaceId: 7602, MaxHP: 10000, CurrentHP: 10000}
	for n, op := range []uint32{packet.CombatActionPackV2, packet.CombatActionPackV2, packet.CombatActionPackV2} {
		actor := uint64(101 + n%2)
		p.processAndLogPacket(compatibilityPack(t, op, actor, 202, uint16(20001+n), at.Add(time.Duration(n)*time.Second), n == 2, false))
	}
	// Feed a legacy pack during active combat so the recording gate is open.
	p.processAndLogPacket(compatibilityPack(t, packet.CombatActionPackLegacy, 101, 202, 59001, at.Add(2500*time.Millisecond), false, false))
	if len(p.logCh) != 6 || a.recentShieldCasts[101].CasterID != 0 {
		t.Fatal("legacy packet affected the recording or shield attribution")
	}
	// An attacker-only qualifying support action must still reach both the
	// skill-evidence stream and the overshield hint path.
	p.processAndLogPacket(compatibilityPack(t, packet.CombatActionPackV2, 102, 101, 59001, at.Add(3*time.Second), false, true))
	if h := a.recentShieldCasts[102]; h.CasterID != 102 || h.SkillID != 59001 {
		t.Fatalf("modern shield hint missing: %+v", h)
	}
	// A malformed V2 pack must not create partial damage OR observations.
	bad := compatibilityPack(t, packet.CombatActionPackV2, 101, 202, 58100, at.Add(4*time.Second), false, false)
	bad.Msg[9] = packet.NewMessageElemInt(0)
	p.processAndLogPacket(bad)
	if len(p.logCh) != 7 {
		t.Fatalf("expected three hit events and four observations, got %d", len(p.logCh))
	}
	// Exercise every reported passive on both supported effect layouts.
	skills := []uint16{58100, 58104, 58102, 58101, 58009} // Blast, Veil, Blow, Flare, Redoubled Offensive
	b, i, l, short := packet.NewMessageElemByte, packet.NewMessageElemInt, packet.NewMessageElemLong, packet.NewMessageElemShort
	var passiveTotal float32
	for n, skill := range skills {
		for k, op := range []uint32{opcodeEffect, opcodeEffectDelayed} {
			index := 2*n + k
			amount := uint32(50 + index)
			msg := packet.Message{i(352), b(0), i(amount), i(0), l(101), short(skill), b(0)}
			if op == opcodeEffectDelayed {
				msg = packet.Message{b(0), i(319), i(amount), i(0), b(0), l(101), short(skill)}
			}
			p.processAndLogPacket(&packet.GamePacket{Op: op, Id: 202, At: at.Add(time.Duration(5+index) * time.Second), Msg: msg})
			passiveTotal += float32(amount)
		}
		if got := a.playerStats[101].OverallStats.Skills[skill].TotalDamage; got != float32(101+4*n) {
			t.Fatalf("live passive skill %d damage=%v", skill, got)
		}
	}
	if len(p.logCh) != 7+2*len(skills) {
		t.Fatalf("incorrect event count: %d", len(p.logCh))
	}
	for id, count := range map[string]int{"101": 2, "102": 1} {
		stats := a.playerStats[parseUint64(id)]
		expected := float32(count) * 321.5
		if id == "101" {
			expected += passiveTotal
		}
		if stats == nil || len(stats.DamageEvents) != count || stats.OverallStats.TotalDamage != expected {
			t.Fatalf("live duplicate, missing or misattributed hit for %s: %+v", id, stats)
		}
	}
	path := filepath.Join(t.TempDir(), "fixture.ndjson")
	out, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	enc := json.NewEncoder(out)
	for _, e := range []iEvent{
		&eventEntityAppear{eventBase: eventBase{EventId: eventIdEntityAppear, At: at.Unix() - 1, Id: "101"}, Name: "Fixture One", RaceId: 8001},
		&eventEntityAppear{eventBase: eventBase{EventId: eventIdEntityAppear, At: at.Unix() - 1, Id: "102"}, Name: "Fixture Two", RaceId: 8001},
		&eventEntityAppear{eventBase: eventBase{EventId: eventIdEntityAppear, At: at.Unix() - 1, Id: "202"}, Name: "Fixture Boss", RaceId: 7602, CurrentHP: 10000, MaxHP: 10000},
	} {
		if err := enc.Encode(e); err != nil {
			t.Fatal(err)
		}
	}
	damage, observed, passive := 0, 0, 0
	for len(p.logCh) > 0 {
		e := <-p.logCh
		switch v := e.(type) {
		case *eventDamage:
			if v.IsDelayed {
				if v.Id != "101" || v.TargetId != "202" || passive >= 2*len(skills) || v.SkillId != skills[passive/2] || v.AtMs != at.UnixMilli()+int64(5+passive)*1000 || v.Damage != float32(50+passive) || v.IsCritical {
					t.Fatalf("passive effect changed: %+v", v)
				}
				passive++
				break
			}
			expectedActor := strconv.Itoa(101 + damage%2)
			if v.Id != expectedActor || v.TargetId != "202" || v.SkillId != uint16(20001+damage) || v.AtMs != at.UnixMilli()+1000*int64(damage) || v.Damage != 321.5 || v.ManaDamage != 7 || !v.IsCritical || v.IsDelayed {
				t.Fatalf("incorrect event %+v", v)
			}
			damage++
		case *eventSkillObservation:
			if v.Opcode != packet.CombatActionPackV2 || !v.ActorVerified || v.ActionType&packet.CombatActionTypeAttacker == 0 {
				t.Fatalf("incorrect observation %+v", v)
			}
			observed++
		default:
			t.Fatalf("unexpected event %T", e)
		}
		if err := enc.Encode(e); err != nil {
			t.Fatal(err)
		}
	}
	if err := out.Close(); err != nil {
		t.Fatal(err)
	}
	if damage != 3 || observed != 4 || passive != 2*len(skills) {
		t.Fatalf("events damage=%d observations=%d", damage, observed)
	}
	saved, err := GenerateSummaryFromFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if saved.TotalDamage != 964.5+passiveTotal {
		t.Fatalf("saved damage=%v", saved.TotalDamage)
	}
	for id, count := range map[string]int{"101": 2 + 2*len(skills), "102": 1} {
		stats := saved.Players[id]
		if len(stats.DamageEvents) != count || len(stats.SkillObservations) != 2 || len(stats.SkillActivations) != 0 {
			t.Fatalf("saved evidence mismatch %s: %+v", id, stats)
		}
	}
	for index, skill := range skills {
		if got := saved.Players["101"].OverallStats.Skills[skill].TotalDamage; got != float32(101+4*index) {
			t.Fatalf("reopened passive skill %d damage=%v", skill, got)
		}
	}
	// Optional input for the portable report/ZIP regression. Only synthetic events are present.
	if dir := os.Getenv("MIDIR_BUNDLE_FIXTURES"); dir != "" {
		if err := os.MkdirAll(dir, 0700); err != nil {
			t.Fatal(err)
		}
		data, err := json.Marshal(saved)
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, "passive-summary.json"), data, 0600); err != nil {
			t.Fatal(err)
		}
	}
	// Reopen a recording with the fields written by the pre-patch recorder.
	legacyPath := filepath.Join(t.TempDir(), "historical.ndjson")
	const legacy = `{"EventId":9999,"summary":{"players":[{"id":"102","name":"Fixture Two"}]}}
{"EventId":11,"Id":"102","At":1790000001,"AtMs":1790000001100,"Opcode":31014,"SkillId":59001,"ActionType":2,"ActorVerified":true}
{"EventId":11,"Id":"102","At":1790000001,"AtMs":1790000001101,"Opcode":37011,"Subtype":419,"Fields":["419","46003"],"FieldTypes":"AwM="}
{"EventId":1,"Id":"101","At":1790000000,"Name":"Fixture One","RaceId":8001}
{"EventId":1,"Id":"202","At":1790000000,"Name":"202","RaceId":7602}
{"EventId":3,"Id":"101","At":1790000001,"TargetId":"202","SkillId":58100,"Damage":100}
{"EventId":11,"Id":"101","At":1790000001,"AtMs":1790000001123,"Opcode":31014,"SkillId":58100,"ActionType":2,"ActorVerified":true}
`
	if err := os.WriteFile(legacyPath, []byte(legacy), 0600); err != nil {
		t.Fatal(err)
	}
	historical, err := GenerateSummaryFromFile(legacyPath)
	if err != nil {
		t.Fatal(err)
	}
	support := historical.Players["102"].SkillObservations
	if len(support) != 2 || support[0].SkillID != 59001 || !support[0].ActorVerified {
		t.Fatal("lost support-only actor evidence")
	}
	types, err := json.Marshal(support[1].FieldTypes)
	if err != nil || string(types) != "[3,3]" {
		t.Fatalf("unexpected effect type codes %s", types)
	}
	player := historical.Players["101"]
	if historical.TotalDamage != 100 || len(player.DamageEvents) != 1 || len(player.SkillObservations) != 1 {
		t.Fatalf("historical recording reconstruction: %+v", player)
	}
	observation := player.SkillObservations[0]
	if observation.Opcode != packet.CombatActionPackLegacy || observation.SkillID != 58100 || !observation.ActorVerified {
		t.Fatalf("historical skill evidence: %+v", observation)
	}
}
