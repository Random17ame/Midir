import type { FightSummary } from '@/protocols';
import { findReportEncounters } from './reportEncounters';
import { getGroupMemberTargetIds } from './targetGrouping';
import { findAlbyRuns } from './albyShineseeker';
import { findFahmesStages } from './fahmesRuin';
import { findPhantasmRuns } from './phantasmEncounter';
import { findDungeonRunFolders } from './dungeonRunFolders';
import { findHighTierRuns } from './highTierMinorGrouping';
import { selectBatchSessions, type ScheduledBatchNaming } from './batchSessionSelection';
import { matchGroupSchedule } from './sessionNameFormat';

export type ReportNaming = { startTime: number; encounters: string[] };

/** Filename metadata only. Reuse the existing observed encounter and run
 * classifiers; never infer a dungeon from a user-edited session title. */
function classifyReportTargets(summary: FightSummary, targetId = '', collectTargets = false) {
  const targets = summary.targets || {};
  const selected = targetId ? new Set(getGroupMemberTargetIds(targetId, summary)) : null;
  const encounters = new Set<string>();
  const targetIds = new Set<string>();
  const add = (family: string, ids: string[]) => {
    if (ids.some(id => !selected || selected.has(id))) {
      encounters.add(family);
      if (collectTargets) for (const id of ids) if (!selected || selected.has(id)) targetIds.add(id);
    }
  };
  // Use the unfiltered recognizer: a selected arbitrary target is not a
  // recognized encounter merely because the report can display it.
  for (const e of findReportEncounters(summary)) {
    if (/^Gate [1-4] — /.test(e.label)) add('Bri Leith', e.entityIds);
    else if (e.label.startsWith('Crom Bas Abyss — ')) add('Crom Bas Abyss', e.entityIds);
    else if (e.label.startsWith('Crom Bas — ')) add('Crom Bas', e.entityIds);
    else if (e.label.startsWith('Glenn Bearna — ')) add('Glenn Bearna', e.entityIds);
    else if (e.label.startsWith('Rabbie Phantasm — ') || e.label.startsWith('Succubus Queen · ')) add('Rabbie Phantasm', e.entityIds);
  }
  for (const run of findAlbyRuns(targets)) add('Alby Shineseeker', run.entityIds);
  for (const stage of findFahmesStages(targets)) add('Fahmes Ruin', stage.entityIds);
  for (const run of findPhantasmRuns(targets)) add('Rabbie Phantasm', run.entityIds);
  for (const folder of findDungeonRunFolders(targets)) {
    const family = folder.dungeon === 'crom' ? 'Crom Bas' : 'Glenn Bearna';
    if (!selected) encounters.add(family);
    if (selected || collectTargets) add(family, getGroupMemberTargetIds(folder.id, summary));
  }
  for (const run of findHighTierRuns(targets)) add(run.encounter === 'abyss' ? 'Crom Bas Abyss' : 'Bri Leith', run.entityIds);
  return {encounters: [...encounters], targetIds};
}

/** Same recognized targets as report naming, without relying on a session title. */
export function getReportEncounterTargetIds(summary: FightSummary): Set<string> {
  return classifyReportTargets(summary, '', true).targetIds;
}

export function getReportNaming(summary: FightSummary, targetId = '', fallbackStart = 0): ReportNaming {
  const {encounters} = classifyReportTargets(summary, targetId);
  const validStart = (value: number | undefined) => Number.isFinite(value) && Number(value) > 0 && Number.isFinite(new Date(Number(value)*1000).getTime());
  return {startTime: validStart(summary.startTime) ? Number(summary.startTime) : validStart(fallbackStart) ? fallbackStart : 0,
    encounters};
}

const downloadDate = (d: Date) => `${String(d.getMonth()+1).padStart(2,'0')} ${String(d.getDate()).padStart(2,'0')} ${String(d.getFullYear()).slice(-2)}`;

function reportDescription(reports: ReportNaming[], extension: 'html' | 'zip'): string {
  const encounters = [...new Set(reports.flatMap(r => r.encounters))].sort();
  const unknown = reports.some(r => !r.encounters.length);
  return encounters.length ? (encounters.length === 1 && !unknown ? encounters[0] : 'Mixed Encounters') : (extension === 'zip' ? 'Combat Reports' : 'Combat Report');
}

/** Local recording date, matching the saved-session list. Use only reports
 * that were actually produced; selection order and export time are irrelevant. */
export function reportDownloadName(reports: ReportNaming[], extension: 'html' | 'zip'): string {
  const dates = reports.map(r => r.startTime).filter(t => Number.isFinite(t) && t > 0 && Number.isFinite(new Date(t*1000).getTime()));
  const earliest = dates.length ? new Date(Math.min(...dates)*1000) : null;
  const date = earliest ? downloadDate(earliest) : '';
  return [date, reportDescription(reports, extension)].filter(Boolean).join(' ') + '.' + extension;
}

/** Outer ZIP name only. Revalidate successful reports against the applied
 * schedule snapshot. A manually added out-of-scope report uses ordinary naming. */
export function batchReportDownloadName(reports: readonly {id: string; naming: ReportNaming}[], scheduled?: ScheduledBatchNaming): string {
  const naming = reports.map(r => r.naming);
  const fallback = () => reportDownloadName(naming, 'zip');
  if (!scheduled || !reports.length) return fallback();
  const {preferences, filter} = scheduled;
  const rows = reports.map(r => ({id:r.id, startTime:r.naming.startTime}));
  const eligible = new Set(selectBatchSessions(rows, preferences, filter).ids);
  if (rows.some(r => !eligible.has(r.id))) return fallback();
  const matches = rows.map(r => matchGroupSchedule(preferences, new Date(r.startTime*1000)));
  if (matches.some(m => !m)) return fallback();
  const windows = matches.flatMap(m => m ? [m] : []).sort((a,b) => +a.start - +b.start || a.index-b.index);
  const first = downloadDate(windows[0].start), last = downloadDate(windows[windows.length-1].start);
  const dates = first === last ? first : `${first} - ${last}`;
  // Configured labels are user text, not paths. Keep the outer filename safe
  // on Windows and limit the label section (to keep even Unicode filenames compact).
  const labels = [...new Set(windows.map(m => m.group.label.trim()
    .replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g, ' ').replace(/\s+/g,' ').trim().replace(/\.+$/g,'').trim()))];
  const label = labels.join(' + ');
  const safeLabel = labels.every(Boolean) && label && label.length <= 40 ? label : 'Scheduled Runs';
  return `${dates} ${reportDescription(naming, 'zip')} ${safeLabel}.zip`;
}
