import type { FightSummary } from '@/protocols';
import { identifyBossScatterSources } from './enemyScatter';

export type ReportPlayerScope = string | readonly string[];
export const playerNameKey = (name: string) => name.trim().normalize('NFC').toLowerCase();

export function eligibleReportPlayers(summary: FightSummary) {
  const bosses = identifyBossScatterSources(summary);
  return Object.values(summary.players || {}).filter(p => !bosses.has(p.id) &&
    !/^(?:Unknown Caster|Misc\. Anonymous Healing)$/i.test(p.name.trim()));
}

export function selectReportPlayers(summary: FightSummary, scope: ReportPlayerScope) {
  const ids = typeof scope === 'string' ? null : new Set(scope.map(String));
  return eligibleReportPlayers(summary).filter(p => ids ? ids.has(String(p.id)) : scope === 'all' || p.id === scope);
}

// Canonicalize explicit selections to stable, sorted recording-local IDs.
export function canonicalReportScope(summary: FightSummary, scope: ReportPlayerScope): ReportPlayerScope {
  if (typeof scope === 'string') return scope;
  const ids = selectReportPlayers(summary, scope).map(p => String(p.id)).sort();
  if (!ids.length) throw new Error('No selected player data is available.');
  return ids.length === 1 ? ids[0] : ids;
}

// Names are selected across recordings; entity IDs are recording-local.
export function resolveReportSelection(summary: FightSummary, split: boolean, included: readonly string[], privacy: boolean, privateAll: boolean, privateNames: readonly string[]) {
  const include = new Set(included.map(playerNameKey)), masked = new Set(privateNames.map(playerNameKey));
  const players = eligibleReportPlayers(summary).filter(p => !split || include.has(playerNameKey(p.name)));
  if (!players.length) throw new Error('No selected players found in this recording.');
  return {
    scope: split ? canonicalReportScope(summary, players.map(p => String(p.id))) : 'all',
    privateIds: privacy ? players.filter(p => privateAll || masked.has(playerNameKey(p.name))).map(p => String(p.id)).sort() : [],
  };
}
