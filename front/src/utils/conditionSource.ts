// A legacy JSON number above MAX_SAFE_INTEGER cannot be used to join a
// condition to a player or owned entity. Never turn its rounded value into
// what looks like an exact ID.
export function exactConditionSource(interval: {attackerEntityId?: string; attackerId?: unknown}): string | null {
  const value = interval.attackerEntityId ?? interval.attackerId;
  if (typeof value === 'number') return Number.isSafeInteger(value) && value > 0 ? String(value) : null;
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) return null;
  return value;
}
