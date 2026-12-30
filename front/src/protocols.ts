// protocols.ts

export interface SkillStats {
  id: number;
  count: number;
  critCount: number;
  totalDamage: number;
  overshieldProvided?: number;
  totalDamageCrit: number;
  totalDamageNonCrit: number;
  maxDamage: number;
  maxDamageCrit: number;
  maxDamageNonCrit: number;
  uses?: number; // New field
}

// NEW: Interface for condition statistics
export interface ConditionMetaStats {
  metaData: string;
  uptime: number;
  duration: number;
  attackers: number[];
}

// NEW: Interface for condition intervals
export interface ConditionInterval {
  /** Exact raw uint64 source identity, when available. */
  attackerEntityId?: string;
  start: number;
  end: number;
  metaData: string;
  attackerId: number;
}

export interface ConditionStats {
  id: number;
  uptime: number;
  duration: number;
  intervals?: ConditionInterval[];
  metaBreakdown?: ConditionMetaStats[];
}

export interface DamageBreakdown {
  totalDamage: number;
  hitCount: number;
  critCount: number;
  dps: number;
  critRate: number;
  overshieldProvided?: number;
  startTime?: number;
  endTime?: number;
  skills: { [skillId: number]: SkillStats };
  conditions?: { [id: number]: ConditionStats };
}

// Observed 0x6988 uses, distinct from damage-hit groups in `skillUses`.
export interface SkillActivation {
  atMs: number; // Absolute Unix milliseconds
  skillId: number;
  targetId?: string;
}

// Packet-level damage hits used by the portable Skill Use Timeline.
export interface PreciseDamageEvent {
  petEntityId?: string;
  petOwnerId?: string;
  petEntityName?: string;
  atMs: number;
  skillId: number;
  targetId: string;
  damage: number;
  critical?: boolean;
  delayed?: boolean;
  petRaceId?: number;
  petName?: string;
}

export interface SkillObservation {
  atMs: number;
  opcode: number;
  skillId?: number;
  subtype?: number;
  actionType?: number;
  actorVerified?: boolean;
  fields?: string[];
  fieldTypes?: number[];
}

export interface PlayerHPObservation {
  at: number;
  atMs?: number;
  currentHp: number | null;
  maxHp: number | null;
  source: string;
}

export interface PlayerShieldObservation {
  at: number;
  atMs?: number;
  active: boolean | null;
  capacity: number | null;
  damageReduction: number | null;
  source: string;
  attackerId?: string;
}

export interface PlayerHealthHistory {
  hp?: PlayerHPObservation[] | null;
  overshield?: PlayerShieldObservation[] | null;
}

export interface PlayerStats {
  healthHistory?: PlayerHealthHistory;

  id: string;
  name: string;
  talentIcon?: string;
  talentName?: string;
  talentColor?: string;
  missingAppearPacket: boolean; // NEW: Cache warning flag
  overallStats: DamageBreakdown;
  overallHealing: DamageBreakdown;
  veilCurrent?: number;
  veilPeak?: number;
  veilDmr?: number;
  veilPeakDmr?: number;
  healingByTarget: { [targetID: string]: DamageBreakdown};
  damageByTarget: { [targetId: string]: DamageBreakdown };
  skillUses?: any[];
  skillActivations?: SkillActivation[];
  skillObservations?: SkillObservation[];
  damageEvents?: PreciseDamageEvent[];
  deaths?: number[];
  revives?: number[];
}

// --- START: NEW INTERFACES FOR DAMAGE TAKEN ---

export interface DamageTakenDetails {
  attackerId: number;
  attackerName: string;
  skillId: number;
  totalDamage: number;
  totalManaDamage: number; // NEW
  hitCount: number;
  minDamage: number;
  maxDamage: number;
}

export interface PreciseDamageTakenEvent {
  petEntityId?: string;
  petOwnerId?: string;
  petEntityName?: string;
  attackerId: string;
  attackerName: string;
  skillId: number;
  atMs: number;
  timestampPrecision: 'millisecond' | 'second';
  damage: number;
  manaDamage: number;
  critical: boolean;
  delayed: boolean;
  petRaceId?: number;
  petName?: string;
}

export interface PlayerDamageTakenStats {
  events?: PreciseDamageTakenEvent[];
  playerId: string;
  playerName: string;
  totalDamage: number;
  totalManaDamage: number; // NEW
  // The key is a composite string "attackerID-skillID"
  breakdown: { [key: string]: DamageTakenDetails };
}

// --- END: NEW INTERFACES FOR DAMAGE TAKEN ---

export interface TargetHPPoint {
  time: number;
  currentHp: number;
  maxHp: number;
}

export interface TargetStats {
  name: string;
  raceId?: number;
  conditions?: { [id: number]: ConditionStats };
  seenDead?: boolean;
  seenAppear?: boolean;
  disappeared?: boolean;
  startTime?: number;
  endTime?: number;
  hpHistory?: TargetHPPoint[];
}

// NEW: ActiveCondition matches the backend struct for currently active conditions
export interface ActiveCondition {
  start: number;
  disableAt?: number; // Unix timestamp
  metaData: string;
  attackerId: number;
}

// NEW: EntityState represents an entity currently in the area.
export interface EntityState {
  id: string;
  name: string;
  raceId: number;
  raceName: string;
  conditions?: { [id: number]: ActiveCondition };
  currentHp: number;
  maxHp: number;
  category: string;
  ownerId?: string;
  ownerName?: string;
  secondaryOwnerId?: string;
  secondaryOwnerName?: string;
  entityType?: number;
  entityTypeStr?: string;
}

export interface OwnedEntityObservation {
  entityId: string;
  name: string;
  raceId: number;
  raceName?: string;
  ownerId?: string;
  ownerName?: string;
  secondaryOwnerId?: string;
  secondaryOwnerName?: string;
  entityType: number;
  ownershipAmbiguous?: boolean;
  firstObservedAt: number;
  lastObservedAt: number;
}

export interface FightSummary {
  ownedEntities?: OwnedEntityObservation[];
  ownedEntitiesAvailable?: boolean;
  damageTakenEventsAvailable?: boolean;
  /** On-demand naming/share evidence; times are absolute Unix seconds. */
  namingActivity?: Record<string, {at: number; relatedId?: string}[]>;
  namingParticipantNames?: Record<string, string>;
  recordingId?: string; // Durable export identity, not the session storage filename.
  healingIncomplete?: boolean;
  minimalistMode?: boolean;
  liveChartPaused?: boolean;
  /** A live-only Arcana presentation projection, never exportable evidence. */
  liveCompact?: boolean;
  encounterDuration: number;
  startTime?: number;
  endTime?: number;
  totalDamage: number;
  players: { [playerId: string]: PlayerStats };
  targets: { [targetId: string]: TargetStats };
  damageTaken: { [playerId: string]: PlayerDamageTakenStats };
  graphData?: { [targetId: string]: { [playerId: string]: GraphDataPoint[] } };
  currentEntities?: EntityState[]; // NEW: List of entities currently in the area
  partyBuffs?: PartyBuff[]; // NEW: Party buff metrics
}

export interface PartyBuffMetric {
  label: string;
  highest: number;
  highestUptime: number;
  weightedAvg: number;
}

export interface PartyBuff {
  id: number;
  metrics: PartyBuffMetric[];
}

export interface GraphDataPoint {
  time: number;
  totalDamage: number;
  rollingDPS: number;
}

// --- NEW: WebSocket and Player Interfaces ---

export interface WebSocketMessage {
  type: "summary" | "session_saved" | "player_update_batch" | "system_error" | "system_warning" | "packet_debug" | "packet_details" | "packet_status" | "autodetect_progress" | "autodetect_done";
  data: any;
}

export interface PlayerInfo {
  id: number;
  name: string;
  raceId: number;
  guildName?: string;
  totalLevel?: number;
  equipment?: Record<string, number>;
  lastUpdated: number;
}
