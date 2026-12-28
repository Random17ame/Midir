package main

// Music conditions are observed independently. Do not infer removal of a
// different song: Polyphony and practice modes can overlap songs.
func isMusicCondition(id uint32) bool {
	return id == 680 || id == 192 || id == 193 || id == 681
}

// recordMusicApplication ends the old value at the observed replacement time.
// Same-second replacements have no measurable previous duration. Unchanged
// metadata refreshes do not introduce artificial gaps or duplicate uptime.
func recordMusicApplication(active map[uint32]ActiveCondition, history map[uint32][]ConditionInterval, id uint32, next ActiveCondition) {
	if old, exists := active[id]; exists {
		if next.Start < old.Start {
			return
		}
		if old.MetaData == next.MetaData {
			old.DisableAt = next.DisableAt
			if next.AttackerID != 0 {
				old.AttackerID = next.AttackerID
			}
			active[id] = old
			return
		}
		if next.Start > old.Start {
			history[id] = append(history[id], ConditionInterval{Start: old.Start, End: next.Start, MetaData: old.MetaData, AttackerID: old.AttackerID})
		}
	}
	active[id] = next
}
