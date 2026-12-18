package autosave

import (
	"testing"
	"time"
)

func TestRecognizedBoundaries(t *testing.T) {
	// Phase replacement isn't a clear; next phase can be pending before damage.
	base := []Target{{ID: 1, Race: 7600, Start: 100, End: 200, ZeroAt: 200, Engaged: true}, {ID: 2, Race: 7601, Start: 205, Engaged: true}}
	if got := Encounters(append([]Target(nil), base...), 210); len(got) != 1 || got[0].End != 0 || got[0].Clear {
		t.Fatalf("phase transition: %+v", got)
	}
	base[1].ZeroAt = 300
	base[1].End = 305
	if got := Encounters(append([]Target(nil), base...), 310); len(got) != 1 || !got[0].Clear || got[0].Final || got[0].End != 300 {
		t.Fatalf("G1 clear: %+v", got)
	}
	base = append(base, Target{ID: 3, Race: 7602, Start: 450, End: 550, ZeroAt: 550, Engaged: true}, Target{ID: 4, Race: 7603, Start: 700, End: 800, Engaged: true}, Target{ID: 5, Race: 7603, Start: 850, ZeroAt: 950, Engaged: true})
	got := Encounters(base, 980)
	if len(got) != 4 || got[2].Clear || got[2].End != 800 || !got[3].Clear || !got[3].Final {
		t.Fatalf("Bri boundaries: %+v", got)
	}
	cfg, _ := New(Config{Mode: DungeonClear, Delay: 30 * time.Second})
	o := Observation{Generation: 1, Now: time.Unix(979, 0), FirstEncounterAt: time.Unix(100, 0), SafeToRoll: true}
	for _, e := range got {
		o.Ended = append(o.Ended, e.Boundary())
	}
	if _, ok := cfg.Observe(o); ok {
		t.Fatal("saved too early")
	}
	o.Now = time.Unix(980, 0)
	if _, ok := cfg.Observe(o); !ok {
		t.Fatal("final clear did not save")
	}
}
func TestGlennAndAlby(t *testing.T) {
	glenn := []Target{{ID: 1, Race: 7585, Start: 100, End: 200, Engaged: true}, {ID: 2, Race: 7586, Start: 205, End: 300, Engaged: true}, {ID: 3, Race: 7587, Start: 305, End: 400, ZeroAt: 400, Engaged: true}}
	if g := Encounters(glenn, 430); len(g) != 1 || !g[0].Clear || !g[0].Final {
		t.Fatalf("Glenn: %+v", g)
	}
	alby := []Target{{ID: 1, Race: 195000, Start: 100, End: 120, ZeroAt: 120, Dead: true, Engaged: true}, {ID: 2, Race: 195009, Start: 200, End: 220, ZeroAt: 220, Dead: true, Engaged: true}, {ID: 3, Race: 195010, Start: 200, Engaged: true}}
	if a := Encounters(alby, 250); len(a) != 1 || a[0].Clear || a[0].End != 0 {
		t.Fatalf("Alby unfinished: %+v", a)
	}
	alby[2].End = 260
	alby[2].ZeroAt = 260
	alby[2].Dead = true
	if a := Encounters(alby, 290); len(a) != 1 || !a[0].Clear || !a[0].Final {
		t.Fatalf("Alby clear: %+v", a)
	}
}
func TestNamingSchedule(t *testing.T) {
	p := NamingPreferences{IncludeDate: true, IncludeTime: true, Schedules: []GroupSchedule{{Enabled: true, Label: "Sunday Group", Days: []int{0}, Start: "19:00", End: "02:00", Template: "{encounter} {label} {run} {date}", Count: CountRule{Mode: "scheduled"}}}}
	d := time.Date(2026, 12, 7, 0, 15, 0, 0, time.UTC)
	history := []time.Time{d.Add(-2 * time.Hour), d.Add(-24 * time.Hour)}
	if got := p.Format("Bri 5p", d, history); got != "Bri 5p Sunday Group 2 12/07/26" {
		t.Fatal(got)
	}
	if got := p.Format("Bri 5p", d.Add(3*time.Hour), history); got != "Bri 5p @ 3:15a 12/07/26" {
		t.Fatal(got)
	}
}
