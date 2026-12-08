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
export const relevantPlayerCondition = (id:number) => PLAYER_DAMAGE_CONDITIONS.has(id);
export const relevantTargetCondition = (id:number) => TARGET_DAMAGE_CONDITIONS.has(id);
