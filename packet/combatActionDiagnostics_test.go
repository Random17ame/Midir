package packet

import (
	"bytes"
	"encoding/binary"
	"io"
	"testing"
	"time"
)

func TestMalformedShortFrameWaits(t *testing.T){
	// Header states a 12-byte short frame; only 8 arrived.
	b:=[]byte{1,12,0,0,0,1,0xAA,0xBB}
	buf:=bytes.NewBuffer(b)
	if p,err:=ParseGamePacket(buf,time.Now());p!=nil || err!=io.EOF || buf.Len()!=len(b){t.Fatalf("partial frame: %v %v",p,err)}
	buf.Write([]byte{1,2,3,4})
	if p,err:=ParseGamePacket(buf,time.Now());err!=nil || p==nil || buf.Len()!=0{t.Fatalf("complete frame: %v %v",p,err)}
}

func TestMalformedCombatFieldReportsActualType(t *testing.T){
	msg:=Message{NewMessageElemInt(1),NewMessageElemLong(2),NewMessageElemByte(1),NewMessageElemShort(0),NewMessageElemShort(1),NewMessageElemShort(0),NewMessageElemInt(0)}
	if _,err:=parseCombatActionPacket(2,msg);err==nil{t.Fatal("accepted changed field type")}
}

func TestObservedNestedErrorDoesNotChangeResult(t *testing.T){
	var buf bytes.Buffer
	binary.Write(&buf,binary.BigEndian,uint32(0x7925))
	binary.Write(&buf,binary.BigEndian,uint64(3))
	buf.WriteByte(0)
	msg:=Message{NewMessageElemInt(1),NewMessageElemLong(2),NewMessageElemByte(1),NewMessageElemShort(0),NewMessageElemShort(1),NewMessageElemShort(0),NewMessageElemInt(0)}
	buf.Write(msg.Bytes())
	p:=&GamePacket{Op:0x7926,Msg:Message{NewMessageElemInt(1),NewMessageElemInt(0),NewMessageElemByte(1),NewMessageElemByte(0),NewMessageElemByte(0),NewMessageElemByte(0),NewMessageElemInt(1),NewMessageElemInt(0),NewMessageElemBin(buf.Bytes())}}
	called:=false
	got,err:=ParseCombatActionPackPacketObserved(p,func(i int,op uint32,id uint64,msg Message,stage string,err error){
		called=true
		if i!=0 || op!=0x7925 || id!=3 || stage!="nested_action_error" || err==nil || len(msg)!=7{t.Fatalf("unexpected observation %d %x %d %s %v",i,op,id,stage,err)}
	})
	if err!=nil || got==nil || len(got.SubPackets)!=0 || !called{t.Fatalf("unexpected result %v %v %t",got,err,called)}
}
