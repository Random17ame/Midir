package main

import (
	"encoding/json"
	"math"
	"sort"
)

// Independent observations: damage packets do not establish post-hit HP and
// stat 31 (AdditionalHP) is part of ordinary max HP, not Veil of Life.
type PlayerHPObservation struct {
	At int64 `json:"at"`
	AtMs int64 `json:"atMs,omitempty"`
	CurrentHP *float32 `json:"currentHp"`
	MaxHP *float32 `json:"maxHp"`
	Source string `json:"source"`
}

type PlayerShieldObservation struct {
	At int64 `json:"at"`
	AtMs int64 `json:"atMs,omitempty"`
	Active *bool `json:"active"`
	Capacity *float32 `json:"capacity"`
	DamageReduction *float32 `json:"damageReduction"`
	Source string `json:"source"`
	AttackerID string `json:"attackerId,omitempty"`
}

type PlayerHealthHistory struct {
	HP []PlayerHPObservation `json:"hp"`
	Overshield []PlayerShieldObservation `json:"overshield"`
}

func finiteHealth(v float32) bool {
	return !math.IsNaN(float64(v)) && !math.IsInf(float64(v), 0)
}

func validHealthPair(current, max float32) bool {
	return finiteHealth(current) && finiteHealth(max) && max > 0
}

func equalHealthValue(a, b *float32) bool {
	return a == nil && b == nil || a != nil && b != nil && *a == *b
}

func equalShieldActive(a, b *bool) bool {
	return a == nil && b == nil || a != nil && b != nil && *a == *b
}

func (h *PlayerHealthHistory) appendHP(e eventBase, current, max *float32, source string) {
	if current == nil || max == nil || !validHealthPair(*current, *max) {
		current, max = nil, nil
	}
	// Only exact duplicate ordinary updates can be discarded. Appearance,
	// baseline and visibility gaps are meaningful anchors.
	if n := len(h.HP); n > 0 && source == "stat-update" {
		prev := h.HP[n-1]
		if equalHealthValue(prev.CurrentHP, current) && equalHealthValue(prev.MaxHP, max) {
			return
		}
	}
	h.HP = append(h.HP, PlayerHPObservation{At:e.At, AtMs:e.AtMs, CurrentHP:current, MaxHP:max, Source:source})
}

func (h *PlayerHealthHistory) appendShield(e eventBase, active *bool, metadata, attacker, source string) {
	p := PlayerShieldObservation{At:e.At, AtMs:e.AtMs, Active:active, Source:source}
	if active != nil {
		if !*active {
			zero := float32(0)
			p.Capacity = &zero
			p.DamageReduction = &zero
		} else {
			values := ParseMabinogiMetadata(metadata)
			if v, ok := values["SBBV"]; ok && finiteHealth(v) && v >= 0 && v <= 100000000 {
				p.Capacity = &v
			}
			if v, ok := values["SBBDDR"]; ok && finiteHealth(v) && v >= 0 && v <= 1 {
				p.DamageReduction = &v
			}
			if id := parseUint64(attacker); id != 0 {
				p.AttackerID = attacker
			}
		}
	}
	// Keep raw observed refresh/replacement events. Logger already coalesces
	// unchanged metadata; don't suppress a different source or a removal.
	h.Overshield = append(h.Overshield, p)
}

func healthEventRelevant(id eventId) bool {
	switch id {
	case eventIdEntityAppear, eventIdEntityHPUpdate, eventIdPlayerHealthBaseline,
		eventIdCharacterConditionEnable, eventIdCharacterConditionDisable, eventIdEntityDisappear:
		return true
	}
	return false
}

// Reads the original event rather than the condition interval reconstruction,
// which collapses repeated enables and loses updated capacity metadata.
func collectPlayerHealth(histories map[string]*PlayerHealthHistory, base eventBase, line []byte) {
	if base.At <= 0 || base.Id == "" || !healthEventRelevant(base.EventId) {
		return
	}
	var raw struct {
		CurrentHP *float32 `json:"currentHp"`
		MaxHP *float32 `json:"maxHp"`
		Conditions []EventConditionData `json:"conditions"`
		CCId uint32
		MetaData string
		AttackerId string
		VeilMetadata *string `json:"veilMetadata"`
		VeilActive *bool `json:"veilActive"`
	}
	if json.Unmarshal(line, &raw) != nil {
		return
	}
	if (base.EventId == eventIdCharacterConditionEnable || base.EventId == eventIdCharacterConditionDisable) && raw.CCId != 999 {
		return
	}
	h := histories[base.Id]
	if h == nil {
		h = &PlayerHealthHistory{}
		histories[base.Id] = h
	}
	yes, no := true, false
	switch base.EventId {
	case eventIdEntityAppear:
		h.appendHP(base, raw.CurrentHP, raw.MaxHP, "appearance")
		found := false
		for _, c := range raw.Conditions {
			if c.CCId == 999 {
				h.appendShield(base, &yes, c.MetaData, c.AttackerId, "appearance")
				found = true
				break
			}
		}
		if !found {
			// A present, empty/full condition list is affirmative absence.
			// Missing/null condition lists in historical records are unknown.
			if raw.Conditions != nil {
				h.appendShield(base, &no, "", "", "appearance")
			} else {
				h.appendShield(base, nil, "", "", "appearance")
			}
		}
	case eventIdEntityHPUpdate:
		h.appendHP(base, raw.CurrentHP, raw.MaxHP, "stat-update")
	case eventIdPlayerHealthBaseline:
		h.appendHP(base, raw.CurrentHP, raw.MaxHP, "combat-baseline")
		active := raw.VeilActive
		metadata := ""
		if raw.VeilMetadata != nil {
			metadata = *raw.VeilMetadata
			if active == nil { active = &yes }
		}
		h.appendShield(base, active, metadata, "", "combat-baseline")
	case eventIdCharacterConditionEnable:
		h.appendShield(base, &yes, raw.MetaData, raw.AttackerId, "condition-enable")
	case eventIdCharacterConditionDisable:
		h.appendShield(base, &no, "", "", "condition-disable")
	case eventIdEntityDisappear:
		h.appendHP(base, nil, nil, "disappear")
		h.appendShield(base, nil, "", "", "disappear")
	}
}

func healthTime(at, atMs int64) int64 {
	if atMs > 0 && atMs/1000 == at { return atMs }
	return at*1000
}

func attachPlayerHealth(summary *FightSummary, histories map[string]*PlayerHealthHistory) {
	for id, p := range summary.Players {
		h := histories[id]
		if h == nil { continue }
		// A same-second legacy refresh/disable pair retains its file order.
		sort.SliceStable(h.HP, func(i,j int) bool {
			return healthTime(h.HP[i].At,h.HP[i].AtMs) < healthTime(h.HP[j].At,h.HP[j].AtMs)
		})
		sort.SliceStable(h.Overshield, func(i,j int) bool {
			return healthTime(h.Overshield[i].At,h.Overshield[i].AtMs) < healthTime(h.Overshield[j].At,h.Overshield[j].AtMs)
		})
		p.HealthHistory = h
		summary.Players[id] = p
	}
}
