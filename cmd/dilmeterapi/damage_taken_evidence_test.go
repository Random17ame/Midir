package main

import (
	"testing"
	"strconv"

	"github.com/Marcentus/Midir/packet"
)

func TestPreciseDamageTakenEvidence(t *testing.T) {
	e := eventDamage{
		eventBase: eventBase{Id: "90071992547409931", At: 1797950000},
		AtMs: 1797950000123, TargetId: "90071992547409932", SkillId: 42,
		Damage: 25, ManaDamage: 13, IsCritical: true, IsDelayed: true,
	}
	hit, ok := preciseDamageTakenEvent(e, "Enemy")
	if !ok || hit.AttackerID != e.Id || hit.AtMs != e.AtMs || hit.TimestampPrecision != "millisecond" ||
		hit.Damage != 25 || hit.ManaDamage != 13 || !hit.Critical || !hit.Delayed || hit.SkillID != 42 {
		t.Fatalf("incorrect precise hit: %+v", hit)
	}
	e.AtMs = 0
	hit, ok = preciseDamageTakenEvent(e, "Enemy")
	if !ok || hit.AtMs != e.At*1000 || hit.TimestampPrecision != "second" {
		t.Fatalf("incorrect legacy timestamp: %+v", hit)
	}
	e.Damage = -20
	if _, ok := preciseDamageTakenEvent(e, "Enemy"); ok {
		t.Fatal("healing must not become incoming damage")
	}
}


// Two distinct instances of the same enemy use the same skill.
func TestLiveDamageTakenSeparatesAttackerInstances(t *testing.T) {
	agg := NewAggregator()
	a, b := uint64(90071992547409932), uint64(90071992547409933)
	agg.entityCache[a] = &packet.EntityInfo{Id: a, RaceId: 7602}
	agg.entityCache[b] = &packet.EntityInfo{Id: b, RaceId: 7602}
	target := &PlayerInfo{ID: 42, Name: "Recipient"}
	agg.updateDamageTaken(target, a, 100, 10, 5)
	agg.updateDamageTaken(target, b, 100, 20, 10)
	agg.updateDamageTaken(target, a, 100, 30, 0)
	stats := agg.damageTaken[target.ID]
	first := stats.Breakdown[strconv.FormatUint(a, 10)+"-100"]
	second := stats.Breakdown[strconv.FormatUint(b, 10)+"-100"]
	if len(stats.Breakdown) != 2 || stats.TotalDamage != 75 || stats.TotalManaDamage != 15 ||
		first.TotalDamage != 45 || first.TotalManaDamage != 5 || first.HitCount != 2 ||
		second.TotalDamage != 30 || second.TotalManaDamage != 10 || second.HitCount != 1 {
		t.Fatalf("live incoming sources conflated: %+v", stats)
	}
}
