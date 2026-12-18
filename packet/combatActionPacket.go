package packet

import (
	"bytes"
	"crypto/aes"
	"crypto/cipher"
	"encoding/binary"
	"fmt"
	"math"
)

// Combat action pack formats. The nested action opcode for V2 is 0x7924.
const (
	CombatActionPackLegacy = 0x7926
	CombatActionPackV2     = 0x7936
	combatActionV2Nested   = 0x7924
)

type CombatActionPackPacket struct {
	Id                 uint64 // packet target id
	CombatActionId     uint32
	PrevCombatActionId uint32
	Hit                bool
	Type               uint8
	Unk1               uint8
	Flag               uint8

	SubPackets []*CombatActionPacket
}

type CombatActionPacket struct {
	Id             uint64 // packet target id
	CombatActionId uint32
	EntityId       uint64
	Type           CombatActionType
	Stun           uint16
	SkillId        uint16
	SubSkillId     uint16 // ?
	Unk1           uint16 // ?
	Attacker       *CombatActionPacketAttackerInfo
	Hit            *CombatActionPacketHitInfo
}

type CombatActionPacketAttackerInfo struct {
	TargetId            uint64
	Options             CombatActionAttackerOptions
	UsedWeaponSet       uint8
	WeaponParameterType uint8
	Unk1                uint32
	PosX                uint32
	PosY                uint32
}

type CombatActionPacketHitInfo struct {
	Options    CombatActionHitOptions
	Damage     float32
	Wound      float32
	ManaDamage uint32
	AttackerId uint64
}

type CombatActionType uint8

const (
	CombatActionTypeNone     = 0x00
	CombatActionTypeTakeHit  = 0x01 // 뚜둘겨 맞음
	CombatActionTypeAttacker = 0x02 // 공격했음 or 디펜스 or 카운터어택
	// CombatActionTypeUnknown = 0x04
	CombatActionTypeSkillActive          = 0x10
	CombatActionTypeSkillSuccess         = 0x20
	CombatActionTypeSkillPlayerCharacter = 0x40
)

type CombatActionAttackerOptions uint32

const (
	CombatActionAttackerOptionsUseEffect = 0x400
)

type CombatActionHitOptions uint32

const (
	CombatActionHitOptionsCritical = 0x01
	CombatActionHitOptionsMultiHit = 0x200_0000
)

// ObserveCombatSubpacket receives the precise nested parser outcome, even when
// a malformed subpacket is skipped and the enclosing pack succeeds.
type ObserveCombatSubpacket func(index int, op uint32, id uint64, msg Message, stage string, err error)

func ParseCombatActionPackPacket(p *GamePacket) (*CombatActionPackPacket, error) {
	return ParseCombatActionPackPacketObserved(p, nil)
}
func ParseCombatActionPackPacketObserved(p *GamePacket, observe ObserveCombatSubpacket) (*CombatActionPackPacket, error) {
	msg := p.Msg
	modern := p.Op == CombatActionPackV2

	if len(msg) < 6 {
		return nil, fmt.Errorf("ParseCombatActionPacket: packet too short: %d", len(msg))
	}

	if msg[0].Type() != MessageElemTypeInt {
		return nil, fmt.Errorf("ParseCombatActionPacket: id has unexpected type %v", msg[0].Type())
	}
	if msg[1].Type() != MessageElemTypeInt {
		return nil, fmt.Errorf("ParseCombatActionPacket: prevId has unexpected type %v", msg[1].Type())
	}
	if msg[2].Type() != MessageElemTypeByte {
		return nil, fmt.Errorf("ParseCombatActionPacket: hit has unexpected type %v", msg[2].Type())
	}
	if msg[3].Type() != MessageElemTypeByte {
		return nil, fmt.Errorf("ParseCombatActionPacket: ttype has unexpected type %v", msg[3].Type())
	}
	if msg[4].Type() != MessageElemTypeByte {
		return nil, fmt.Errorf("ParseCombatActionPacket: unk1 has unexpected type %v", msg[4].Type())
	}
	if msg[5].Type() != MessageElemTypeByte {
		return nil, fmt.Errorf("ParseCombatActionPacket: flag has unexpected type %v", msg[5].Type())
	}

	actionPackId := msg[0].Data().(uint32)
	actionPackPrevId := msg[1].Data().(uint32)
	hit := msg[2].Data().(uint8) != 0
	ttype := msg[3].Data().(uint8)
	unk1 := msg[4].Data().(uint8)
	flag := msg[5].Data().(uint8)

	msg = msg[6:]

	// 공격이 막혔을 때?
	if (flag & 0x1) != 0 {
		if len(msg) < 3 {
			return nil, fmt.Errorf("ParseCombatActionPacket: shield block data too short: %d", len(msg))
		}
		if msg[0].Type() != MessageElemTypeInt {
			return nil, fmt.Errorf("ParseCombatActionPacket: blockedByShieldPosX has unexpected type %v", msg[0].Type())
		}
		if msg[1].Type() != MessageElemTypeInt {
			return nil, fmt.Errorf("ParseCombatActionPacket: blockedByShieldPosY has unexpected type %v", msg[1].Type())
		}
		if msg[2].Type() != MessageElemTypeLong {
			return nil, fmt.Errorf("ParseCombatActionPacket: shieldCasterId has unexpected type %v", msg[2].Type())
		}

		msg = msg[3:]
	}

	if len(msg) < 1 {
		return nil, fmt.Errorf("ParseCombatActionPacket: missing subPacketCount")
	}
	if msg[0].Type() != MessageElemTypeInt {
		return nil, fmt.Errorf("ParseCombatActionPacket: subPacketCount has unexpected type %v", msg[0].Type())
	}

	subPacketCount := msg[0].Data().(uint32)
	msg = msg[1:]

	// logger.Printf("packet op %x id %x", p.Op, p.Id)
	// logger.Println("id", id, "prevId", prevId, "hit", hit, "ttype", ttype, "unk1", unk1, "flag", flag, "packetCount", subPacketCount)

	v := &CombatActionPackPacket{
		Id:                 p.Id,
		CombatActionId:     actionPackId,
		PrevCombatActionId: actionPackPrevId,
		Hit:                hit,
		Type:               ttype,
		Unk1:               unk1,
		Flag:               flag,
	}

	for i := 0; i < int(subPacketCount); i++ {
		if len(msg) < 2 {
			return nil, fmt.Errorf("ParseCombatActionPacket: subPacket %d/%d data too short: %d", i+1, subPacketCount, len(msg))
		}
		if msg[1].Type() != MessageElemTypeBin {
			err := fmt.Errorf("ParseCombatActionPacket: subPacket has unexpected type %v", msg[1].Type())
			return nil, err
		}

		subPacketBuf := msg[1].Data().([]byte)
		if modern && (msg[0].Type() != MessageElemTypeInt || msg[0].Data().(uint32) != uint32(len(subPacketBuf))) {
			err := fmt.Errorf("combat action %d: invalid nested length", i)
			if observe != nil {
				observe(i, 0, 0, nil, "nested_message_error", err)
			}
			return nil, err
		}
		msg = msg[2:]

		op, id, subMsg, err := GamePacketBodyReader(bytes.NewReader(subPacketBuf))
		if err == nil && modern && op != combatActionV2Nested {
			err = fmt.Errorf("unexpected nested action opcode %#x", op)
		}
		if err != nil {
			if observe != nil {
				observe(i, op, id, subMsg, "nested_message_error", err)
			}
			if modern {
				return nil, fmt.Errorf("combat action %d: %w", i, err)
			}
			continue
		}

		subPacket, err := parseCombatActionPacketFormat(id, subMsg, modern)
		if err != nil {
			if observe != nil {
				observe(i, op, id, subMsg, "nested_action_error", err)
			}
			// V2 is atomic: a malformed action must not be mistaken for a
			// valid partial pack or retried using the legacy interpretation.
			if modern {
				return nil, fmt.Errorf("combat action %d: %w", i, err)
			}
			continue
		}

		if observe != nil {
			observe(i, op, id, subMsg, "nested_action_ok", nil)
		}
		v.SubPackets = append(v.SubPackets, subPacket)
	}

	return v, nil
}

func parseCombatActionPacket(id uint64, msg Message) (*CombatActionPacket, error) {
	return parseCombatActionPacketFormat(id, msg, false)
}

func parseCombatActionPacketFormat(id uint64, msg Message, modern bool) (*CombatActionPacket, error) {

	if len(msg) < 7 {
		return nil, fmt.Errorf("parseCombatActionPacket: packet too short: %d", len(msg))
	}

	if msg[0].Type() != MessageElemTypeInt {
		return nil, fmt.Errorf("parseCombatActionPacket: combatActionId has unexpected type %v", msg[0].Type())
	}
	if msg[1].Type() != MessageElemTypeLong {
		return nil, fmt.Errorf("parseCombatActionPacket: entityId has unexpected type %v", msg[1].Type())
	}
	if msg[2].Type() != MessageElemTypeByte {
		return nil, fmt.Errorf("parseCombatActionPacket: type has unexpected type %v", msg[2].Type())
	}
	if msg[3].Type() != MessageElemTypeShort {
		return nil, fmt.Errorf("parseCombatActionPacket: stun has unexpected type %v", msg[3].Type())
	}
	if msg[4].Type() != MessageElemTypeShort {
		return nil, fmt.Errorf("parseCombatActionPacket: skillId has unexpected type %v", msg[4].Type())
	}
	if msg[5].Type() != MessageElemTypeShort {
		return nil, fmt.Errorf("parseCombatActionPacket: subSkillId has unexpected type %v", msg[5].Type())
	}
	if msg[6].Type() != MessageElemTypeShort {
		return nil, fmt.Errorf("parseCombatActionPacket: unk1 has unexpected type %v", msg[6].Type())
	}

	combatActionId := msg[0].Data().(uint32)
	entityId := msg[1].Data().(uint64)
	ttype := CombatActionType(msg[2].Data().(uint8))
	stun := msg[3].Data().(uint16)
	skillId := msg[4].Data().(uint16)
	subSkillId := msg[5].Data().(uint16)
	unk1 := msg[6].Data().(uint16)

	v := &CombatActionPacket{
		Id:             id,
		CombatActionId: combatActionId,
		EntityId:       entityId,
		Type:           ttype,
		Stun:           stun,
		SkillId:        skillId,
		SubSkillId:     subSkillId,
		Unk1:           unk1,
	}

	msg = msg[7:]

	if (ttype & CombatActionTypeAttacker) != 0 {
		if len(msg) < 7 {
			return nil, fmt.Errorf("parseCombatActionPacket: attacker has too few elements")
		}
		if msg[0].Type() != MessageElemTypeLong {
			return nil, fmt.Errorf("parseCombatActionPacket: attacker targetId has unexpected type %v", msg[0].Type())
		}
		if msg[1].Type() != MessageElemTypeInt {
			return nil, fmt.Errorf("parseCombatActionPacket: attacker options has unexpected type %v", msg[1].Type())
		}
		if msg[2].Type() != MessageElemTypeByte {
			return nil, fmt.Errorf("parseCombatActionPacket: attacker usedWeaponSet has unexpected type %v", msg[2].Type())
		}
		if msg[3].Type() != MessageElemTypeByte {
			return nil, fmt.Errorf("parseCombatActionPacket: attacker weaponParameterType has unexpected type %v", msg[3].Type())
		}
		if msg[4].Type() != MessageElemTypeInt {
			return nil, fmt.Errorf("parseCombatActionPacket: attacker unk1 has unexpected type %v", msg[4].Type())
		}
		if msg[5].Type() != MessageElemTypeInt {
			return nil, fmt.Errorf("parseCombatActionPacket: attacker posX has unexpected type %v", msg[5].Type())
		}
		if msg[6].Type() != MessageElemTypeInt {
			return nil, fmt.Errorf("parseCombatActionPacket: attacker posY has unexpected type %v", msg[6].Type())
		}

		targetId := msg[0].Data().(uint64)
		options := CombatActionAttackerOptions(msg[1].Data().(uint32))
		usedWeaponSet := msg[2].Data().(uint8)
		weaponParameterType := msg[3].Data().(uint8)
		unk1 := msg[4].Data().(uint32)
		posX := msg[5].Data().(uint32)
		posY := msg[6].Data().(uint32)

		v.Attacker = &CombatActionPacketAttackerInfo{
			TargetId:            targetId,
			Options:             options,
			UsedWeaponSet:       usedWeaponSet,
			WeaponParameterType: weaponParameterType,
			Unk1:                unk1,
			PosX:                posX,
			PosY:                posY,
		}

		msg = msg[7:]

		// The new format also uses option 0x8 for the optional Long.
		if (options&CombatActionAttackerOptionsUseEffect != 0 || modern && options&8 != 0) && len(msg) > 0 && msg[0].Type() == MessageElemTypeLong {
			msg = msg[1:]
		}
	}

	if (ttype & CombatActionTypeTakeHit) != 0 {
		if modern {
			if !hasCombatFields(msg, MessageElemTypeInt) {
				return nil, fmt.Errorf("missing hit options")
			}
			v.Hit = &CombatActionPacketHitInfo{Options: CombatActionHitOptions(msg[0].Data().(uint32))}
			if err := v.Hit.readModernHit(msg[1:]); err != nil {
				return nil, err
			}
			return v, nil
		}
		// Retain the legacy layout and permissive optional-tail behavior.
		if len(msg) < 4 {
			return nil, fmt.Errorf("parseCombatActionPacket: hit has too few elements")
		}
		if msg[0].Type() != MessageElemTypeInt {
			return nil, fmt.Errorf("parseCombatActionPacket: hit options has unexpected type %v", msg[0].Type())
		}
		if msg[1].Type() != MessageElemTypeFloat {
			return nil, fmt.Errorf("parseCombatActionPacket: hit damage has unexpected type %v", msg[1].Type())
		}
		if msg[2].Type() != MessageElemTypeFloat {
			return nil, fmt.Errorf("parseCombatActionPacket: hit wound has unexpected type %v", msg[2].Type())
		}
		if msg[3].Type() != MessageElemTypeInt {
			return nil, fmt.Errorf("parseCombatActionPacket: hit manaDamage has unexpected type %v", msg[3].Type())
		}

		options := CombatActionHitOptions(msg[0].Data().(uint32))
		damage := msg[1].Data().(float32)
		wound := msg[2].Data().(float32)
		manaDamage := msg[3].Data().(uint32)

		v.Hit = &CombatActionPacketHitInfo{
			Options:    options,
			Damage:     damage,
			Wound:      wound,
			ManaDamage: manaDamage,
		}

		msg = msg[4:]

		if len(msg) >= 2 {
			// unk1, unk2
			msg = msg[2:]
		}

		if len(msg) >= 2 {
			// x dist, y dist
			msg = msg[2:]
		}

		if (options&CombatActionHitOptionsMultiHit) != 0 && len(msg) >= 4 {
			// hit count, unk2, unk3, unk4
			msg = msg[4:]
		}

		if len(msg) >= 5 {
			// effect flags, delay, attacker id, unk3, attacker id
			if msg[2].Type() == MessageElemTypeLong {
				v.Hit.AttackerId = msg[2].Data().(uint64)
			} else if msg[4].Type() == MessageElemTypeLong {
				v.Hit.AttackerId = msg[4].Data().(uint64)
			}
			msg = msg[5:]
		}

		_ = msg
	}

	/*
		if len(msg) > 0 {
			logger.Println("ttype ", ttype)
			if v.Attacker != nil {
				logger.Println("attacker options", v.Attacker.Options)
			}
			if v.Hit != nil {
				logger.Println("hit options", v.Hit.Options)
			}
			for i, msg := range msg {
				logger.Println("* msg", i, msg.Type(), msg.String())
			}
		}
	*/

	return v, nil
}

// V2 hit layout adapted from Root50199/Midir commit
// 7d5a8e73e9c848f520939d9f4485980a2451cff6 (MIT; see LICENSE).
// Keep the selector and encrypted fields internal to the wire decoder; only
// normalized, validated values reach the existing damage and evidence model.
func hasCombatFields(m Message, types ...MessageElemType) bool {
	if len(m) < len(types) {
		return false
	}
	for i, typ := range types {
		if m[i].Type() != typ {
			return false
		}
	}
	return true
}

func validCombatAmount(e IMessageElem) bool {
	if f, ok := e.(*MessageElemFloat); ok && f.nonfiniteWireValue {
		return false
	}
	v := float64(e.Data().(float32))
	return !math.IsNaN(v) && !math.IsInf(v, 0)
}

func (h *CombatActionPacketHitInfo) readModernHit(m Message) error {
	const (
		b = MessageElemTypeByte
		f = MessageElemTypeFloat
		i = MessageElemTypeInt
		l = MessageElemTypeLong
	)
	if !hasCombatFields(m, b) {
		return fmt.Errorf("missing damage selector")
	}
	selector := m[0].Data().(uint8)
	m = m[1:]
	switch selector {
	case 0:
		if !hasCombatFields(m, f, f, i) {
			return fmt.Errorf("invalid clear damage fields")
		}
		h.Damage = m[0].Data().(float32)
		h.Wound = m[1].Data().(float32)
		h.ManaDamage = m[2].Data().(uint32)
		// Preserve legacy signed plaintext amounts (including healing) but
		// prevent NaN/Inf from poisoning damage totals or JSON serialization.
		if !validCombatAmount(m[0]) || !validCombatAmount(m[1]) {
			return fmt.Errorf("nonfinite clear damage fields")
		}
		m = m[3:]
	case 1:
		if !hasCombatFields(m, i, MessageElemTypeBin) || m[0].Data().(uint32) != 32 {
			return fmt.Errorf("invalid encrypted damage header")
		}
		if err := h.decodeModernAmounts(m[1].Data().([]byte)); err != nil {
			return err
		}
		m = m[2:]
	default:
		return fmt.Errorf("unknown damage selector %d", selector)
	}
	// Validate and consume the knockback fields, optional extra position
	// metadata, and multi-hit metadata before reading the source identifier.
	if !hasCombatFields(m, i, f, f) {
		return fmt.Errorf("missing knockback fields")
	}
	m = m[3:]
	if hasCombatFields(m, f, f, i) {
		m = m[3:]
	}
	if h.Options&CombatActionHitOptionsMultiHit != 0 {
		if !hasCombatFields(m, i, i, i, i) {
			return fmt.Errorf("invalid multi-hit fields")
		}
		m = m[4:]
	}
	if !hasCombatFields(m, b, i, l, i, l, b) {
		return fmt.Errorf("invalid hit effect fields")
	}
	// The first Long is the primary source. The second Long is not a
	// separately verified source; do not manufacture a second hit.
	h.AttackerId = m[2].Data().(uint64)
	return nil
}

func (h *CombatActionPacketHitInfo) decodeModernAmounts(data []byte) error {
	if len(data) != 32 {
		return fmt.Errorf("invalid damage block length")
	}
	const key = "D4E2A7B93F1C6D0E8A5B2C4F7E9A1B3C"
	iv := [aes.BlockSize]byte{0xb8, 0x0c, 0xe7, 0x5f, 0x2c, 0xd2, 0x08, 0xa3, 0x4d, 0xc2, 0x38, 0x77, 0xc9, 0x21, 0x8e, 0x3c}
	block, err := aes.NewCipher([]byte(key))
	if err != nil {
		return err
	}
	// The 32 ASCII bytes are the AES-256 key (not a hex-decoded key).
	// Each target starts a fresh chain; the last 20 plaintext bytes are reserved.
	var plain [32]byte
	cipher.NewCBCDecrypter(block, iv[:]).CryptBlocks(plain[:], data)
	damage := math.Float32frombits(binary.LittleEndian.Uint32(plain[:4]))
	wound := math.Float32frombits(binary.LittleEndian.Uint32(plain[4:8]))
	if [20]byte(plain[12:]) != [20]byte{} ||
		!(damage >= 0 && damage <= math.MaxFloat32 && wound >= 0 && wound <= math.MaxFloat32) {
		return fmt.Errorf("invalid damage payload")
	}
	h.Damage, h.Wound, h.ManaDamage = damage, wound, binary.LittleEndian.Uint32(plain[8:12])
	return nil
}
