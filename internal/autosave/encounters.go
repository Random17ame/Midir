package autosave

import (
	"fmt"
	"sort"
	"time"
)

// Target is a lightweight projection of the existing capture owner's presence,
// death and HP caches. Start/End use absolute recorded seconds; zero End is live.
// Engaged distinguishes combat targets from incidental spawns.
type Target struct {
	ID                     uint64
	Race                   uint32
	Start, End, ZeroAt     int64
	CombatStart, CombatEnd int64
	Engaged, Dead          bool
}
type Encounter struct {
	ID           string
	Family       string
	Gate         int
	Start, End   int64
	Clear, Final bool
	Targets      []Target
}

func (e Encounter) Boundary() Boundary {
	return Boundary{ID: e.ID, EndedAt: time.Unix(e.End, 0), Clear: e.Clear, FinalClear: e.Clear && e.Final}
}
func family(r uint32) (string, int, bool) {
	switch r {
	case 7600, 7601:
		return "Bri", 1, false
	case 7602:
		return "Bri", 2, false
	case 7603:
		return "Bri", 3, true
	case 7615:
		return "Bri", 4, true
	case 7585, 7586, 7587:
		return "Glenn", 0, true
	case 193364, 193358, 193359:
		return "Crom", 0, true
	case 193810:
		return "Crom Abyss", 0, true
	case 195012, 191681:
		return "Phantasm", 0, true
	}
	if r >= 195000 && r <= 195011 {
		return "Alby Shineseeker", 0, true
	}
	return "", 0, false
}
func Recognized(r uint32) bool { f, _, _ := family(r); return f != "" }
func terminal(r uint32) bool {
	switch r {
	case 7600, 7585, 7586, 193364:
		return false
	}
	return r < 195000 || r > 195011
}
func continuation(previous, next uint32) bool {
	return previous == 7600 && next == 7601 || previous == 7585 && next == 7586 || previous == 7586 && next == 7587 || previous == 193364 && (next == 193358 || next == 193359)
}

// Reconstruct supported logical encounters without interpreting silence as a kill.
// Transitional phases cannot complete a clear. A disappearance without zero HP
// is only an end; the 30s phase-link tolerance matches the report detectors.
func Encounters(targets []Target, now int64) []Encounter {
	sort.Slice(targets, func(i, j int) bool {
		if targets[i].Start == targets[j].Start {
			return targets[i].ID < targets[j].ID
		}
		return targets[i].Start < targets[j].Start
	})
	var out []Encounter
	for _, t := range targets {
		f, g, final := family(t.Race)
		if f == "" || t.Start <= 0 {
			continue
		}
		found := -1
		if f == "Alby Shineseeker" {
			for i := len(out) - 1; i >= 0; i-- {
				e := out[i]
				if e.Family != f {
					continue
				}
				if t.Start-e.Start < 900 && !(t.Race == 195000 && t.Start-e.Start > 5) {
					found = i
				}
				break
			}
		} else {
			for i := len(out) - 1; i >= 0; i-- {
				e := out[i]
				if e.Family != f || e.Gate != g {
					continue
				}
				last := e.Targets[len(e.Targets)-1]
				limit := int64(30)
				if last.Race == 193364 {
					limit = 900
				}
				if continuation(last.Race, t.Race) && t.Start >= last.Start && (last.End == 0 || t.Start <= last.End+limit) {
					found = i
				}
				break
			}
		}
		if found < 0 {
			out = append(out, Encounter{ID: fmt.Sprint(t.ID, "/", t.Start), Family: f, Gate: g, Start: t.Start, Final: final, Targets: []Target{t}})
		} else {
			out[found].Targets = append(out[found].Targets, t)
		}
	}
	var result []Encounter
	for _, e := range out {
		engaged := false
		for _, t := range e.Targets {
			engaged = engaged || t.Engaged
		}
		last := e.Targets[len(e.Targets)-1]
		if e.Family == "Alby Shineseeker" {
			active := false
			retreat := false
			finalCount := 0
			allFinal := true
			end := int64(0)
			started := false
			for _, t := range e.Targets {
				if t.Race == 195000 {
					started = true
				}
				if t.End == 0 && t.ZeroAt == 0 && !t.Dead {
					active = true
				}
				if t.End > 0 && !t.Dead && t.ZeroAt == 0 {
					retreat = true
				}
				if t.End > end {
					end = t.End
				}
				if t.ZeroAt > end {
					end = t.ZeroAt
				}
				if t.Race >= 195009 {
					finalCount++
					allFinal = allFinal && t.Dead && t.ZeroAt > 0
				}
			}
			e.Clear = started && finalCount > 0 && allFinal && !active
			if e.Clear || (!active && retreat && end > 0 && now >= end+30) {
				e.End = end
			}
		} else {
			end := last.End
			if last.ZeroAt > 0 {
				end = last.ZeroAt
			}
			// A clear of a replacement form is sufficient only when the expected
			// preceding forms were observed, just as in the report grouping rules.
			linked := true
			switch last.Race {
			case 7601:
				linked = len(e.Targets) == 2 && e.Targets[0].Race == 7600
			case 7587:
				linked = len(e.Targets) == 3 && e.Targets[0].Race == 7585
			}
			e.Clear = terminal(last.Race) && linked && last.ZeroAt > 0
			if end > 0 && (terminal(last.Race) || now >= end+30) {
				e.End = end
			}
		}
		// Unengaged fresh spawns still block a save, but cannot generate a boundary.
		if !engaged {
			if e.End > 0 {
				continue
			}
			e.Clear = false
		}
		result = append(result, e)
	}
	return result
}
