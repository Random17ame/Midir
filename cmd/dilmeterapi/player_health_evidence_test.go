package main

import (
	"database/sql"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestPlayerHealthExportEvidenceFromSavedLog(t *testing.T) {
	previousDB := db
	testDB, err := sql.Open("sqlite", ":memory:")
	if err != nil { t.Fatal(err) }
	db = testDB
	defer func(){ testDB.Close(); db = previousDB }()
	if _, err = db.Exec("CREATE TABLE players (id INTEGER PRIMARY KEY, name TEXT, race_id INTEGER)"); err != nil { t.Fatal(err) }

	const start int64 = 1790000000
	const one, two, boss = "741101", "741102", "741103"
	base := func(kind eventId, id string, offset int64) eventBase {
		return eventBase{EventId:kind,Id:id,At:start+offset}
	}
	hp := func(id string, offset, ms int64, current, max float32) *eventEntityHPUpdate {
		e := base(eventIdEntityHPUpdate,id,offset)
		if ms > 0 { e.AtMs = e.At*1000+ms }
		return &eventEntityHPUpdate{eventBase:e,CurrentHP:current,MaxHP:max,BaseHP:max}
	}
	hit := func(id string, offset int64) *eventDamage {
		return &eventDamage{eventBase:base(eventIdDamage,id,offset),TargetId:boss,SkillId:100,Damage:100}
	}
	shield := "SBBV:f:1500;SBBDDR:f:0.55;"
	active := true
	records := []iEvent{
		&eventEntityAppear{eventBase:base(eventIdEntityAppear,one,-1),Name:"Fixture One",RaceId:8001,CurrentHP:900,MaxHP:1000,
			Conditions:[]EventConditionData{{CCId:999,MetaData:shield,AttackerId:"90071992547409933"}}},
		&eventEntityAppear{eventBase:base(eventIdEntityAppear,two,0),Name:"Fixture Two",RaceId:8001,CurrentHP:400,MaxHP:500},
		&eventEntityAppear{eventBase:base(eventIdEntityAppear,boss,0),Name:"Fixture Boss",RaceId:7602,CurrentHP:1000,MaxHP:1000},
		hit(one,0), hp(one,1,125,700,1000), hp(one,1,200,700,1000), // exact duplicate is compacted
		&eventCharacterConditionEnable{eventBase:eventBase{EventId:eventIdCharacterConditionEnable,Id:one,At:start+1,AtMs:(start+1)*1000+250},CCId:999,MetaData:"SBBV:f:100;SBBDDR:f:0.55;"},
		hp(one,1,450,-12,1200), hp(one,2,0,0,1200),
		&eventCharacterConditionDisable{eventBase:base(eventIdCharacterConditionDisable,one,2),CCId:999},
		&eventEntityDisappear{eventBase:base(eventIdEntityDisappear,one,3)},
		&eventEntityAppear{eventBase:base(eventIdEntityAppear,one,5),Name:"Fixture One",RaceId:8001,CurrentHP:1200,MaxHP:1200,Conditions:[]EventConditionData{}},
		&eventPlayerHealthBaseline{eventBase:base(eventIdPlayerHealthBaseline,two,6),CurrentHP:350,MaxHP:500,VeilActive:&active,VeilMetadata:&shield},
		hit(two,8),
	}
	file := filepath.Join(t.TempDir(),"health.ndjson")
	f, err := os.Create(file)
	if err != nil { t.Fatal(err) }
	enc := json.NewEncoder(f)
	for _, record := range records { if err := enc.Encode(record); err != nil { f.Close(); t.Fatal(err) } }
	if err=f.Close(); err!=nil { t.Fatal(err) }
	summary, err := GenerateSummaryFromFile(file)
	if err!=nil { t.Fatal(err) }
	if summary.TotalDamage!=200 { t.Fatalf("damage changed: %v",summary.TotalDamage) }
	h := summary.Players[one].HealthHistory
	if h==nil || len(h.HP)!=6 || len(h.Overshield)!=5 { t.Fatalf("missing or duplicated evidence: %+v", h) }
	if h.HP[2].CurrentHP==nil || *h.HP[2].CurrentHP!=-12 || *h.HP[2].MaxHP!=1200 || h.HP[2].AtMs!=(start+1)*1000+450 { t.Fatalf("negative HP/max or precise time lost: %+v",h.HP[2]) }
	if h.HP[3].CurrentHP==nil || *h.HP[3].CurrentHP!=0 || h.HP[4].CurrentHP!=nil {t.Fatal("zero HP conflated with unavailable")}
	if h.Overshield[0].AttackerID!="90071992547409933" || *h.Overshield[1].Capacity!=100 || *h.Overshield[2].Capacity!=0 || h.Overshield[3].Capacity!=nil { t.Fatalf("shield changes lost: %+v",h.Overshield) }
	remote := summary.Players[two].HealthHistory
	if remote==nil || len(remote.HP)!=2 || remote.HP[1].Source!="combat-baseline" || *remote.HP[1].CurrentHP!=350 {t.Fatalf("missing remote health baseline: %+v", remote)}
	if dir:=os.Getenv("MIDIR_BUNDLE_FIXTURES"); dir!="" {
		if err:=os.MkdirAll(dir,0755); err!=nil { t.Fatal(err) }
		data,err:=json.Marshal(summary); if err!=nil { t.Fatal(err) }
		if err=os.WriteFile(filepath.Join(dir,"player-health-summary.json"),data,0600); err!=nil { t.Fatal(err) }
	}
}

func TestPlayerHealthMissingAndShieldMetadata(t *testing.T) {
	histories := map[string]*PlayerHealthHistory{}
	base := eventBase{EventId:eventIdEntityHPUpdate,Id:"42",At:100}
	collectPlayerHealth(histories,base,[]byte(`{"maxHp":1000}`))
	base.EventId=eventIdCharacterConditionEnable
	collectPlayerHealth(histories,base,[]byte(`{"CCId":999,"MetaData":"SBBV:f:NaN;SBBDDR:f:0.5;"}`))
	h:=histories["42"]
	if h.HP[0].CurrentHP!=nil || h.HP[0].MaxHP!=nil { t.Fatal("absent HP fabricated") }
	if h.Overshield[0].Capacity!=nil || h.Overshield[0].DamageReduction==nil || *h.Overshield[0].DamageReduction!=0.5 { t.Fatal("invalid capacity fabricated") }
}
