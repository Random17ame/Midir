import { resolveLocalDateRange, inLocalDateRange } from './localDateRange';
import { matchGroupSchedule, validGroupSchedule, namingWeekdays, normalizeSessionNamePreferences, type SessionNamePreferences } from './sessionNameFormat';

type SavedSession = { id: string; startTime: number };
export interface BatchSelectionFilter {
  kind: 'dates' | 'scheduled';
  from: string;
  through: string;
  group: string; // schedule index, or empty for all enabled schedules
  occurrence: string; // group index and actual window start, or empty for all
}
export interface BatchOccurrence { value: string; title: string; count: number; startMs: number }
export function batchScheduleChoices(p: SessionNamePreferences) {
  return [{value:'',title:'All enabled schedules'}, ...p.schedules.flatMap((g,i) => g.enabled && validGroupSchedule(g) ? [{value:String(i), title:`${g.label.trim()} · ${g.days.map(d=>namingWeekdays[d].slice(0,3)).join(', ')} ${g.start}–${g.end}`}]:[])];
}
export function isSavedBatchSession(s: SavedSession): boolean {
  return Boolean(s.id && s.id.endsWith('.ndjson') && s.id !== 'live-session.ndjson' && s.id !== 'live');
}
export interface BatchSessionChoice { title: string; value: string; dayKey: string; dayLabel: string }
/** Display order and calendar labels use the same local recording start as date selection. */
export function buildBatchSessionChoices(sessions: readonly (SavedSession & {name:string})[]): BatchSessionChoice[] {
  const dated = sessions.filter(isSavedBatchSession).map(s => {
    const date = new Date(s.startTime * 1000);
    const valid = Number.isFinite(s.startTime) && s.startTime > 0 && Number.isFinite(+date);
    return { title: `${s.name} (${valid ? date.toLocaleString() : 'Unknown date'})`, value:s.id,
      dayKey:valid ? `${date.getFullYear()}-${date.getMonth()+1}-${date.getDate()}` : 'unknown',
      dayLabel:valid ? date.toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric',year:'numeric'}) : 'Unknown date',
      startMs:valid ? +date : -Infinity };
  });
  return dated.sort((a,b) => a.startMs === b.startMs ? 0 : b.startMs-a.startMs)
    .map(({startMs,...choice}) => choice);
}
export function batchChoiceMatchesSearch(value: unknown, query: string): number {
  return value == null ? -1 : String(value).toLocaleLowerCase().indexOf(query.toLocaleLowerCase());
}
/** The virtual list supplies the visible index. Use the same search predicate as
 * the autocomplete; its pristine menu can also display the unfiltered list. */
export function batchChoiceDateDivider(all: readonly BatchSessionChoice[], filtered: readonly BatchSessionChoice[], value: string, index: number): string {
  const list = filtered[index]?.value === value ? filtered : all[index]?.value === value ? all : undefined;
  if (!list) return all.find(choice => choice.value === value)?.dayLabel || '';
  return index === 0 || list[index-1].dayKey !== list[index].dayKey ? list[index].dayLabel : '';
}
/** Selection only: use current naming rules, never parse labels from old titles.
 * Scheduled ranges use the occurrence's start day, so overnight sessions stay together. */
export function selectBatchSessions(sessions: readonly SavedSession[], p: SessionNamePreferences, filter: BatchSelectionFilter): {ids:string[]; occurrences:BatchOccurrence[]} {
  const range = filter.from || filter.through || filter.kind === 'dates' ? resolveLocalDateRange(filter.from, filter.through) : undefined;
  const ids:string[] = [], seen = new Set<string>(), windows = new Map<string,BatchOccurrence>();
  for (const session of sessions) {
    if (!isSavedBatchSession(session) || seen.has(session.id) || !Number.isFinite(session.startTime) || session.startTime <= 0) continue;
    const date = new Date(session.startTime * 1000);
    if (!Number.isFinite(+date)) continue;
    seen.add(session.id);
    if (filter.kind === 'dates') {
      if (range && inLocalDateRange(session.startTime,range)) ids.push(session.id);
      continue;
    }
    const match = matchGroupSchedule(p,date);
    if (!match || (filter.group !== '' && filter.group !== String(match.index))) continue;
    if (range && !inLocalDateRange(+match.start/1000,range)) continue;
    const value = `${match.index}:${+match.start}`;
    let entry = windows.get(value);
    if (!entry) {
      entry = {value, title:`${match.group.label.trim()} · ${match.start.toLocaleString([], {dateStyle:'medium',timeStyle:'short'})} – ${match.end.toLocaleString([], {dateStyle:'medium',timeStyle:'short'})}`, count:0, startMs:+match.start};
      windows.set(value,entry);
    }
    entry.count++;
    if (!filter.occurrence || filter.occurrence === value) ids.push(session.id);
  }
  return {ids, occurrences:[...windows.values()].sort((a,b)=>b.startMs-a.startMs || a.value.localeCompare(b.value))};
}

/** Remember the applied selection, not whichever filter is visible at download time. */
export interface ScheduledBatchNaming { preferences: SessionNamePreferences; filter: BatchSelectionFilter }
export function captureBatchNaming(p: SessionNamePreferences, filter: BatchSelectionFilter): ScheduledBatchNaming | undefined {
  return filter.kind === 'scheduled' ? { preferences: normalizeSessionNamePreferences(p), filter: {...filter} } : undefined;
}
