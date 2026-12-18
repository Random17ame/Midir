package autosave

import (
	"testing"
	"time"
)

var base = time.Date(2026, 12, 11, 19, 0, 0, 0, time.UTC)

func at(s int) time.Time                                    { return base.Add(time.Duration(s) * time.Second) }
func boundary(id string, s int, clear, final bool) Boundary { return Boundary{id, at(s), clear, final} }
func obs(g uint64, s int, safe bool, b ...Boundary) Observation {
	return Observation{g, at(s), base, safe, b}
}
func controller(t *testing.T, mode Mode) *Controller {
	t.Helper()
	c, e := New(Config{mode, 30 * time.Second, time.Hour})
	if e != nil {
		t.Fatal(e)
	}
	return c
}
func want(t *testing.T, c *Controller, o Observation, expected bool) Decision {
	t.Helper()
	d, ok := c.Observe(o)
	if ok != expected {
		t.Fatalf("mode=%s time=%v safe=%v got=%v want=%v", c.cfg.Mode, o.Now, o.SafeToRoll, ok, expected)
	}
	return d
}
func TestModes(t *testing.T) {
	cases := []struct {
		mode              Mode
		wipe, gate, final bool
	}{{Disabled, false, false, false}, {EncounterEnd, true, true, true}, {EncounterClear, false, true, true}, {DungeonClear, false, false, true}, {Timed, false, false, false}}
	for _, tc := range cases {
		t.Run(string(tc.mode), func(t *testing.T) {
			for _, e := range []struct {
				b   Boundary
				yes bool
			}{{boundary("g1-wipe", 100, false, false), tc.wipe}, {boundary("g1-clear", 100, true, false), tc.gate}, {boundary("g3-clear", 100, true, true), tc.final}, {boundary("glenn-clear", 100, true, true), tc.final}} {
				expected := e.yes
				if e.b.ID == "glenn-clear" {
					expected = tc.final
				}
				c := controller(t, tc.mode)
				want(t, c, obs(1, 100, true, e.b), false)
				want(t, c, obs(1, 129, true), false)
				want(t, c, obs(1, 130, true), expected)
			}
		})
	}
}
func TestResumedCombatAndDelay(t *testing.T) {
	c := controller(t, EncounterClear)
	want(t, c, obs(1, 100, true, boundary("g1", 100, true, false)), false)
	want(t, c, obs(1, 120, false), false)
	want(t, c, obs(1, 130, false), false)
	want(t, c, obs(1, 170, true, boundary("g2-wipe", 170, false, false)), false)
	want(t, c, obs(1, 199, true), false)
	want(t, c, obs(1, 200, true), true)
}
func TestTimedAcrossHour(t *testing.T) {
	c := controller(t, Timed)
	want(t, c, obs(1, 3599, false), false)
	want(t, c, obs(1, 3600, false), false)
	want(t, c, obs(1, 3720, true, boundary("wipe", 3720, false, false)), false)
	want(t, c, obs(1, 3750, true), true)
}
func TestTimedAlreadyIdle(t *testing.T) {
	c := controller(t, Timed)
	want(t, c, obs(1, 3500, true, boundary("g1", 3500, true, false)), false)
	want(t, c, obs(1, 3600, true), true)
}
func TestTimedNoEncounter(t *testing.T) {
	c := controller(t, Timed)
	want(t, c, Observation{Generation: 1, Now: at(7200), SafeToRoll: true}, false)
	want(t, c, obs(1, 7201, true), false)
}
func TestUnknownBoundaryAndDuplicate(t *testing.T) {
	c := controller(t, EncounterClear)
	want(t, c, obs(1, 100, true, boundary("bad", 100, false, true)), false)
	want(t, c, obs(1, 150, true), false)
	b := boundary("g1", 200, true, false)
	want(t, c, obs(1, 200, true, b), false)
	d := want(t, c, obs(1, 230, true, b), true)
	want(t, c, obs(1, 231, true, b), false)
	c.Published(d)
	want(t, c, obs(1, 300, true, b), false)
}
func TestFailureRecheckAndReset(t *testing.T) {
	c := controller(t, DungeonClear)
	want(t, c, obs(1, 100, true, boundary("g3", 100, true, true)), false)
	d := want(t, c, obs(1, 130, true), true)
	c.Defer(d)
	want(t, c, obs(1, 131, false), false)
	d = want(t, c, obs(1, 200, true), true)
	c.Failed(d, at(200))
	want(t, c, obs(1, 229, true), false)
	d = want(t, c, obs(1, 230, true), true)
	c.Published(d)
	want(t, c, obs(1, 400, true), false)
	want(t, c, obs(2, 400, true), false)
	want(t, c, obs(1, 500, true, boundary("old", 500, true, true)), false)
}
func TestInvalidConfig(t *testing.T) {
	for _, cfg := range []Config{{Mode: "bad"}, {Mode: Timed}, {Mode: EncounterEnd, Delay: -1}, {Mode: EncounterEnd, Delay: 3 * time.Minute}} {
		if _, e := New(cfg); e == nil {
			t.Fatalf("accepted %+v", cfg)
		}
	}
}

func TestStaleAcknowledgement(t *testing.T) {
	c := controller(t, EncounterEnd)
	want(t, c, obs(1, 100, true, boundary("g1", 100, true, false)), false)
	d1 := want(t, c, obs(1, 130, true), true)
	c.Defer(d1)
	d2 := want(t, c, obs(1, 131, true), true)
	c.Published(d1)
	c.Failed(d1, at(132))
	c.Defer(d1)
	if !c.inFlight || c.finished {
		t.Fatal("stale acknowledgement affected current decision")
	}
	c.Published(d2)
	want(t, c, obs(1, 500, true), false)
}
