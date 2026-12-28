package main

import "testing"

func TestMusicApplicationReplacement(t *testing.T) {
	active := map[uint32]ActiveCondition{}
	history := map[uint32][]ConditionInterval{}
	apply := func(id uint32, at int64, metadata string) {
		recordMusicApplication(active, history, id, ActiveCondition{Start: at, MetaData: normalizeMetaData(metadata)})
	}
	apply(680, 100, "MCMBAMAX:f:55;")
	apply(193, 103, "Unknown:f:20;")
	apply(192, 105, "LSMA:f:35;MFCP:f:40;")
	apply(680, 110, "SBT:i:55;MCMBAMAX:f:55;") // volatile refresh
	apply(680, 120, "MCMBAMAX:f:62;")
	if len(history[680]) != 1 || history[680][0].Start != 100 || history[680][0].End != 120 || history[680][0].MetaData != "MCMBAMAX:f:55;" {
		t.Fatalf("old value lost: %+v", history)
	}
	if len(active) != 3 || active[680].Start != 120 || active[680].MetaData != "MCMBAMAX:f:62;" {
		t.Fatalf("overlap lost: %+v", active)
	}
	apply(680, 120, "MCMBAMAX:f:63;") // latest observation at same second
	apply(680, 119, "MCMBAMAX:f:99;") // out-of-order observation
	if len(history[680]) != 1 || active[680].MetaData != "MCMBAMAX:f:63;" {
		t.Fatal("same-second/out-of-order replacement wrong")
	}
	apply(680, 135, "") // missing new strength must not carry over the old value
	if len(history[680]) != 2 || history[680][1].End != 135 || active[680].MetaData != "" {
		t.Fatal("missing metadata incorrectly inherited")
	}
	for _, id := range []uint32{680, 192, 193, 681} {
		if !isMusicCondition(id) {
			t.Fatalf("missing music ID %d", id)
		}
	}
	if isMusicCondition(803) {
		t.Fatal("unrelated Pall condition changed")
	}
}
