// Package autosave is a pure trigger policy. It does not recognize encounters,
// access files, start goroutines, or mutate the capture pipeline.
package autosave

import (
	"fmt"
	"time"
)

type Mode string

const (
	Disabled       Mode = "disabled"
	EncounterEnd   Mode = "encounter-end"
	EncounterClear Mode = "encounter-clear"
	DungeonClear   Mode = "dungeon-clear"
	Timed          Mode = "timed"
)

type Config struct {
	Mode     Mode
	Delay    time.Duration
	Interval time.Duration
}

func (c Config) Validate() error {
	switch c.Mode {
	case Disabled, EncounterEnd, EncounterClear, DungeonClear, Timed:
	default:
		return fmt.Errorf("unknown auto-save trigger")
	}
	if c.Delay < 0 || c.Delay > 2*time.Minute {
		return fmt.Errorf("delay must be between zero and two minutes")
	}
	if c.Mode == Timed && c.Interval <= 0 {
		return fmt.Errorf("timed mode requires a positive interval")
	}
	return nil
}

// Boundary must come from validated logical encounter recognition, not the
// last hit time, disappearance of a phase entity, or a period of silence.
// ID identifies one attempt, not a boss race or a dungeon family. FinalClear
// means a confirmed final-gate/standalone clear; it cannot be true on a wipe.
type Boundary struct {
	ID         string
	EndedAt    time.Time
	Clear      bool
	FinalClear bool
}

// Observation is scoped to one live recording generation. SafeToRoll is a
// positive boundary/idle assessment from the capture owner; lack of evidence
// of combat alone is not enough. It must be false during uncertain transitions.
// FirstEncounterAt is the first actual encounter start, not process launch.
// Ended contains newly observed boundaries (repeated delivery is allowed).
type Observation struct {
	Generation       uint64
	Now              time.Time
	FirstEncounterAt time.Time
	SafeToRoll       bool
	Ended            []Boundary
}

type Decision struct {
	Generation uint64
	RequestID  uint64
	Mode       Mode
	DueAt      time.Time
}

type Controller struct {
	cfg         Config
	generation  uint64
	initialized bool
	seen        map[string]Boundary
	first       time.Time
	latestEnd   time.Time
	due         time.Time
	retryAt     time.Time
	pending     bool
	inFlight    bool
	requestID   uint64
	finished    bool
}

func New(cfg Config) (*Controller, error) {
	if err := cfg.Validate(); err != nil {
		return nil, err
	}
	return &Controller{cfg: cfg}, nil
}

// Reset is called only when a new recording generation is established (manual
// save, auto-save or explicit discard), not on UI reconnect or capture pause.
func (c *Controller) Reset(generation uint64) {
	c.generation = generation
	c.initialized = true
	c.seen = map[string]Boundary{}
	c.first = time.Time{}
	c.latestEnd = time.Time{}
	c.due = time.Time{}
	c.retryAt = time.Time{}
	c.pending = false
	c.inFlight = false
	c.finished = false
}

// Observe returns at most one outstanding request per generation. The caller
// must revalidate safety and generation under the capture owner's rollover
// coordination immediately before acting. A decision is not a save itself.
// Calls and acknowledgements must be serialized by the owner.
func (c *Controller) Observe(o Observation) (Decision, bool) {
	if !c.initialized || o.Generation > c.generation {
		c.Reset(o.Generation)
	}
	if o.Generation != c.generation || c.finished || c.cfg.Mode == Disabled || o.Now.IsZero() {
		return Decision{}, false
	}
	if !o.FirstEncounterAt.IsZero() && !o.FirstEncounterAt.After(o.Now) && (c.first.IsZero() || o.FirstEncounterAt.Before(c.first)) {
		c.first = o.FirstEncounterAt
	}
	for _, b := range o.Ended {
		if b.ID == "" || b.EndedAt.IsZero() || b.EndedAt.After(o.Now) || b.FinalClear && !b.Clear || c.first.IsZero() || b.EndedAt.Before(c.first) {
			continue
		}
		if old, exists := c.seen[b.ID]; exists && !b.EndedAt.After(old.EndedAt) && (!b.Clear || old.Clear) && (!b.FinalClear || old.FinalClear) {
			continue
		}
		c.seen[b.ID] = b
		if b.EndedAt.After(c.latestEnd) {
			c.latestEnd = b.EndedAt
		}
		qualifies := c.cfg.Mode == EncounterEnd || c.cfg.Mode == EncounterClear && b.Clear || c.cfg.Mode == DungeonClear && b.FinalClear
		if qualifies {
			c.pending = true
		}
		if c.pending {
			delayEnd := c.latestEnd.Add(c.cfg.Delay)
			if delayEnd.After(c.due) {
				c.due = delayEnd
			}
		}
	}
	if c.cfg.Mode == Timed && !c.first.IsZero() && !c.latestEnd.IsZero() {
		threshold := c.first.Add(c.cfg.Interval)
		if !o.Now.Before(threshold) {
			c.pending = true
			if threshold.After(c.due) {
				c.due = threshold
			}
			if !c.latestEnd.IsZero() {
				if d := c.latestEnd.Add(c.cfg.Delay); d.After(c.due) {
					c.due = d
				}
			}
		}
	}
	if !c.pending || c.inFlight || !o.SafeToRoll || o.Now.Before(c.due) || o.Now.Before(c.retryAt) {
		return Decision{}, false
	}
	c.inFlight = true
	c.requestID++
	return Decision{Generation: c.generation, RequestID: c.requestID, Mode: c.cfg.Mode, DueAt: c.due}, true
}

// Defer releases a request that failed the final safety recheck; the caller
// has not saved or reset anything. A new encounter end updates the delay.
func (c *Controller) Defer(d Decision) {
	if c.inFlight && d.Generation == c.generation && d.RequestID == c.requestID {
		c.inFlight = false
	}
}

// Failed permits a bounded retry without discarding the pending recording.
func (c *Controller) Failed(d Decision, now time.Time) {
	if !c.inFlight || d.Generation != c.generation || d.RequestID != c.requestID {
		return
	}
	c.inFlight = false
	c.retryAt = now.Add(30 * time.Second)
}

// Published prevents a duplicate save even if starting the next live recording
// fails. Only acknowledge after durable publication, never on a provisional write.
func (c *Controller) Published(d Decision) {
	if c.inFlight && d.Generation == c.generation && d.RequestID == c.requestID {
		c.finished = true
		c.inFlight = false
		c.pending = false
	}
}
