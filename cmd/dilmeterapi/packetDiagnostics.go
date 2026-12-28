package main

import (
	"fmt"

	"github.com/Marcentus/Midir/internal/packetdiag"
	"github.com/Marcentus/Midir/packet"
)

func diagnosticCaptureMetadata() (map[string]any,error) {
	captureMu.Lock()
	defer captureMu.Unlock()
	if !isCaptureRunning {return nil,fmt.Errorf("start regular packet capture first")}
	return map[string]any{"exitlag":activeExitlag,"mudfish":activeMudfish,"promiscuous":activePromiscuous,"filter":activeCaptureFilter},nil
}

func diagCombat(p *packet.GamePacket,stage string, fields func()map[string]any) {
	packetdiag.Live.Record(stage,func()map[string]any{
		v:=fields()
		v["key"]=p.PacketDedupeKey
		v["at"]=p.At
		v["opcode"]=fmt.Sprintf("0x%X",p.Op)
		return v
	})
}
func diagParseCombat(p *packet.GamePacket) (*packet.CombatActionPackPacket,error) {
	if !packetdiag.Live.Enabled() {return packet.ParseCombatActionPackPacket(p)}
	pack,err:=packet.ParseCombatActionPackPacketObserved(p,func(index int,op uint32,id uint64,msg packet.Message,stage string,err error){
		diagCombat(p,stage,func()map[string]any{
			types:=make([]int,0,len(msg))
			for _,el:=range msg {types=append(types,int(el.Type()))}
			v:=map[string]any{"index":index,"nested_opcode":fmt.Sprintf("0x%X",op),"nested_id":fmt.Sprintf("%d",id),"types":types}
			if err!=nil {v["error"]=err.Error()}
			return v
		})
	})
	if err!=nil {
		diagCombat(p,"combat_pack_error",func()map[string]any{return map[string]any{"error":err.Error()}})
	} else {
		diagCombat(p,"combat_pack_ok",func()map[string]any{return map[string]any{"subpackets":len(pack.SubPackets),"action_id":pack.CombatActionId,"flag":pack.Flag}})
	}
	return pack,err
}
