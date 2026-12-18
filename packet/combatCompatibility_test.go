package packet

import (
	"bytes"
	"encoding/binary"
	"encoding/hex"
	"math"
	"testing"
)

const syntheticCipher = "c90f5c2004d0b1fc15e46cb585179a1dbd92a554f29ff1bfa1914b38348157fc"

func combatTestBinary(t *testing.T, h string) IMessageElem {
	t.Helper()
	b, err := hex.DecodeString(h)
	if err != nil {
		t.Fatal(err)
	}
	return NewMessageElemBin(b)
}

func combatTestAction(entity uint64, typ uint8, skill uint16, tail Message) Message {
	return append(Message{NewMessageElemInt(17), NewMessageElemLong(entity), NewMessageElemByte(typ), NewMessageElemShort(9), NewMessageElemShort(skill), NewMessageElemShort(2), NewMessageElemShort(0)}, tail...)
}

func combatTestPack(t *testing.T, op, nested uint32, actions ...Message) *GamePacket {
	t.Helper()
	m := Message{NewMessageElemInt(17), NewMessageElemInt(16), NewMessageElemByte(1), NewMessageElemByte(0), NewMessageElemByte(0), NewMessageElemByte(0), NewMessageElemInt(uint32(len(actions)))}
	for _, action := range actions {
		var b bytes.Buffer
		if err := binary.Write(&b, binary.BigEndian, nested); err != nil {
			t.Fatal(err)
		}
		if err := binary.Write(&b, binary.BigEndian, uint64(999)); err != nil {
			t.Fatal(err)
		}
		b.WriteByte(0)
		b.Write(action.Bytes())
		m = append(m, NewMessageElemInt(uint32(b.Len())), NewMessageElemBin(b.Bytes()))
	}
	return &GamePacket{Op: op, Id: 101, Msg: m}
}

func combatTestHit(t *testing.T, modern, encrypted, extra, multi bool) Message {
	b, f, i, l := NewMessageElemByte, NewMessageElemFloat, NewMessageElemInt, NewMessageElemLong
	options := uint32(CombatActionHitOptionsCritical)
	if multi {
		options |= CombatActionHitOptionsMultiHit
	}
	m := Message{i(options)}
	if modern {
		if encrypted {
			m = append(m, b(1), i(32), combatTestBinary(t, syntheticCipher))
		} else {
			m = append(m, b(0), f(321.5), f(11.25), i(7))
		}
		m = append(m, i(0), f(1), f(2))
		if extra {
			m = append(m, f(3), f(4), i(5))
		}
	} else {
		m = append(m, f(321.5), f(11.25), i(7), i(0), i(0), f(1), f(2))
	}
	if multi {
		m = append(m, i(2), i(0), i(0), i(0))
	}
	return append(m, b(0), i(1), l(101), i(0), l(888), b(0))
}

func TestCombatCompatibility(t *testing.T) {
	b, i, l := NewMessageElemByte, NewMessageElemInt, NewMessageElemLong
	for _, tc := range []struct {
		name                    string
		op, nested              uint32
		encrypted, extra, multi bool
	}{
		{"legacy", CombatActionPackLegacy, 0x7925, false, false, true},
		{"modern-clear", CombatActionPackV2, combatActionV2Nested, false, true, true},
		{"modern-encrypted", CombatActionPackV2, combatActionV2Nested, true, false, false},
		{"modern-encrypted-extra", CombatActionPackV2, combatActionV2Nested, true, true, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			modern := tc.op == CombatActionPackV2
			attacker := Message{l(202), i(0), b(1), b(2), i(0), i(10), i(20)}
			if modern {
				attacker[1] = i(8)
				attacker = append(attacker, l(777))
			}
			hit := combatTestHit(t, modern, tc.encrypted, tc.extra, tc.multi)
			p := combatTestPack(t, tc.op, tc.nested,
				combatTestAction(101, CombatActionTypeAttacker, 58100, attacker),
				combatTestAction(202, CombatActionTypeTakeHit, 58100, hit),
				combatTestAction(303, CombatActionTypeTakeHit, 58100, hit))
			got, err := ParseCombatActionPackPacket(p)
			if err != nil {
				t.Fatal(err)
			}
			if got.Id != 101 || got.CombatActionId != 17 || len(got.SubPackets) != 3 {
				t.Fatalf("pack %+v", got)
			}
			a := got.SubPackets[0]
			if a.EntityId != 101 || a.SkillId != 58100 || a.Stun != 9 || a.SubSkillId != 2 || a.Attacker.TargetId != 202 || a.Attacker.PosY != 20 || a.Hit != nil {
				t.Fatalf("attacker %+v", a)
			}
			for n, h := range got.SubPackets[1:] {
				if h.EntityId != uint64(202+n*101) || h.SkillId != 58100 || h.Hit.AttackerId != 101 || h.Hit.Damage != 321.5 || h.Hit.Wound != 11.25 || h.Hit.ManaDamage != 7 || h.Hit.Options&CombatActionHitOptionsCritical == 0 {
					t.Fatalf("target %d: %+v %+v", n, h, h.Hit)
				}
			}
		})
	}
}

func TestModernCombatRejection(t *testing.T) {
	b, f, i, l := NewMessageElemByte, NewMessageElemFloat, NewMessageElemInt, NewMessageElemLong
	tail := combatTestHit(t, true, true, true, true)
	attack := combatTestAction(101, CombatActionTypeAttacker, 58100, Message{l(202), i(0), b(1), b(0), i(0), i(0), i(0)})
	// A malformed second action must reject the entire V2 pack even if
	// a valid attacker action came first. Observe errors without leaking bytes.
	reject := func(t *testing.T, p *GamePacket) {
		t.Helper()
		seenError := false
		got, err := ParseCombatActionPackPacketObserved(p, func(_ int, _ uint32, _ uint64, _ Message, _ string, e error) { seenError = seenError || e != nil })
		if err == nil || got != nil || !seenError {
			t.Fatalf("accepted invalid packet: %v %v observed=%v", got, err, seenError)
		}
	}
	for n := 0; n < len(tail); n++ {
		reject(t, combatTestPack(t, CombatActionPackV2, combatActionV2Nested, attack, combatTestAction(202, CombatActionTypeTakeHit, 58100, tail[:n])))
	}
	for _, tc := range []struct {
		name   string
		fields Message
	}{
		{"unknown selector", Message{i(1), b(2)}},
		{"encrypted header", Message{i(1), b(1), i(31), tail[3]}},
		{"encrypted length", Message{i(1), b(1), i(32), NewMessageElemBin(make([]byte, 31))}},
		{"corrupt ciphertext", Message{i(1), b(1), i(32), NewMessageElemBin(make([]byte, 32))}},
		{"reserved not zero", Message{i(1), b(1), i(32), combatTestBinary(t, "933c2f5d003abf472fc3b060e7ef923f9c158194370911f01c4a455f0694ea6d")}},
		{"encrypted NaN", Message{i(1), b(1), i(32), combatTestBinary(t, "96701f04d49efce39b986037ef30e28961ddcadab56a89b221217728b84556ec")}},
		{"plaintext NaN", Message{i(1), b(0), f(float32(math.NaN())), f(0), i(0)}},
		{"plaintext Inf", Message{i(1), b(0), f(1), f(float32(math.Inf(1))), i(0)}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			bad := append(tc.fields, combatTestHit(t, true, true, false, false)[4:]...)
			reject(t, combatTestPack(t, CombatActionPackV2, combatActionV2Nested, attack, combatTestAction(202, CombatActionTypeTakeHit, 58100, bad)))
		})
	}
	p := combatTestPack(t, CombatActionPackV2, combatActionV2Nested, attack)
	p.Msg[7] = i(0)
	reject(t, p)
	reject(t, combatTestPack(t, CombatActionPackV2, 0x7925, attack))
	// No legacy fallback even if the nested fields are valid legacy fields.
	reject(t, combatTestPack(t, CombatActionPackV2, combatActionV2Nested, attack, combatTestAction(202, CombatActionTypeTakeHit, 58100, combatTestHit(t, false, false, false, false))))
}
