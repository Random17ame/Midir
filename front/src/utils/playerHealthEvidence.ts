import type { PlayerHealthHistory } from '@/protocols';

function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function clock(row: {at: number; atMs?: number}, origin: number | null) {
  const at = numberOrNull(row.at);
  const atMs = numberOrNull(row.atMs);
  if (at === null || at <= 0 || origin === null || !Number.isFinite(origin)) return null;
  const precise = atMs !== null && Number.isSafeInteger(atMs) && Math.floor(atMs / 1000) === at;
  return {
    time: precise ? (atMs! - origin * 1000) / 1000 : at - origin,
    timePrecision: precise ? 'millisecond' : 'second'
  };
}

// Each list is an independent stream of observed state (not calculated from
// damage). Null values and disappear records are gaps; don't forward-fill
// through them. Leave timestamp ties in recorded order.
export function exportPlayerHealth(source: PlayerHealthHistory | undefined, origin: number | null) {
  const hp = (source?.hp || []).flatMap(row => {
    const time = clock(row, origin);
    if (!time) return [];
    const current = numberOrNull(row.currentHp);
    const max = numberOrNull(row.maxHp);
    const valid = current !== null && max !== null && max > 0;
    return [{...time, currentHp: valid ? current : null, maxHp: valid ? max : null, source: row.source}];
  });
  const overshield = (source?.overshield || []).flatMap(row => {
    const time = clock(row, origin);
    if (!time) return [];
    const active = typeof row.active === 'boolean' ? row.active : null;
    const capacity = numberOrNull(row.capacity);
    const reduction = numberOrNull(row.damageReduction);
    return [{
      ...time, active, capacity: active === false ? 0 : active === true && capacity !== null && capacity >= 0 ? capacity : null,
      damageReduction: active === false ? 0 : active === true && reduction !== null && reduction >= 0 && reduction <= 1 ? reduction : null,
      attackerId: typeof row.attackerId === 'string' && /^[1-9][0-9]*$/.test(row.attackerId) ? row.attackerId : null,
      source: row.source
    }];
  });
  return {
    hpEvidence: hp.some(row => row.currentHp !== null && row.maxHp !== null) ? 'recorded' : 'unavailable',
    overshieldEvidence: overshield.some(row => row.active !== null) ? 'recorded' : 'unavailable',
    hp, overshield
  };
}
