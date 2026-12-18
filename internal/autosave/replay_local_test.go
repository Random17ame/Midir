package autosave

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"
)

// Optional anonymous projections of local recorded evidence; no real logs ship.
func TestLocalBriProjections(t *testing.T) {
	paths, _ := filepath.Glob(os.Getenv("MIDIR_AUTOSAVE_PROJECTIONS"))
	if len(paths) == 0 {
		t.Skip("optional local projections not provided")
	}
	for _, path := range paths {
		raw, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		var targets []Target
		if err = json.Unmarshal(raw, &targets); err != nil {
			t.Fatal(err)
		}
		var g3 int64
		for _, v := range targets {
			if v.Race == 7603 && v.ZeroAt > 0 {
				g3 = v.ZeroAt
			}
		}
		if g3 == 0 {
			t.Fatal("missing G3 evidence")
		}
		for _, tc := range []struct {
			at   int64
			want bool
		}{{g3 - 1, false}, {g3 + 29, false}, {g3 + 30, true}} {
			var observed []Target
			for _, v := range targets {
				if v.Start > tc.at {
					continue
				}
				if v.ZeroAt > tc.at {
					v.ZeroAt = 0
				}
				if v.End > tc.at {
					v.End = 0
					v.Dead = false
				}
				observed = append(observed, v)
			}
			enc := Encounters(observed, tc.at)
			obs := Observation{Generation: 1, Now: time.Unix(tc.at, 0), SafeToRoll: true}
			for _, e := range enc {
				if obs.FirstEncounterAt.IsZero() {
					obs.FirstEncounterAt = time.Unix(e.Start, 0)
				}
				if e.End == 0 {
					obs.SafeToRoll = false
				} else {
					obs.Ended = append(obs.Ended, e.Boundary())
				}
			}
			c, _ := New(Config{Mode: DungeonClear, Delay: 30 * time.Second})
			_, ok := c.Observe(obs)
			if ok != tc.want {
				t.Fatalf("%s at %d, got %v want %v; encounters %+v", filepath.Base(path), tc.at-g3, ok, tc.want, enc)
			}
		}
	}
}
