package main

import (
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/Marcentus/Midir/packet"
)

// Keep the original recorded ID strings. Never infer ownership from a pet
// race, custom name, nearby player, or aggregate damage.
func ownedEntityID(id string) string {
	n, err := strconv.ParseUint(id, 10, 64)
	if err != nil || n == 0 {
		return ""
	}
	return strconv.FormatUint(n, 10)
}

type ownedIdentityKey struct {
	owner, secondary string
	race uint32
	entityType uint8
}

func ownershipKey(e eventEntityAppear) ownedIdentityKey {
	return ownedIdentityKey{ownedEntityID(e.OwnerId), ownedEntityID(e.SecondaryOwnerId), e.RaceId, e.EntityType}
}

func ownedAppearance(e eventEntityAppear) bool {
	return ownedEntityID(e.Id) != "" && (e.EntityType == 2 || ownedEntityID(e.OwnerId) != "" || ownedEntityID(e.SecondaryOwnerId) != "")
}

func knownRaceName(id uint32) string {
	if id == 0 {
		return ""
	}
	name := getRaceName(id)
	if strings.HasPrefix(name, "Unknown Race (") {
		return ""
	}
	return name
}

// At combat entry, record only observed cached owned identities; do not
// replay their HP/conditions as new appearance events.
func ownedEntitySnapshot(entity *packet.EntityInfo, at time.Time) *eventEntityAppear {
	if entity == nil || entity.Id == 0 || (entity.EntityType != 2 && entity.OwnerId == 0 && entity.SecondaryOwnerId == 0) {
		return nil
	}
	return &eventEntityAppear{
		eventBase: eventBase{EventId: eventIdOwnedEntityObservation, At: at.Unix(), Id: strconv.FormatUint(entity.Id, 10)},
		Name: entity.Name, RaceId: entity.RaceId, EntityType: entity.EntityType,
		OwnerId: strconv.FormatUint(entity.OwnerId, 10), SecondaryOwnerId: strconv.FormatUint(entity.SecondaryOwnerId, 10),
	}
}

// Retain raw appearance facts (including ownerless appearances of previously
// owned IDs). Merge only consecutive identical identities for the same ID.
func collectOwnedEntity(observations *[]OwnedEntityObservation, last map[string]int, e eventEntityAppear) {
	id := ownedEntityID(e.Id)
	if id == "" {
		return
	}
	row := OwnedEntityObservation{
		EntityID: id, Name: e.Name, RaceID: e.RaceId, RaceName: knownRaceName(e.RaceId),
		OwnerID: ownedEntityID(e.OwnerId), SecondaryOwnerID: ownedEntityID(e.SecondaryOwnerId), EntityType: e.EntityType,
		FirstObservedAt: e.At, LastObservedAt: e.At,
	}
	if i, ok := last[id]; ok {
		old := &(*observations)[i]
		if old.Name == row.Name && old.RaceID == row.RaceID && old.OwnerID == row.OwnerID &&
			old.SecondaryOwnerID == row.SecondaryOwnerID && old.EntityType == row.EntityType {
			if e.At < old.FirstObservedAt {
				old.FirstObservedAt = e.At
			}
			if e.At > old.LastObservedAt {
				old.LastObservedAt = e.At
			}
			return
		}
	}
	last[id] = len(*observations)
	*observations = append(*observations, row)
}

func finishOwnedEntities(rows []OwnedEntityObservation, entities map[string]eventEntityAppear, players map[string]PlayerStats, ambiguous map[string]bool) {
	for i := range rows {
		row := &rows[i]
		row.OwnershipAmbiguous = ambiguous[row.EntityID]
		if owner, ok := entities[row.OwnerID]; ok && row.OwnerID != "" {
			row.OwnerName = owner.Name
		} else if owner, ok := players[row.OwnerID]; ok && row.OwnerID != "" {
			row.OwnerName = owner.Name
		}
		if owner, ok := entities[row.SecondaryOwnerID]; ok && row.SecondaryOwnerID != "" {
			row.SecondaryOwnerName = owner.Name
		} else if owner, ok := players[row.SecondaryOwnerID]; ok && row.SecondaryOwnerID != "" {
			row.SecondaryOwnerName = owner.Name
		}
	}
	sort.SliceStable(rows, func(i, j int) bool {
		if rows[i].FirstObservedAt != rows[j].FirstObservedAt {
			return rows[i].FirstObservedAt < rows[j].FirstObservedAt
		}
		return rows[i].EntityID < rows[j].EntityID
	})
}
