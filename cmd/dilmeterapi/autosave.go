package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/Marcentus/Midir/internal/autosave"
	"github.com/Marcentus/Midir/packet"
)

const autosaveFile = "autosave.json"

type autoSaveSettings struct {
	Mode            autosave.Mode              `json:"mode"`
	DelaySeconds    int                        `json:"delaySeconds"`
	IntervalMinutes int                        `json:"intervalMinutes"`
	Naming          autosave.NamingPreferences `json:"naming"`
}

func defaultAutoSaveSettings() autoSaveSettings {
	return autoSaveSettings{Mode: autosave.Disabled, DelaySeconds: 30, IntervalMinutes: 60, Naming: autosave.NamingPreferences{IncludeDate: true, IncludeTime: true}}
}
func (s autoSaveSettings) policy() autosave.Config {
	return autosave.Config{Mode: s.Mode, Delay: time.Duration(s.DelaySeconds) * time.Second, Interval: time.Duration(s.IntervalMinutes) * time.Minute}
}
func (s autoSaveSettings) valid() bool {
	return s.IntervalMinutes >= 1 && s.IntervalMinutes <= 1440 && s.DelaySeconds >= 0 && s.DelaySeconds <= 120 && s.policy().Validate() == nil
}
func loadAutoSaveSettings() autoSaveSettings {
	s := defaultAutoSaveSettings()
	if raw, err := os.ReadFile(autosaveFile); err == nil {
		if json.Unmarshal(raw, &s) != nil || !s.valid() {
			return defaultAutoSaveSettings()
		}
	}
	return s
}
func persistAutoSaveSettings(s autoSaveSettings) error {
	f, err := os.CreateTemp(".", ".autosave-*.tmp")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	if err = json.NewEncoder(f).Encode(s); err != nil {
		f.Close()
		return err
	}
	if err = f.Sync(); err != nil {
		f.Close()
		return err
	}
	if err = f.Close(); err != nil {
		return err
	}
	return os.Rename(f.Name(), autosaveFile)
}
func (t *eventPublisher) autoSaveRouter(w http.ResponseWriter, r *http.Request) {
	t.rollMu.Lock()
	defer t.rollMu.Unlock()
	if r.Method == http.MethodGet {
		respondWithJSON(w, http.StatusOK, t.autoSettings)
		return
	}
	var s autoSaveSettings
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 128*1024)).Decode(&s) != nil || !s.valid() {
		respondWithError(w, http.StatusBadRequest, "Invalid auto-save trigger, delay (0–120 seconds) or duration (1–1440 minutes)")
		return
	}
	if err := persistAutoSaveSettings(s); err != nil {
		respondWithError(w, http.StatusInternalServerError, "Unable to save auto-save settings")
		return
	}
	// Applying settings does not discard the recording or restart capture.
	t.autoSettings = s
	t.autoPolicy = nil
	t.autoTargets = nil
	respondWithJSON(w, http.StatusOK, s)
}

// The logger acknowledges this FIFO marker only after all preceding events
// have been appended. It never becomes part of the recording.
type saveLogBarrier struct{ done chan struct{} }

func (*saveLogBarrier) GetEventId() eventId { return 0 }
func (t *eventPublisher) writeQueuedEvent(e iEvent) {
	if b, ok := e.(*saveLogBarrier); ok {
		close(b.done)
		return
	}
	if err := t.sm.WriteEventToLog(e); err != nil {
		logger.Println("Failed to write event to log:", err)
	}
}
func (t *eventPublisher) flushSaveLogLocked() error {
	b := &saveLogBarrier{done: make(chan struct{})}
	select {
	case t.logCh <- b:
	case <-t.ctx.Done():
		return t.ctx.Err()
	}
	select {
	case <-b.done:
		return nil
	case <-t.ctx.Done():
		return t.ctx.Err()
	}
}

// rollMu serializes manual saves, auto-saves and clears. processingMu stops
// packet aggregation during the final snapshot and rollover, not the countdown.
// The existing session writer still owns atomic publication and catalog hints.
func (t *eventPublisher) saveAndRollLocked(name string) (result *Session, saveErr error) {
	generation := t.recordingGeneration.Load()
	t.lastSaveFailure = false
	defer func() {
		if saveErr != nil && result == nil {
			t.lastSaveFailure = true
			t.lastSaveFailureGeneration = generation
		}
	}()
	if err := t.flushSaveLogLocked(); err != nil {
		return nil, err
	}
	saved, err := t.sm.SaveLiveSessionResult(name)
	if err != nil {
		return nil, err
	}
	t.lastSavedGeneration = generation
	t.lastSavedSession = saved
	// Once publication succeeds never retry writing that same recording.
	t.clearCacheLocked()
	defer t.recordingGeneration.Add(1)
	if _, err = t.sm.StartLiveSession(); err != nil {
		return saved, fmt.Errorf("recording saved, but could not start next live session: %w", err)
	}
	t.seedLiveEntitiesLocked()
	return saved, nil
}
func (t *eventPublisher) seedLiveEntitiesLocked() {
	t.aggregator.mu.RLock()
	entities := make([]*packet.EntityInfo, 0, len(t.aggregator.entityCache))
	for _, entity := range t.aggregator.entityCache {
		entities = append(entities, entity)
	}
	t.aggregator.mu.RUnlock()
	t.sm.WriteEntityAppearEvents(entities)
}
func (t *eventPublisher) manualSave(name string) (*Session, error) {
	return t.manualSaveGeneration(name, t.recordingGeneration.Load())
}
func (t *eventPublisher) manualSaveGeneration(name string, generation uint64) (*Session, error) {
	t.rollMu.Lock()
	defer t.rollMu.Unlock()
	if t.recordingGeneration.Load() != generation {
		if t.lastSavedSession != nil && t.lastSavedGeneration == generation {
			return t.lastSavedSession, nil
		}
		return nil, fmt.Errorf("live recording changed before save; please retry")
	}
	t.processingMu.Lock()
	defer t.processingMu.Unlock()
	return t.saveAndRollLocked(name)
}
func (t *eventPublisher) manualClear() error {
	generation := t.recordingGeneration.Load()
	waited := !t.rollMu.TryLock()
	if waited {
		t.rollMu.Lock()
	}
	defer t.rollMu.Unlock()
	// A completed save already cleared that generation; do not erase the next.
	if t.recordingGeneration.Load() != generation {
		return nil
	}
	if waited && t.lastSaveFailure && t.lastSaveFailureGeneration == generation {
		return fmt.Errorf("the pending save failed; recording retained; clear again to discard it")
	}
	t.processingMu.Lock()
	defer t.processingMu.Unlock()
	if err := t.flushSaveLogLocked(); err != nil {
		return err
	}
	t.sm.StopCurrentSession()
	t.sm.DeleteSession(liveSessionFilename)
	t.clearCacheLocked()
	defer t.recordingGeneration.Add(1)
	if _, err := t.sm.StartLiveSession(); err != nil {
		return err
	}
	t.seedLiveEntitiesLocked()
	return nil
}

// Reuse existing live target/HP/presence state; no full summary or historical
// file parsing on the polling path. Keep the race of a despawned target.
func (t *eventPublisher) autoObservation(now time.Time) (autosave.Observation, []autosave.Encounter) {
	a := t.aggregator
	a.mu.RLock()
	defer a.mu.RUnlock()
	if t.autoTargets == nil {
		t.autoTargets = map[uint64]autosave.Target{}
	}
	for id, e := range a.entityCache {
		if autosave.Recognized(e.RaceId) {
			if _, ok := t.autoTargets[id]; !ok {
				if hp, ok := a.lastKnownHP[id]; ok && hp.Time > 0 {
					t.autoTargets[id] = autosave.Target{ID: id, Race: e.RaceId, Start: hp.Time}
				}
			}
		}
	}
	for id, ts := range a.targetTimestamps {
		race := a.targetRaceIDs[id]
		if !autosave.Recognized(race) {
			continue
		}
		v := t.autoTargets[id]
		v.ID = id
		v.Race = race
		if v.Start == 0 {
			v.Start = ts.StartTime
		}
		v.Engaged = true
		v.CombatStart = ts.StartTime
		v.CombatEnd = ts.EndTime
		t.autoTargets[id] = v
	}
	targets := make([]autosave.Target, 0, len(t.autoTargets))
	for id, v := range t.autoTargets {
		if intervals := a.targetPresenceIntervals[id]; len(intervals) > 0 {
			first := intervals[0].Start
			if first > 0 && (v.Start == 0 || first < v.Start) {
				v.Start = first
			}
			v.End = intervals[len(intervals)-1].End
		}
		v.Dead = a.seenDead[id]
		if hp, ok := a.lastKnownHP[id]; ok && hp.MaxHP > 0 && hp.CurrentHP <= 0 && hp.Time >= v.Start {
			v.ZeroAt = hp.Time
		}
		if v.End == 0 && (v.Dead || a.disappeared[id]) {
			v.End = now.Unix()
		}
		t.autoTargets[id] = v
		targets = append(targets, v)
	}
	encounters := autosave.Encounters(targets, now.Unix())
	o := autosave.Observation{Generation: t.recordingGeneration.Load(), Now: now, SafeToRoll: true}
	for _, e := range encounters {
		if o.FirstEncounterAt.IsZero() || e.Start < o.FirstEncounterAt.Unix() {
			o.FirstEncounterAt = time.Unix(e.Start, 0)
		}
		if e.End == 0 {
			o.SafeToRoll = false
		} else {
			o.Ended = append(o.Ended, e.Boundary())
		}
	}
	// Recently arriving combat packets with an unknown/new target also defer
	// rollover, without permanently blocking it on leftover adds.
	if !a.lastCombatActivity.IsZero() && now.Sub(a.lastCombatActivity) < 2*time.Second {
		o.SafeToRoll = false
	}
	return o, encounters
}
func (t *eventPublisher) autoSaveLoop() {
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-t.ctx.Done():
			return
		case now := <-ticker.C:
			t.autoSaveTick(now)
		}
	}
}
func (t *eventPublisher) autoSaveTick(now time.Time) {
	// Don't hold captureMu while taking the packet processing lock.
	captureMu.Lock()
	running := isCaptureRunning
	captureMu.Unlock()
	if !running {
		return
	}
	if !t.rollMu.TryLock() {
		return
	}
	defer t.rollMu.Unlock()
	if t.autoSettings.Mode == autosave.Disabled {
		return
	}
	t.processingMu.Lock()
	t.aggregator.mu.RLock()
	live := t.aggregator.isLive
	t.aggregator.mu.RUnlock()
	if !live {
		t.processingMu.Unlock()
		return
	}
	generation := t.recordingGeneration.Load()
	if t.autoPolicy == nil || t.autoGeneration != generation {
		t.autoPolicy, _ = autosave.New(t.autoSettings.policy())
		t.autoGeneration = generation
		t.autoTargets = nil
	}
	o, encounters := t.autoObservation(now)
	decision, ok := t.autoPolicy.Observe(o)
	if !ok {
		t.processingMu.Unlock()
		return
	}
	t.processingMu.Unlock()
	// Historical naming counts can scan storage; don't stall capture for them.
	name := t.autoSaveName(encounters)
	t.processingMu.Lock()
	defer t.processingMu.Unlock()
	fresh, latest := t.autoObservation(time.Now())
	t.autoPolicy.Defer(decision)
	next, ready := t.autoPolicy.Observe(fresh)
	if !ready {
		return
	}
	if len(latest) != len(encounters) || !next.DueAt.Equal(decision.DueAt) {
		t.autoPolicy.Defer(next)
		return
	}
	decision = next
	saved, err := t.saveAndRollLocked(name)
	if saved != nil {
		t.autoPolicy.Published(decision)
		t.Broadcast("session_saved", saved)
	}
	if err != nil {
		if saved == nil {
			t.autoPolicy.Failed(decision, now)
		}
		logger.Println("Auto-save:", err)
		t.Broadcast("system_warning", "Auto-save: "+err.Error())
	}
}
func (t *eventPublisher) autoSaveName(encounters []autosave.Encounter) string {
	family := ""
	gates := map[int]bool{}
	var ranges []autosave.Encounter
	for _, e := range encounters {
		if e.End == 0 {
			continue
		}
		ranges = append(ranges, e)
		if family == "" {
			family = e.Family
		} else if family != e.Family {
			family = "Variety"
		}
		if e.Family == "Bri" && e.Clear {
			gates[e.Gate] = true
		}
	}
	if family == "" {
		family = "Session"
	}
	if family == "Bri" {
		switch {
		case gates[1] && gates[2] && gates[3] && !gates[4]:
		case len(gates) == 0:
			family = "Bri Attempt"
		default:
			var gs []string
			for i := 1; i <= 4; i++ {
				if gates[i] {
					gs = append(gs, fmt.Sprint(i))
				}
			}
			family = "Gate " + strings.Join(gs, " & ")
		}
	}
	a := t.aggregator
	a.mu.RLock()
	start := a.encounterStartTime
	count := 0
	for _, points := range a.namingActivity {
		found := false
		for p := range points {
			for _, e := range ranges {
				for _, target := range e.Targets {
					if !target.Engaged || target.CombatStart <= 0 || target.CombatEnd < target.CombatStart {
						continue
					}
					if p.Related == target.ID && p.At >= target.CombatStart-120 && p.At <= target.CombatEnd+120 || p.At >= target.CombatStart && p.At <= target.CombatEnd {
						found = true
						break
					}
				}
				if found {
					break
				}
			}
			if found {
				break
			}
		}
		if found {
			count++
		}
	}
	a.mu.RUnlock()
	capacity := 0
	if strings.HasPrefix(family, "Bri") || strings.HasPrefix(family, "Gate") || family == "Glenn" || family == "Variety" {
		capacity = 8
	} else if family == "Crom" || family == "Phantasm" {
		capacity = 4
	}
	if count > 0 && count < capacity {
		family += fmt.Sprintf(" %dp", count)
	}
	date := time.Unix(start, 0).Local()
	if start <= 0 {
		date = time.Now()
	}
	p := t.autoSettings.Naming
	var starts []time.Time
	if p.NeedsRun(date) {
		if cat, err := t.sm.readSessionCatalog(t.ctx, func() bool { return true }, false); err == nil {
			for _, s := range cat.Sessions {
				if s.StartTime > 0 {
					starts = append(starts, time.Unix(s.StartTime, 0).Local())
				}
			}
		}
	}
	return p.Format(family, date, starts)
}
