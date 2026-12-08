/** Explicit combat-related condition IDs from the bundled game data and
 * overrides. Cosmetic, progression, training and unidentified conditions
 * do not participate in damage-context comparisons. This is not an exhaustive
 * damage formula; add new IDs only after their purpose is established. */
const PLAYER_DAMAGE_CONDITIONS = new Set([
  53, 63, 107, 108, 109, 111, 112, 113, 228, 324, 337, 362, 404, 414, 461, 388, 389, 437, 487, 511, 513, 514, 536, 537, 680, 681, 192, 193,
  760, 785, 797, 844, 854, 857, 858, 859, 887, 889, 905, 906, 920, 921, 922, 928, 980, 1014, 1016, 1045, 1046, 1074, 1075, 1081, 1085, 1099, 1129, 1130, 1150, 1182, 2100,
]);
const TARGET_DAMAGE_CONDITIONS = new Set([
  211, 212, 216, 323, 426, 552, 598, 646, 716, 721, 803, 907, 912, 913, 1012,
  1093, 1094, 1146, 1164, 1165, 1166,
]);
export const relevantPlayerCondition = (id:number) => PLAYER_DAMAGE_CONDITIONS.has(id) || BURST_CONDITION_GROUPS.some(g=>g.playerIds.includes(id));
export const relevantTargetCondition = (id:number) => TARGET_DAMAGE_CONDITIONS.has(id) || BURST_CONDITION_GROUPS.some(g=>g.targetIds.includes(id));

// These two registry entries identify variants of the same displayed effect.
// Only explicit known aliases are merged; unrelated equal names remain distinct.
export const canonicalBurstTargetCondition = (id:number) => id === 913 ? 912 : id;

/** Comparison presentation groups, not damage formulas or caster attribution.
 * A generic registry condition may be produced by more than one skill. */
export interface BurstConditionGroup { key:string; name:string; playerIds:readonly number[]; targetIds:readonly number[] }
const group=(key:string,name:string,targetIds:number[]=[],playerIds:number[]=[]):BurstConditionGroup=>({key,name,playerIds,targetIds});
const aspects=['Might','Fortification','Swiftness','Focus','Reversal'];
export const BURST_CONDITION_GROUPS:BurstConditionGroup[]=[
  group('purrling','Purrling',[912,913]),
  group('pet-lightning','Pet Lightning',[392,504]),
  group('pet-amp','Pet Amp',[716,721]),
  group('balloon','KartRider Balloon',[594,598]),
  group('physical-debuff','Physical Debuff',[182,351,1164]),
  group('magic-debuff','Magic Debuff',[1092,351,1165]),
  group('brio-physical','Brio · Protection',[1093]),
  group('brio-magic','Brio · Magic Protection',[1094]),
  group('damage-amp','Damage Amp',[129,1166],[437]),
  ...aspects.map((name,i)=>group(`enemy-aspect-${511+i}`,`Enemy · Aspect of ${name}`,[511+i])),
  group('pall','Pall of Ruination',[803]),
  group('damage-increase','Physical / Alchemic / Magic Increase',[],[1016,1045,1046,906,1150]),
  ...aspects.map((name,i)=>group(`player-aspect-${511+i}`,`Player · Aspect of ${name}`,[],[511+i])),
];
