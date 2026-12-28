package main

import (
	"database/sql"
	"encoding/json"
	"os"
	"path/filepath"
	"strconv"
	"testing"
	"time"

	"github.com/Marcentus/Midir/packet"
)

func TestOwnedEntityExportEvidenceFromSavedLog(t *testing.T) {
	previousDB := db
	testDB, err := sql.Open("sqlite", ":memory:")
	if err != nil { t.Fatal(err) }
	db = testDB
	defer func(){ testDB.Close(); db = previousDB }()
	if _, err = db.Exec("CREATE TABLE players (id INTEGER PRIMARY KEY, name TEXT, race_id INTEGER)"); err != nil { t.Fatal(err) }

	const start int64 = 1790000000
	const pet1, pet2, pet3, conflict = "90071992547409931", "90071992547409932", "90071992547409933", "90071992547409934"
	const owner1, owner2, boss = "741001", "741002", "741003"
	const raceID uint32 = 830051
	prior, existed := raceNameCache[raceID]
	raceNameCache[raceID] = "Fixture Purrling"
	defer func(){ if existed { raceNameCache[raceID] = prior } else { delete(raceNameCache,raceID) } }()
	base := func(event eventId, id string, offset int64) eventBase { return eventBase{EventId:event,Id:id,At:start+offset} }
	pet := func(id, owner string, offset int64) *eventEntityAppear {
		return &eventEntityAppear{eventBase:base(eventIdEntityAppear,id,offset),Name:"Same pet name",RaceId:raceID,OwnerId:owner,EntityType:2}
	}
	hit := func(id string, offset int64, damage float32) *eventDamage {
		return &eventDamage{eventBase:base(eventIdDamage,id,offset),TargetId:boss,SkillId:100,Damage:damage,AtMs:(start+offset)*1000+10}
	}
	pet3ID,_ := strconv.ParseUint(pet3,10,64)
	snapshot := ownedEntitySnapshot(&packet.EntityInfo{Id:pet3ID,Name:"Before combat",RaceId:raceID,SecondaryOwnerId:741002,EntityType:2},time.Unix(start,0))
	if snapshot == nil || snapshot.EventId != eventIdOwnedEntityObservation || snapshot.SecondaryOwnerId!="741002" || snapshot.OwnerId!="0" { t.Fatalf("bad cache snapshot %+v",snapshot) }
	records := []iEvent{
		&eventEntityAppear{eventBase:base(eventIdEntityAppear,owner1,0),Name:"Fixture One",RaceId:8001},
		&eventEntityAppear{eventBase:base(eventIdEntityAppear,owner2,0),Name:"Fixture Two",RaceId:8001},
		&eventEntityAppear{eventBase:base(eventIdEntityAppear,boss,0),Name:"Fixture Boss",RaceId:7602,MaxHP:1000,CurrentHP:1000},
		pet(pet1,owner1,0), pet(pet2,owner2,0), snapshot, pet(conflict,owner1,0),
		hit(owner1,1,100),hit(pet1,2,30),
		&eventCharacterConditionEnable{eventBase:base(eventIdCharacterConditionEnable,boss,3),CCId:123456,AttackerId:pet2},
		&eventEntityDisappear{eventBase:base(eventIdEntityDisappear,pet2,4)},
		&eventCharacterConditionDisable{eventBase:base(eventIdCharacterConditionDisable,boss,5),CCId:123456},
		pet(conflict,owner2,6),hit(owner2,8,100),
	}
	file := filepath.Join(t.TempDir(),"owned.ndjson")
	f, err := os.Create(file); if err != nil {t.Fatal(err)}
	enc := json.NewEncoder(f)
	for _, record := range records { if err := enc.Encode(record); err != nil { f.Close(); t.Fatal(err) } }
	if err=f.Close(); err!=nil { t.Fatal(err) }
	s, err := GenerateSummaryFromFile(file); if err!=nil { t.Fatal(err) }
	if s.TotalDamage!=230 || !s.OwnedEntitiesAvailable || len(s.OwnedEntities)!=5 {t.Fatalf("unexpected replay %+v / %v",s.OwnedEntities,s.TotalDamage)}
	rows:=map[string][]OwnedEntityObservation{}
	for _, row:=range s.OwnedEntities {rows[row.EntityID]=append(rows[row.EntityID],row)}
	if rows[pet1][0].OwnerID!=owner1 || rows[pet2][0].OwnerID!=owner2 || rows[pet2][0].OwnerName!="Fixture Two" || rows[pet2][0].RaceName!="Fixture Purrling" {t.Fatalf("same-name pets conflated: %+v",rows)}
	if rows[pet3][0].OwnerID!="" || rows[pet3][0].SecondaryOwnerID!=owner2 || len(rows[conflict])!=2 || !rows[conflict][0].OwnershipAmbiguous || !rows[conflict][1].OwnershipAmbiguous {t.Fatalf("secondary/conflicting owners lost: %+v",rows)}
	events:=s.Players[owner1].DamageEvents
	if len(events)!=2 || events[1].SkillID!=9999 || events[1].PetEntityID!=pet1 || events[1].PetOwnerID!=owner1 || events[1].PetEntityName!="Same pet name" {t.Fatalf("lost exact pet hit: %+v",events)}
	iv:=s.Targets[boss].Conditions[123456].Intervals
	data,err:=json.Marshal(iv[0]);if err!=nil {t.Fatal(err)}
	var decoded struct{AttackerEntityID string `json:"attackerEntityId"`}
	if err=json.Unmarshal(data,&decoded);err!=nil || decoded.AttackerEntityID!=pet2 {t.Fatalf("condition source rounded/lost: %s (%v)",data,err)}
	if dir:=os.Getenv("MIDIR_BUNDLE_FIXTURES");dir!="" {
		if err=os.MkdirAll(dir,0700);err!=nil {t.Fatal(err)}
		payload,err:=json.Marshal(s);if err!=nil {t.Fatal(err)}
		if err=os.WriteFile(filepath.Join(dir,"owned-entity-summary.json"),payload,0600);err!=nil {t.Fatal(err)}
	}
}
