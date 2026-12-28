package main

import (
	"sort"
	"strconv"
)

// A point records positive damage dealt/taken or received healing/shield.
// Related is the opponent for combat; zero means received support.
// Identical player/second/opponent observations are deduplicated.
type namingActivityKey struct {
	At      int64
	Related uint64
}

type namingActivityPoint struct {
	At        int64  `json:"at"`
	RelatedID string `json:"relatedId,omitempty"`
}

// Caller holds a.mu; only called by already validated player combat paths.
func (a *Aggregator) recordNamingActivity(player, related uint64, at int64) {
	if player == 0 || at <= 0 {
		return
	}
	if a.namingActivity == nil {
		a.namingActivity = make(map[uint64]map[namingActivityKey]struct{})
	}
	if a.namingActivity[player] == nil {
		a.namingActivity[player] = make(map[namingActivityKey]struct{})
	}
	a.namingActivity[player][namingActivityKey{At: at, Related: related}] = struct{}{}
}

// Caller holds a.mu (read lock). Return a detached, deterministic snapshot.
func (a *Aggregator) namingActivitySnapshot() map[string][]namingActivityPoint {
	out := make(map[string][]namingActivityPoint, len(a.namingActivity))
	for id, observations := range a.namingActivity {
		points := make([]namingActivityPoint, 0, len(observations))
		for obs := range observations {
			p := namingActivityPoint{At: obs.At}
			if obs.Related != 0 {
				p.RelatedID = strconv.FormatUint(obs.Related, 10)
			}
			points = append(points, p)
		}
		sort.Slice(points, func(i, j int) bool {
			if points[i].At != points[j].At {
				return points[i].At < points[j].At
			}
			return points[i].RelatedID < points[j].RelatedID
		})
		out[strconv.FormatUint(id, 10)] = points
	}
	return out
}

// Saved logs retain timestamped incoming hits and negative-damage healing.
// New saves additionally preserve the live recipient evidence, including
// shield gains that cannot be reconstructed from older aggregate headers.
// This projection is requested only by Discord sharing and save/migration.
func attachSavedNamingActivity(summary *FightSummary, events []eventDamage, entities map[string]eventEntityAppear, saved *SessionSummaryData) {
	a := &Aggregator{}
	names := map[string]string{}
	// Resolve each candidate once; never infer player identity from arbitrary
	// nearby entities or create damage rows just for a sharing summary.
	checked := map[string]bool{}
	verify := func(id string) bool {
		if checked[id] {
			return names[id] != ""
		}
		checked[id] = true
		if p, ok := summary.Players[id]; ok && p.Name != "" && p.Name != "Unknown Caster" && p.Name != "Misc. Anonymous Healing" {
			names[id] = p.Name
			return true
		}
		if e, ok := entities[id]; ok && e.Name != "" && isPlayerInfo(e.Name, e.RaceId, parseUint64(e.OwnerId)) {
			names[id] = e.Name
			return true
		}
		if p, ok := playerCache.Get(parseUint64(id)); ok && p != nil && p.Name != "" {
			names[id] = p.Name
			return true
		}
		return false
	}
	for _, e := range events {
		if e.At <= 0 || !verify(e.TargetId) {
			continue
		}
		if e.Damage < 0 {
			a.recordNamingActivity(parseUint64(e.TargetId), 0, e.At)
		} else if e.Damage > 0 || e.ManaDamage > 0 {
			a.recordNamingActivity(parseUint64(e.TargetId), parseUint64(e.Id), e.At)
		}
	}
	if saved != nil {
		for id, points := range saved.NamingActivity {
			if verify(id) {
				for _, point := range points {
					a.recordNamingActivity(parseUint64(id), parseUint64(point.RelatedID), point.At)
				}
			}
		}
	}
	summary.NamingActivity = a.namingActivitySnapshot()
	summary.NamingParticipantNames = map[string]string{}
	for id := range summary.NamingActivity {
		if _, exists := summary.Players[id]; !exists {
			summary.NamingParticipantNames[id] = names[id]
		}
	}
}
