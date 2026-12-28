import type { FightSummary, PlayerStats } from '@/protocols';
import { getSkillArcana, listArcanaIdentities } from './arcanaEncounter';
import { bestPlayerBurstWindow, normalizeBurstPlayerName, burstDuration, BURST_INDEX_VERSION, MIXED_BURST_BOARD, EXCLUDED_BURST_SKILLS, isExcludedBurstSkill, type BurstRecord } from './burstLeaderboard';
import { burstExportFilename, type BurstDateRange } from './burstDateRange';
import { burstContext, buildBurstAnalysis, type BurstContext } from './burstAnalysis';
import { timeShiftLabel, timeShiftStatus, type TimeShiftCategory, type TimeShiftStatus } from './timeShiftEvidence';
import { songOfTuanEvidence, type SongOfTuanEvidence } from './songOfTuanEvidence';
import { BURST_CONTEXT_ICONS } from './burstContextIcons';
import { PET_DAMAGE_SKILL_ID, PET_DAMAGE_SKILL_LABEL } from './petLabels';

/** Export is deliberately on demand: the leaderboard cache retains totals only. */
export class BurstRecordMismatchError extends Error {
  constructor(public readonly sessionId: string, playerName: string) {
    super(`${playerName}'s indexed burst no longer matches the saved recording.`);
    this.name = 'BurstRecordMismatchError';
  }
}

export interface ComparisonEvent {
  t: number; // milliseconds from the player's own winning window
  skillId: number;
  kind: 'hit' | 'use';
  damage?: number;
  critical?: boolean;
  petName?: string;
  excluded?: true; // retained for display only; never contributes to ranked totals
}
export interface ComparisonSkill {
  id: number;
  name: string;
  damage: number;
  hits: number;
  observedUses: number;
  largest: number;
  excluded?: true;
}
export interface ComparisonPlayer {
  rank: number;
  recordingId?: string; // known persistent source identity, if supplied by the index
  windowSeconds?: 10 | 30 | 60; // absent in historical fixtures/reports means 30
  name: string;
  arcanaName: string;
  arcanaColor: string;
  sessionName: string;
  sessionId: string;
  sessionStartMs: number | null; // Original recording date; distinct from the winning burst
  startMs: number;
  damage: number;
  hits: number;
  skills: ComparisonSkill[];
  events: ComparisonEvent[];
  context?: BurstContext;
  timeShiftCategory?: TimeShiftCategory;
  timeShift?: TimeShiftStatus;
  songOfTuan?: SongOfTuanEvidence; // full saved recipient history, not a derived burst metric
}

/** Match an indexed record to its exact player/segment before exporting hits. */
export function prepareBurstComparison(
  record: BurstRecord, summary: FightSummary, names: Record<number, string>, rank: number, conditionNames:Record<number,string> = {}
): ComparisonPlayer {
  const duration = burstDuration(record), start = Number(record.startMs), end = start + duration;
  if (!Number.isFinite(start) || !Number.isFinite(record.damage) || record.damage <= 0) {
    throw new Error('The saved leaderboard entry is invalid. Rebuild the index.');
  }
  for (const [entityId, p] of Object.entries(summary.players || {})) {
    // The saved player entity ID survives display-name corrections and is
    // scoped to this exact source recording. Older index entries use names.
    if (record.playerId
      ? String(p.id || entityId) !== record.playerId
      : normalizeBurstPlayerName(p.name || '') !== record.playerKey) continue;
    // Reuse the *same* rolling-window selection as the leaderboard index.
    // A second reconstruction followed by a fresh [start, start+duration) filter
    // can disagree with the actual winning slice for dense historical traces.
    const winning = bestPlayerBurstWindow(p, summary, record.arcanaName, record.timeShiftCategory, duration);
    if (!winning || winning.startMs !== start || winning.damage !== record.damage ||
      winning.hits !== record.hits) continue;
    const selected = winning.damageHits;
    if (!selected.length) continue;
    // Use markers are contextual observations, not inferred activations.
    // Keep them inside this recognized boss encounter, not other encounters
    // in the same recording (even when a new encounter changes Arcana).
    const activeEncounter = selected[0];
    const usesUntil = Math.min(end, activeEncounter.encounterEndMs + 1);
    const usesFrom = Math.max(start, activeEncounter.encounterStartMs);
    const events: ComparisonEvent[] = [...selected, ...winning.excludedHits].map(h => ({
      kind: 'hit', t: h.atMs - start, skillId: h.skillId, damage: h.damage,
      critical: h.critical, ...(isExcludedBurstSkill(h.skillId) ? { excluded: true as const } : {}), ...(h.petName ? { petName: h.petName } : {})
    }));
    for (const use of p.skillActivations || []) {
      if (!Number.isFinite(use.atMs) || use.atMs < usesFrom || use.atMs >= usesUntil) continue;
      const arcana = getSkillArcana(Number(use.skillId))?.name;
      if (arcana && arcana !== record.arcanaName) continue;
      events.push({ kind: 'use', t: use.atMs - start, skillId: Number(use.skillId), ...(isExcludedBurstSkill(Number(use.skillId)) ? { excluded: true as const } : {}) });
    }
    events.sort((a, b) => a.t - b.t || Number(a.kind === 'hit') - Number(b.kind === 'hit'));
    const skills = new Map<number, ComparisonSkill>();
    for (const event of events) {
      let sk = skills.get(event.skillId);
      if (!sk) {
        sk = { id: event.skillId,
          name: event.skillId === PET_DAMAGE_SKILL_ID ? PET_DAMAGE_SKILL_LABEL :
            (EXCLUDED_BURST_SKILLS[event.skillId] || names[event.skillId]) || (event.skillId === 0 ? 'Other Damage' : `Skill ${event.skillId}`),
          damage: 0, hits: 0, observedUses: 0, largest: 0, ...(event.excluded ? { excluded: true as const } : {}) };
        skills.set(sk.id, sk);
      }
      if (event.kind === 'hit') {
        sk.damage += event.damage || 0; sk.hits++; sk.largest = Math.max(sk.largest, event.damage || 0);
      } else sk.observedUses++;
    }
    const skillRows = [...skills.values()].sort((a, b) => Number(!!a.excluded) - Number(!!b.excluded) || b.damage - a.damage || a.id - b.id);
    const color = listArcanaIdentities().find(a => a.name === record.arcanaName)?.color || '#d88b48';
    return { rank, windowSeconds: duration/1000 as 10|30|60, name: record.playerName, arcanaName: record.arcanaName, arcanaColor: color,
      sessionName: record.sessionName, sessionId: record.sessionId,
      sessionStartMs: Number.isFinite(Number(summary.startTime)) && Number(summary.startTime) > 0
        ? Number(summary.startTime) * 1000 : null,
      startMs: start, damage: record.damage, hits: record.hits,
      skills: skillRows, events, songOfTuan: songOfTuanEvidence(p, summary, entityId), timeShiftCategory: winning.timeShiftCategory, timeShift: timeShiftStatus(p,start,end), context: burstContext(p, summary, selected, start, conditionNames, duration) };
  }
  throw new BurstRecordMismatchError(record.sessionId, record.playerName);
}

function embeddedJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

export type ComparisonDuration = 10 | 30 | 60;
export type ComparisonWindows = Record<ComparisonDuration, ComparisonPlayer[]>;
export interface PersonalComparison { playerKey:string; playerName:string }
/** 30s remains the backward-readable root; other durations are independent evidence. */
export function buildBurstComparisonHTML(arcanaName: string, players: ComparisonPlayer[], dateRange?: BurstDateRange, skillIcons: Record<number,string> = {}, windows?: ComparisonWindows, personal?: PersonalComparison): string {
  const groups = windows ? [windows[10],windows[30],windows[60]] : [players];
  const all = groups.flat();
  if (!all.length) throw new Error('Select at least one player for comparison.');
  const category = all[0].timeShiftCategory || 'without-time-shift';
  const mixed = arcanaName === MIXED_BURST_BOARD;
  if(personal&&(!windows||!personal.playerKey||normalizeBurstPlayerName(personal.playerName)!==personal.playerKey))throw new Error('Invalid personal comparison identity.');
  function page(rows: ComparisonPlayer[], seconds: ComparisonDuration) {
    if(personal){
      if(rows.length>5||rows.some((p,i)=>normalizeBurstPlayerName(p.name)!==personal.playerKey||p.rank!==i+1||!p.sessionId)||new Set(rows.map(p=>p.recordingId||p.songOfTuan?.recordingId||p.sessionId)).size!==rows.length)throw new Error('Personal comparison requires distinct recordings of one character in rank order.');
    }else if (new Set(rows.map(p => normalizeBurstPlayerName(p.name))).size !== rows.length) throw new Error('A player can only appear once per duration.');
    if (rows.some(p=> (p.windowSeconds || 30)!==seconds)) throw new Error('Comparison window duration mismatch.');
    if (!mixed && rows.some(p=>p.arcanaName!==arcanaName)) throw new Error('Comparison players must share the selected Arcana.');
    if (rows.some(p=>(p.timeShiftCategory||'without-time-shift')!==category)) throw new Error('Comparison players must share the Time Shift category.');
    const entries=personal?rows.map(p=>({...p,comparisonId:`personal-${seconds}-${p.rank}`,selectionKey:`rank:${p.rank}`,displayName:`#${p.rank}`})):rows;
    // Rank labels are presentation-only; original character names stay in players.
    const analysisRows=personal?rows.map(p=>({...p,name:`#${p.rank}`})):rows;
    return { players:entries, analysis:buildBurstAnalysis(analysisRows,mixed), windowSeconds:seconds };
  }
  const primary = page(windows ? windows[30] : players, windows ? 30 : players[0].windowSeconds || 30);
  const usedSkillIcons:Record<number,string>={};
  for(const p of all)for(const sk of p.skills){const src=skillIcons[sk.id];if(src&&/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(src))usedSkillIcons[sk.id]=src;}
  const roster = personal ? Array.from({length:Math.max(...groups.map(g=>g.length))},(_,i)=>({key:`rank:${i+1}`,name:`#${i+1}`})) : [...new Map([...primary.players,...all].map(p=>[normalizeBurstPlayerName(p.name),p.name])).entries()].map(([key,name])=>({key,name}));
  const data = embeddedJson({ arcanaName, ...primary, ...(personal ? {personalComparison:{schemaVersion:1,...personal}} : {}), ...(windows ? { durationSchemaVersion:1, roster, durationWindows:{10:page(windows[10],10),60:page(windows[60],60)} } : {}), ...(mixed ? { comparisonMode: 'mixed' } : {}), timeShiftSchemaVersion:1, timeShiftCategory: category, timeShiftLabel: timeShiftLabel(category), scoringVersion: BURST_INDEX_VERSION, ...(dateRange ? { dateRange } : {}) });
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Midir · 30s Burst Comparison</title><style>
:root{color-scheme:dark;font-family:Inter,system-ui,-apple-system,Segoe UI,sans-serif;color:#e9f0f8;background:#101722}
*{box-sizing:border-box}body{margin:0;padding:20px;line-height:1.4}main{max-width:1540px;margin:auto}h1{font-size:1.42rem;margin:0}small,.muted{color:#a8b8cb}.subtitle{margin:4px 0 16px;color:#b6c9df}
.head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:16px}
.controls{display:flex;align-items:center;gap:9px}.controls button,.skill-filter{color:#e9f0f8;background:#27394e;border:1px solid #5a7190;border-radius:7px;padding:6px 9px;cursor:pointer}
#duration-tabs{display:inline-flex;gap:3px;margin-right:5px}#duration-tabs[hidden]{display:none}.controls{flex-wrap:wrap}.controls button:hover,.skill-filter:hover{background:#344c67}.controls button[aria-pressed="true"]{background:#466588;border-color:#91b7ec}
.overlay-view{margin-bottom:14px}.overlay-view[hidden]{display:none!important}.overlay-view .chartbox svg{min-height:270px}.overlay-legend{display:flex;gap:6px 12px;flex-wrap:wrap;margin:9px 0}.overlay-player{display:inline-flex;align-items:center;gap:6px;border:1px solid #506884;border-radius:6px;background:#22334a;color:#ebf2ff;padding:6px 9px;cursor:pointer;font-size:.78rem}.overlay-player[data-off="true"]{opacity:.4}.player-dot{width:11px;height:11px;border-radius:50%;display:inline-block;background:var(--player-color)}
.selection-bar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;font-size:.78rem;color:#cce1f6;margin:0 0 11px}.selection-bar[hidden]{display:none!important}.selection-label{border-left:3px solid #66c5fb;background:#223a52;padding:6px 9px;border-radius:4px}.selection-hit{border-left:3px solid #f0c85d;background:#3b3429;padding:6px 9px;border-radius:4px}.selection-bar button{background:#2a3c52;border:1px solid #647e9b;border-radius:5px;padding:5px 8px;color:#ebf2ff;cursor:pointer}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,365px),1fr));gap:13px;align-items:start}
.card{background:#1b2839;border:1px solid #40536b;border-radius:12px;min-width:0;overflow:hidden}.card-header{padding:13px 15px;background:#263950;border-top:4px solid var(--accent,#d88b48)}
.rank{font-size:.78rem;color:#aebdd0}.name{font-size:1.25rem;font-weight:750;overflow-wrap:anywhere}.value{font-variant-numeric:tabular-nums;font-weight:750}.mainstat{font-size:1.4rem}.meta{color:#bbc9d9;font-size:.78rem;overflow-wrap:anywhere}
.stats{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin-top:10px}.statbox{background:#162435;border:1px solid #3c4c62;border-radius:7px;padding:8px}.statbox small{display:block;font-size:.7rem}
.body{padding:12px}.chartbox{position:relative;background:#152133;border:1px solid #35495f;border-radius:9px;padding:6px 5px}.chartbox svg{display:block;width:100%;height:auto;touch-action:none;user-select:none;cursor:crosshair}
.axis{stroke:#597087;stroke-width:1}.tick{fill:#91a8c0;font-size:12px}.mark{cursor:pointer}.mark:focus{outline:none;stroke:#fff;stroke-width:2}.mark.selected-skill{stroke:#e8f9ff;stroke-width:2.5}.mark.chosen-hit{stroke:#ffda63;stroke-width:4;filter:drop-shadow(0 0 5px #eebd42)}.chosen-guide{stroke:#f1d26b;stroke-width:1.5;stroke-dasharray:5 5;pointer-events:none}
.tip{position:absolute;z-index:9;background:#263a50;color:#edf5ff;border:1px solid #758eaa;box-shadow:0 8px 24px #000b;border-radius:9px;padding:10px;font-size:.79rem;max-width:min(270px,95%);min-width:140px;pointer-events:none}
.tip[hidden]{display:none}.tip strong{display:block;border-bottom:1px solid #4a6179;padding-bottom:5px;margin-bottom:6px;overflow-wrap:anywhere}.tip-row{display:flex;gap:12px;justify-content:space-between;padding:2px 0}.tip-row span{color:#b5c7d9}.tip-row b{font-variant-numeric:tabular-nums}
.legend{display:flex;gap:12px;font-size:.72rem;color:#b9c8da;margin:8px 0 0}.legend .dot{font-size:1.1rem;color:#f3bd66}.legend .diamond{color:#67c9dc}
.skills{margin-top:12px}.skills-title{font-weight:750;margin-bottom:6px;font-size:.9rem}.skill-row{display:grid;grid-template-columns:minmax(90px,1fr) 26px 86px 70px 76px;gap:8px;align-items:center;border-top:1px solid #33485f;padding:6px 0;font-size:.78rem}
.skill-filter{display:flex;align-items:center;text-align:left;border-color:transparent;background:transparent;padding:3px;min-width:0;gap:6px}.skill-filter[aria-pressed="true"]{background:#355e81;border-color:#97c9f9}.skill-visibility{border:1px solid #526981;background:#28394d;color:#cfe2f3;border-radius:5px;cursor:pointer;padding:3px;min-width:24px}.skill-visibility[data-off="true"]{opacity:.5}.skill-highest{border:0;border-bottom:1px dashed #7896b7;background:none;color:#ecf4ff;text-align:right;cursor:pointer;font:inherit;width:100%}.skill-highest:hover{color:#f8da82}.hit-options{display:flex;gap:5px;flex-wrap:wrap;padding:8px 3px;background:#17283b;border-top:1px solid #3c536d}.hit-options[hidden]{display:none!important}.hit-options button{background:#2b4058;border:1px solid #55708d;border-radius:5px;color:#e9f2ff;padding:5px 7px;cursor:pointer;font-size:.74rem}.hit-options button:hover{border-color:#f6d177}.grid.overlay-mode .card .chartbox,.grid.overlay-mode .card .legend{display:none}.swatch{height:10px;width:10px;border-radius:50%;flex:none}.skill-name{overflow:hidden;text-overflow:ellipsis}.skill-num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}.skill-num .muted{font-size:.68rem}
.unscored,.unscored .skill-filter,.unscored .skill-highest,.unscored .skill-num,.unscored .muted{color:#ad9bc8!important}.analysis{margin:14px 0}.analysis-scroll{overflow-x:auto}.analysis table{border-collapse:collapse;width:100%;font-size:.8rem}.analysis td,.analysis th{padding:7px;text-align:right;border-bottom:1px solid #40536b;white-space:nowrap}.condition-difference{background:#344054;color:#f1cf91}.analysis td:first-child,.analysis th:first-child{text-align:left}.analysis select{background:#263950;color:#e9f0f8;border:1px solid #5a7190;padding:6px;border-radius:5px;max-width:100%}.analysis ul{padding-left:20px}.analysis li{margin:5px 0}.analysis h3{font-size:.95rem;margin:12px 0 5px}.analysis p{margin:5px 0}.track{height:4px;background:#2e4359;margin-top:3px;border-radius:3px;overflow:hidden}.track i{display:block;height:100%;background:var(--skill-color)}
.note{font-size:.75rem;color:#9fb3c9;margin:9px 0 0}button:focus-visible{outline:2px solid #b6dafe;outline-offset:2px}
@media(max-width:650px){body{padding:11px}.grid{grid-template-columns:1fr}.card-header{padding:11px}.body{padding:9px}}
@media print{body{background:white;color:black}.card{break-inside:avoid}.controls{display:none}}

[hidden]{display:none!important}.controls,.preview-tools{flex-wrap:wrap}.preview-tools{display:flex;align-items:center;gap:8px;margin-bottom:8px;font-size:.8rem}.preview-tools button{background:#27394e;border:1px solid #5a7190;color:inherit;border-radius:6px;padding:5px 10px;cursor:pointer}.previews{display:grid;grid-template-columns:repeat(var(--count),minmax(0,1fr));gap:6px;margin-bottom:14px}.preview{min-width:0;text-align:left;color:inherit;background:#1b2839;border:1px solid #40536b;border-top:3px solid var(--player-color);border-radius:8px;padding:6px;cursor:pointer;overflow:hidden}.preview[aria-pressed="true"]{background:#263b51;outline:2px solid var(--player-color);outline-offset:-2px}.preview .name{font-size:clamp(.62rem,1.15vw,1rem);white-space:nowrap;text-overflow:ellipsis;overflow:hidden}.preview .value{font-size:clamp(.62rem,1.2vw,1rem)}.preview svg{display:block;max-height:160px;width:100%;height:auto;margin:5px 0}.preview .rank{font-size:.7rem}.preview .meta{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.overlay-view .chartbox svg{max-width:1076px;min-height:0;margin:auto}.analysis table{width:auto;max-width:100%;font-size:.82rem}.analysis td,.analysis th{padding:5px 12px;white-space:normal;vertical-align:middle}.analysis th:not(:first-child),.analysis td:not(:first-child){min-width:80px;white-space:nowrap}.analysis-scroll{max-width:100%}.analysis .condition-difference{background:transparent;color:inherit}.condition-difference td:not(:first-child),.hit-difference{color:#f1cf91;font-weight:700}.analysis-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,330px),1fr));gap:10px;margin:12px 0}.finding{padding:8px 10px;background:#223348;border-left:2px solid #607d9e;border-radius:5px;font-size:.82rem;overflow-wrap:anywhere}.abbr{display:inline-block;padding:1px 4px;background:#30435a;border-radius:3px;font-weight:650;white-space:nowrap}.skill-key{font-size:.76rem;margin:8px 0;color:#bbcee2}.skill-key span{display:inline-block;margin:3px 10px 3px 0}.analysis details{margin:9px 0}.analysis summary{cursor:pointer;color:#b6c9df}.unscored,.unscored .skill-filter,.unscored .skill-highest,.unscored .skill-num,.unscored .muted{color:#a8b8cb!important}.full-uptime{color:#7adbb0;font-weight:750}.unknown-strength{color:#b6c9df}.excluded-swatch{outline:1px solid #ff6969;opacity:.75}.comparison-tables{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;align-items:start}.comparison-tables>section{min-width:0}.comparison-tables h3{margin-top:0}.comparison-tables .context-table,.comparison-tables .skill-table{width:100%}.analysis .pair-select{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.analysis .pair-select select{max-width:100%}.analysis .skill-table td{vertical-align:top}.analysis .muted{font-size:.75rem}.analysis .context-table td:first-child{min-width:135px}.comparison-score{display:flex;gap:12px;flex-wrap:wrap;font-size:.9rem}.comparison-score>div{background:#223348;border-radius:6px;padding:8px 12px}.analysis .sequence-row{margin:5px 0;display:flex;gap:6px;flex-wrap:wrap;align-items:center}.mark.excluded-mark{stroke:#ff6969}.mark.excluded-mark.chosen-hit{stroke:#ffda63}.mark.excluded-mark.selected-skill{stroke:#eefaff}
.preview.selection-pulse{position:relative;outline:2px solid var(--player-color);outline-offset:-2px;animation:selection-pulse 650ms ease-in-out both}@keyframes selection-pulse{0%,100%{box-shadow:inset 0 0 0 1px var(--player-color)}50%{box-shadow:inset 0 0 10px var(--player-color),0 0 9px var(--player-color)}}@media(prefers-reduced-motion:reduce){.preview.selection-pulse{animation:none;box-shadow:inset 0 0 0 1px var(--player-color)}}
@media(max-width:950px){.comparison-tables{grid-template-columns:minmax(0,1fr)}}@media(max-width:650px){.previews{gap:3px}.preview{padding:3px}.preview .meta{display:none}.skill-row{grid-template-columns:minmax(70px,1fr) 24px minmax(40px,auto) minmax(40px,auto) minmax(36px,auto);gap:4px;font-size:.7rem}.skill-filter{gap:3px}.skill-num{white-space:normal;overflow-wrap:anywhere}.skill-highest{overflow-wrap:anywhere}.preview .rank{font-size:.6rem}.preview svg{margin:3px 0}.analysis td,.analysis th{padding:5px 7px}.analysis .context-table td:first-child{min-width:105px}.analysis th:not(:first-child),.analysis td:not(:first-child){min-width:54px}.analysis .body{padding:8px}}

/* Context uses a narrow, independently expandable rail; all comparison findings stay in the main column. */
.analysis-layout{display:grid;grid-template-columns:minmax(0,1fr) max-content;gap:12px;align-items:start;margin-top:10px}.analysis-main{min-width:0}.analysis-main .skill-table{width:100%}.mixed-table td,.mixed-table th{white-space:normal;overflow-wrap:anywhere}.mixed-table td:first-child,.mixed-table th:first-child{text-align:left}.context-panel{min-width:0;width:230px;max-width:100%;border:1px solid #40536b;border-radius:8px;background:#182638;padding:7px;position:sticky;top:8px}.context-panel.expanded{width:360px}.context-toggle{display:flex;justify-content:space-between;align-items:center;gap:8px;width:100%;border:0;background:#263950;color:inherit;padding:7px;border-radius:5px;cursor:pointer;font:inherit;font-size:.8rem;text-align:left}.context-panel .analysis-scroll{margin-top:4px}.analysis .context-panel .context-table{width:100%;table-layout:fixed;font-size:.75rem}.analysis .context-panel .context-table td,.analysis .context-panel .context-table th{padding:4px 3px;min-width:0;white-space:normal;overflow-wrap:anywhere}.analysis .context-panel .context-table th{font-size:.7rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.analysis .context-panel .context-table th:first-child{width:88px}.analysis .context-panel.expanded .context-table th:first-child{width:48%}.context-label{display:flex;align-items:center;gap:3px;flex-wrap:wrap}.context-icon{width:24px;height:24px;object-fit:contain;flex:none;border-radius:3px}.context-icon-fallback{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:3px;background:#40536b;font-size:.65rem}.context-label-text{display:none}.context-panel.expanded .context-label-text{display:block;font-size:.72rem;line-height:1.2}.context-panel .context-qualifier{font-size:.65rem;color:#a8b8cb;line-height:1.2}.context-panel .context-legend{font-size:.65rem;line-height:1.4;margin:6px 0 0;color:#a8b8cb}.context-panel .context-table td{font-variant-numeric:tabular-nums}.context-panel .context-table .context-value{white-space:nowrap}.context-panel .context-table .context-label-cell{text-align:left}.context-panel .context-table .context-label-cell .context-qualifier{display:block}.context-panel .context-scope{font-size:.62rem;color:#a8b8cb}.context-panel.expanded .context-label-text .context-scope{display:none}
@media(max-width:700px){.analysis-layout{grid-template-columns:minmax(0,1fr)}.context-panel{position:static;grid-row:1;justify-self:end;width:230px}.context-panel.expanded{width:100%}.analysis-main{grid-row:2}}
@media print{.context-panel{position:static}.context-toggle{color:inherit}}
/* Aligned ten-second hit summaries. Preserve the time axis on narrow screens. */
.segment-match{border:1px solid #40536b;background:#172638;border-radius:7px;padding:8px;margin:7px 0}.segment-head{display:flex;gap:8px;justify-content:space-between;flex-wrap:wrap;align-items:center;font-size:.78rem}.segment-scroll{overflow-x:auto;margin-top:6px}.segment-grid{display:grid;grid-template-columns:repeat(10,minmax(46px,1fr));gap:3px;min-width:490px}.segment-tick{font-size:.65rem;color:#a8b8cb;text-align:center}.segment-cell{min-height:30px;border:1px solid #35495f;border-radius:4px;padding:3px 2px;font-size:.68rem;display:flex;flex-direction:column;align-items:center;gap:2px;overflow-wrap:anywhere}.segment-cell .abbr{padding:0 2px}.segment-line{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:6px 0 4px;font-size:.78rem}.segment-line strong{overflow-wrap:anywhere}.segment-cell.empty{color:#78899c}.segment-cell .segment-skill{white-space:normal;text-align:center}.segment-extra summary{font-size:.8rem}

/* Skill key and local hit-pattern pages. Adapt to the actual analysis column. */
.analysis-main{container-type:inline-size}.analysis .analysis-main h3{font-size:1.12rem;margin:20px 0 9px}.analysis .analysis-main>h3:first-child{margin-top:0}.skill-key{padding:10px 12px;background:#172638;border:1px solid #455e79;border-radius:8px;margin:12px 0}.skill-key-title{display:block;font-size:.92rem;color:#e9f0f8;margin-bottom:6px}.skill-key-items{display:flex;gap:5px;flex-wrap:wrap;align-items:center}.skill-key .skill-key-entry{display:inline-flex;align-items:center;gap:5px;padding:4px 7px;border:1px solid #4a617b;border-radius:5px;background:#24374d;margin:0;font-size:.76rem}.skill-key .skill-key-entry span{margin:0}.skill-key .skill-key-entry .skill-token{display:inline-flex}.skill-icon{width:19px;height:19px;object-fit:contain;border-radius:3px;vertical-align:middle;flex:none}.skill-token{display:inline-flex;align-items:center;gap:3px;vertical-align:middle;max-width:100%}.skill-full{display:none;white-space:normal}.skill-table .skill-token{white-space:normal;flex-wrap:wrap;overflow-wrap:anywhere}.skill-table .skill-icon{width:23px;height:23px}.segment-skill .skill-icon{width:16px;height:16px}.segment-skill .skill-token{justify-content:center;flex-wrap:wrap}.segment-skill .abbr{font-size:.64rem}.analysis .skill-table:not(.mixed-table){table-layout:fixed}.analysis .skill-table:not(.mixed-table) th:first-child{width:29%}.analysis .skill-table:not(.mixed-table) th:last-child{width:22%}.analysis .skill-table:not(.mixed-table) td:not(:first-child),.analysis .skill-table:not(.mixed-table) th:not(:first-child){min-width:0;white-space:normal;overflow-wrap:anywhere}.analysis .skill-table:not(.mixed-table) td{padding:7px 6px}.pattern-nav{display:flex;gap:5px;align-items:center;flex-wrap:wrap;margin:8px 0}.pattern-nav button,.finding-choice{color:#e9f0f8;background:#25374c;border:1px solid #506884;border-radius:6px;padding:6px 9px;font:inherit;font-size:.78rem;cursor:pointer}.pattern-nav button[aria-pressed="true"],.finding-choice[aria-pressed="true"]{background:#3a5879;border-color:#92b8e6}.pattern-nav button:disabled{opacity:.4;cursor:default}.pattern-block{border:1px solid #40536b;border-radius:8px;padding:10px;background:#19283a;margin:10px 0}.pattern-block h4{font-size:.9rem;margin:0 0 6px}.pattern-block .segment-match{margin-bottom:0}.finding-list{display:grid;gap:8px;max-width:780px;margin:8px auto}.finding-choice{display:block;width:100%;text-align:left;line-height:1.5}.finding-choice .finding{background:none;border:0;padding:0}.finding-index{font-size:.72rem;color:#a8b8cb}.finding-focus .finding{font-size:.91rem;padding:10px;text-align:left}.finding-evidence{max-width:780px;margin:12px auto 4px;background:#152133;border:1px solid #40536b;border-radius:7px;padding:10px}.finding-evidence h4{text-align:center}.evidence-row{margin:12px 0}.evidence-row svg{width:100%;display:block;height:auto}.evidence-summary{display:flex;justify-content:space-between;gap:6px;flex-wrap:wrap;font-size:.8rem}.evidence-times{font-size:.72rem;color:#b6c9df;overflow-wrap:anywhere}.analysis .secondary-findings{display:grid;gap:7px;max-width:780px;margin:8px auto}.pattern-block .segment-grid{min-width:510px}
@container(min-width:720px){.skill-table .skill-full{display:inline}.skill-table .skill-short{display:none}.skill-table .skill-token{gap:6px}.analysis .skill-table:not(.mixed-table) th:first-child{width:32%}}
@container(max-width:410px){.skill-table .skill-icon{width:18px;height:18px}.analysis .skill-table:not(.mixed-table) th:first-child{width:22%}.analysis .skill-table:not(.mixed-table) th:last-child{width:23%}.analysis .skill-table:not(.mixed-table) td{padding:5px 3px;font-size:.73rem}.analysis .skill-table:not(.mixed-table) .muted{font-size:.65rem}.pattern-block{padding:7px}}
</style></head><body><main><div class="head"><div><h1 id="heading"></h1><p class="subtitle" id="comparison-subtitle">Personal Bests · best recorded 30-second windows aligned from 0–30s</p></div><div class="controls"><span id="duration-tabs" hidden></span><button id="side-mode" type="button" aria-pressed="true">Charts</button><button id="overlay-mode" type="button" aria-pressed="false">Compare</button><button id="reset" type="button">Reset zoom</button><small id="zoom-label">0–30s</small></div></div><div class="preview-tools"><span class="muted" id="selection-prompt">Select players to compare</span><button id="select-all" type="button">All</button><button id="select-none" type="button">Clear</button></div><div id="previews" class="previews"></div><p class="muted" id="missing-duration" hidden></p><div class="selection-bar" id="selection-bar" hidden><span class="selection-label" id="selected-skill-label" hidden></span><button id="clear-skill" type="button" hidden>Clear skill ×</button><span class="selection-hit" id="selected-hit-label" hidden></span><button id="clear-hit" type="button" hidden>Clear hit ×</button></div><section class="card overlay-view" id="overlay-view" hidden><div class="card-header"><div class="name" id="overlay-heading">Overlaid 30-second windows</div><small>Each player aligned to the start of their own best burst</small></div><div class="body"><div class="chartbox" id="overlay-wrap"><svg id="overlay-chart" viewBox="0 0 660 270" role="img" aria-label="Overlaid damage hits and skill use observations"></svg><div class="tip" id="overlay-tip" hidden></div></div><div class="overlay-legend" id="overlay-legend"></div><small id="overlay-sample"></small></div></section><section class="card analysis" id="analysis" hidden><div class="card-header"><div class="name">Rotation &amp; damage comparison</div></div><div class="body" id="analysis-body"></div></section><div class="grid" id="players"></div><p class="note">Dots: damage hits · Diamonds: observed uses · Red slash: excluded damage. Each chart starts at the player’s own best window.</p></main>
<script id="burst-data" type="application/json">${data}</script><script id="skill-icons" type="application/json">${embeddedJson(usedSkillIcons)}</script><script id="context-icons" type="application/json">${embeddedJson(BURST_CONTEXT_ICONS)}</script><script>
(()=>{'use strict';
const source=JSON.parse(document.getElementById('burst-data').textContent),$=id=>document.getElementById(id),n=x=>Math.round(Number(x)||0).toLocaleString(),sec=x=>(x/1000).toFixed(3),ns='http://www.w3.org/2000/svg';
const keyFor=p=>p.selectionKey||p.name.trim().normalize('NFKC').toLocaleLowerCase();
const roster=source.roster||source.players.map(p=>({key:keyFor(p),name:p.name}));
const originalMain=document.querySelector('main').cloneNode(true);
let activeController=null,chosenKeys=[],isCompare=false,chosenPair=null,activeSeconds=source.windowSeconds||30;
// Auto-open only on the initial, untouched Charts view of this document.
// No localStorage is needed, including in sandboxed offline viewers.
let firstSelectionPending=true;
function mount(seconds){
 if(activeController){firstSelectionPending=false;activeController.abort();}activeController=new AbortController();
 document.querySelector('main').replaceWith(originalMain.cloneNode(true));
 activeSeconds=seconds;
 const page=seconds===source.windowSeconds?source:{...source,...source.durationWindows[seconds]};
 const d=source.personalComparison?{...page,players:page.players.map(p=>({...p,name:p.displayName}))}:page;
 const WINDOW=seconds*1000;

const colors=['#edac5f','#67c9dc','#b487ef','#5bd5aa','#ed7d8a','#8aafff','#f0cf6a','#b3dc83','#e397c7','#a6b8d2'];
const allSkills=[...new Set(d.players.flatMap(p=>p.skills.map(s=>s.id)))];const colorsBySkill=new Map(allSkills.map((id,i)=>[id,colors[i%colors.length]]));
const sections=[];let range=[0,WINDOW],selectedSkill=null,selectedHit=null,overlaySection=null;
const palette=['#edac5f','#67c9dc','#b487ef','#5bd5aa','#ed7d8a','#8aafff','#f0cf6a','#b3dc83'];
const playerColors=d.players.map(p=>palette[roster.findIndex(r=>r.key===keyFor(p))%palette.length]||palette[0]);
const overlayVisible=new Set();const previews=[];let comparisonPage=isCompare;
const W=660,H=270,P=56,R=15,plotBottom=218,plotTop=16;
function recordedDate(ms){return Number.isFinite(ms)&&ms>0?new Date(ms).toLocaleString(): 'Not recorded';}
function elem(type,cls,text){const e=document.createElement(type);if(cls)e.className=cls;if(text!==undefined)e.textContent=String(text);return e;}
function svgEl(type,attrs){const e=document.createElementNS(ns,type);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));return e;}
function tipRow(label,val){const row=elem('div','tip-row');row.append(elem('span','',label),elem('b','',val));return row;}
function showTip(section,event,clientX,clientY){const owner=section.overlay?sections[event._section].player:section.player;const skill=owner.skills.find(s=>s.id===event.skillId);const t=section.tip;t.replaceChildren();t.append(elem('strong',event.excluded?'unscored':'',skill?skill.name:'Skill '+event.skillId));if(section.overlay)t.append(tipRow('Player',owner.name));t.append(tipRow('Time',sec(event.t)+'s'));if(event.excluded){t.classList.add('unscored');t.append(tipRow('Leaderboard','Excluded damage'));}else t.classList.remove('unscored');if(event.kind==='hit'){t.append(tipRow('Damage',n(event.damage)));if(event.critical)t.append(tipRow('Result','Critical'));if(event.petName)t.append(tipRow('Pet',event.petName));}else t.append(tipRow('Evidence','Observed skill use'));t.hidden=false;const b=section.wrap.getBoundingClientRect();let x=clientX-b.left+13,y=clientY-b.top+12;const tw=t.offsetWidth,th=t.offsetHeight;x=Math.max(4,Math.min(x,b.width-tw-4));y=Math.max(4,Math.min(y,b.height-th-4));t.style.left=x+'px';t.style.top=y+'px';}
function hideTips(){for(const s of sections){s.tip.hidden=true;s.touchTipPinned=false}if(overlaySection){overlaySection.tip.hidden=true;overlaySection.touchTipPinned=false}}
function clampWindow(start,width){width=Math.max(1400,Math.min(WINDOW,width));start=Math.max(0,Math.min(WINDOW-width,start));range=[start,start+width];$('zoom-label').textContent=(start/1000).toFixed(1)+'–'+((start+width)/1000).toFixed(1)+'s';hideTips();renderAll();}
function xPos(t){return P+(t-range[0])/(range[1]-range[0])*(W-P-R);}function timeAt(x){return range[0]+(x-P)/(W-P-R)*(range[1]-range[0]);}
function renderAll(){if(!comparisonPage&&overlayVisible.size&&overlaySection)draw(overlaySection);for(const [i,s] of sections.entries())if(!comparisonPage&&overlayVisible.has(i))draw(s);updateSelection();}
function updateSelection(){
  $('selection-bar').hidden=comparisonPage||(!selectedSkill&&!selectedHit);
  $('selected-skill-label').hidden=$('clear-skill').hidden=!selectedSkill;
  $('selected-hit-label').hidden=$('clear-hit').hidden=!selectedHit;
  if(selectedSkill){const p=sections[selectedSkill.section].player,sk=p.skills.find(a=>a.id===selectedSkill.skillId);
    $('selected-skill-label').textContent=p.name+' · '+(sk?sk.name:'Skill '+selectedSkill.skillId);$('selected-skill-label').classList.toggle('unscored',!!sk?.excluded);}
  if(selectedHit){const p=sections[selectedHit.section].player,e=selectedHit.event;
    $('selected-hit-label').textContent=p.name+' · '+n(e.damage)+' at '+sec(e.t)+'s';$('selected-hit-label').classList.toggle('unscored',!!e.excluded);}
  for(const [i,s] of sections.entries())for(const row of s.skillRows||[])row.button.setAttribute('aria-pressed',String(!!selectedSkill&&selectedSkill.section===i&&selectedSkill.skillId===row.skillId));
}
function selectSkill(section,skillId){
  if(selectedSkill&&selectedSkill.section===section&&selectedSkill.skillId===skillId)selectedSkill=null;
  else selectedSkill={section,skillId};
  if(!overlayVisible.has(section)){togglePlayer(section);}
  hideTips();renderAll();(overlaySection.wrap).scrollIntoView({behavior:'smooth',block:'nearest'});
}
function selectHit(section,event,fromChart=false){
  selectedHit={section,event};if(!overlayVisible.has(section)){togglePlayer(section);}
  if(!(event.t>=range[0]&&event.t<range[1]))clampWindow(event.t-4500,9000);else renderAll();
  if(!fromChart)sections[section].wrap.scrollIntoView({behavior:'smooth',block:'nearest'});
}
function draw(s){
  const svg=s.svg;svg.replaceChildren();
  const enabledEvent=e=>s.overlay?(overlayVisible.has(e._section)&&sections[e._section].enabled.has(e.skillId)):s.enabled.has(e.skillId);
  const events=s.overlay?s.events:s.player.events;
  const hits=events.filter(e=>e.kind==='hit'&&enabledEvent(e)&&e.t>=range[0]&&e.t<range[1]);
  const uses=events.filter(e=>e.kind==='use'&&enabledEvent(e)&&e.t>=range[0]&&e.t<range[1]);
  // All players share one vertical scale in overlay mode, making hit heights comparable.
  const max=hits.reduce((m,h)=>Math.max(m,h.damage||0),1);
  // Keep overlaid hits visually legible even when the responsive SVG is
  // scaled down on a phone; marker coordinates remain on the same duration axis.
  const viewportWidth=Math.max(1,svg.getBoundingClientRect().width||W);
  const baseRadius=s.overlay?Math.max(7.2,Math.min(14,7*W/viewportWidth)):5.8;
  for(let i=0;i<=4;i++){const y=plotTop+(plotBottom-plotTop)*i/4;svg.append(svgEl('line',{class:'axis',x1:P,x2:W-R,y1:y,y2:y,'stroke-opacity':'.22'}));}
  for(let i=0;i<=5;i++){const t=range[0]+(range[1]-range[0])*i/5,x=xPos(t);svg.append(svgEl('text',{class:'tick',x,y:H-12,'text-anchor':'middle'}));svg.lastChild.textContent=(t/1000).toFixed(1)+'s';}
  svg.append(svgEl('line',{class:'axis',x1:P,y1:plotTop,x2:P,y2:plotBottom}));svg.append(svgEl('line',{class:'axis',x1:P,y1:plotBottom,x2:W-R,y2:plotBottom}));
  for(let i=0;i<=3;i++){const value=max*i/3,y=plotBottom-(plotBottom-plotTop)*i/3;const el=svgEl('text',{class:'tick',x:P-6,y:y+4,'text-anchor':'end'});el.textContent=value>=1e6?(value/1e6).toFixed(1)+'m':value>=1e3?Math.round(value/1e3)+'k':Math.round(value);svg.append(el);}
  const matchSkill=e=>!!selectedSkill&&(s.overlay?e._section===selectedSkill.section:sections[selectedSkill.section]===s)&&e.skillId===selectedSkill.skillId;
  const matchHit=e=>!!selectedHit&&(s.overlay?e._section===selectedHit.section:sections[selectedHit.section]===s)&&(e._original||e)===selectedHit.event;
  const stride=Math.max(1,Math.ceil(hits.length/(s.overlay?2300:1700)));
  const addMarker=(e,isHit)=>{
    const x=xPos(e.t),y=isHit?plotBottom-((e.damage||0)/max)*(plotBottom-plotTop):242;
    const ownerColor=playerColors[(s.overlay?e._section:sections.indexOf(s))%playerColors.length];const c=s.overlay?ownerColor:(colorsBySkill.get(e.skillId)||'#a7b6c8');
    const skillOn=matchSkill(e),chosen=isHit&&matchHit(e);
    let mark;
    if(isHit)mark=svgEl('circle',{class:'mark'+(skillOn?' selected-skill':'')+(chosen?' chosen-hit':''),cx:x,cy:y,r:chosen?baseRadius+3:skillOn?baseRadius+1.8:baseRadius,fill:c,stroke:chosen?'#ffdb6e':skillOn?'#eefaff':'#152133','stroke-width':chosen?3.7:skillOn?2.2:.7,opacity:selectedSkill&&!skillOn&&!chosen?.22:1,tabindex:0});
    else mark=svgEl('polygon',{class:'mark'+(skillOn?' selected-skill':''),points:[x,y-7,x+7,y,x,y+7,x-7,y].join(' '),fill:c,stroke:'#fff','stroke-width':skillOn?2:.6,opacity:selectedSkill&&!skillOn?.3:1,tabindex:0});
    if(e.excluded&&isHit){mark.classList.add('excluded-mark');mark.setAttribute('fill','#647184');mark.setAttribute('stroke','#ff6969');mark.setAttribute('stroke-width','1.6');}
    mark._burstEvent=e;mark.setAttribute('aria-label',(e.excluded?'Excluded ':'')+(isHit?'damage hit':'observed skill use')+' at '+sec(e.t)+' seconds');
    mark.addEventListener('pointerenter',v=>{if(v.pointerType!=='touch'&&!s.pointerMoved&&!s.touchTipPinned)showTip(s,e,v.clientX,v.clientY);});
    mark.addEventListener('focus',()=>{const b=mark.getBoundingClientRect();showTip(s,e,b.left+b.width/2,b.top);});
    mark.addEventListener('click',v=>{v.stopPropagation();if(!s.pointerMoved){if(isHit)selectHit(s.overlay?e._section:sections.indexOf(s),e._original||e,true);showTip(s,e,v.clientX,v.clientY);}});
    svg.append(mark);
    if(e.excluded&&isHit){const r=Number(mark.getAttribute('r')),opacity=mark.getAttribute('opacity');
      svg.append(svgEl('line',{class:'excluded-slash',x1:x-r*.7,y1:y-r*.7,x2:x+r*.7,y2:y+r*.7,stroke:'#ff6969','stroke-width':1.6,opacity,'pointer-events':'none'}),svgEl('circle',{class:'excluded-owner',cx:x,cy:y,r:r*.44,fill:s.overlay?ownerColor:c,opacity,'pointer-events':'none'}));}
  };
  // Selected skills are never sampled, even in dense burst recordings.
  for(let i=0;i<hits.length;i++)if(i%stride===0||hits[i].excluded||matchSkill(hits[i])||matchHit(hits[i]))addMarker(hits[i],true);
  for(const e of uses)addMarker(e,false);
  if(selectedHit){const e=selectedHit.event;
    if((s.overlay?overlayVisible.has(selectedHit.section):sections[selectedHit.section]===s)&&e.t>=range[0]&&e.t<range[1]){
      svg.insertBefore(svgEl('line',{class:'chosen-guide',x1:xPos(e.t),x2:xPos(e.t),y1:plotTop,y2:plotBottom}),svg.firstChild);
    }
  }
  s.sample.textContent=stride>1?'Dense chart: ordinary markers sampled for display. Excluded and selected skill hits remain complete.':'';
}
function attachGestures(s){
const svg=s.svg,pointers=new Map();let pinch=null,drag=null,hadPinch=false;
const svgX=e=>{const r=svg.getBoundingClientRect();return (e.clientX-r.left)/Math.max(1,r.width)*W;};
function nearest(clientX,clientY){let chosen=null,best=24;for(const mark of svg.querySelectorAll('.mark')){
  const r=mark.getBoundingClientRect(),dist=Math.hypot(clientX-r.left-r.width/2,clientY-r.top-r.height/2);
  if(dist<best){best=dist;chosen=mark;}
}return chosen;}
svg.addEventListener('wheel',e=>{e.preventDefault();const focal=timeAt(svgX(e));const width=(range[1]-range[0])*(e.deltaY>0?1.25:.8);clampWindow(focal-(focal-range[0])*width/(range[1]-range[0]),width);},{passive:false});
svg.addEventListener('pointerdown',e=>{hideTips();pointers.set(e.pointerId,{x:e.clientX,y:e.clientY,startX:e.clientX,startY:e.clientY});s.pointerMoved=false;
  if(svg.setPointerCapture)svg.setPointerCapture(e.pointerId);
  if(pointers.size===2){const v=[...pointers.values()];pinch={distance:Math.hypot(v[0].x-v[1].x,v[0].y-v[1].y),width:range[1]-range[0],middle:timeAt(svgX({clientX:(v[0].x+v[1].x)/2}))};drag=null;hadPinch=true;s.pointerMoved=true;}
  else drag={x:e.clientX,start:range[0],width:range[1]-range[0]};});
svg.addEventListener('pointermove',e=>{if(!pointers.has(e.pointerId))return;
  const prev=pointers.get(e.pointerId);pointers.set(e.pointerId,{...prev,x:e.clientX,y:e.clientY});
  if(Math.hypot(prev.startX-e.clientX,prev.startY-e.clientY)>7)s.pointerMoved=true;
  if(pointers.size===2&&pinch){const v=[...pointers.values()],dist=Math.max(1,Math.hypot(v[0].x-v[1].x,v[0].y-v[1].y));const width=pinch.width*pinch.distance/dist;clampWindow(pinch.middle-width/2,width);}
  else if(drag&&s.pointerMoved&&range[1]-range[0]<WINDOW){const px=svg.getBoundingClientRect().width;const shift=-(e.clientX-drag.x)/Math.max(1,px)*drag.width;clampWindow(drag.start+shift,drag.width);}});
const finish=e=>{
  const inspect=!hadPinch&&!s.pointerMoved&&pointers.size===1;
  pointers.delete(e.pointerId);
  if(inspect){const mark=nearest(e.clientX,e.clientY);if(mark){if(mark._burstEvent.kind==='hit')selectHit(s.overlay?mark._burstEvent._section:sections.indexOf(s),mark._burstEvent._original||mark._burstEvent,true);showTip(s,mark._burstEvent,e.clientX,e.clientY);s.touchTipPinned=e.pointerType==='touch';}else hideTips();}
  if(!pointers.size){drag=null;pinch=null;hadPinch=false;}
  if(svg.hasPointerCapture&&svg.hasPointerCapture(e.pointerId))svg.releasePointerCapture(e.pointerId);
};
svg.addEventListener('pointerup',finish);svg.addEventListener('pointercancel',e=>{s.pointerMoved=true;finish(e);});
svg.addEventListener('pointerleave',e=>{if(e.pointerType!=='touch'&&!pointers.size&&!s.touchTipPinned)hideTips();});
}
function makeSection(p){const card=elem('section','card');card.style.setProperty('--accent',p.arcanaColor);const head=elem('header','card-header');head.append(elem('div','rank',(d.personalComparison?'':'#'+p.rank+' · ')+p.arcanaName),elem('div','name',p.name));const stats=elem('div','stats');for(const [label,value] of [[seconds+'s Damage',n(p.damage)],[seconds+'s DPS',n(Math.round(p.damage/seconds))],['Recorded hits',n(p.hits)],['Session',p.sessionName],['Recorded',recordedDate(p.sessionStartMs)]]){const b=elem('div','statbox');b.append(elem('small','',label),elem('div',label==='Session'?'meta':'value',value));stats.append(b);}head.append(stats);card.append(head);
const body=elem('div','body');const wrap=elem('div','chartbox'),svg=svgEl('svg',{viewBox:'0 0 '+W+' '+H,role:'img','aria-label':'Individual damage hits and observed skill uses in a '+seconds+'-second window'}),tip=elem('div','tip');tip.hidden=true;wrap.append(svg,tip);body.append(wrap);const legend=elem('div','legend');legend.append(elem('span','','● Damage hit'),elem('span','','◆ Observed use'));body.append(legend);const sample=elem('div','note');body.append(sample);
const rows=elem('div','skills');rows.append(elem('div','skills-title','Skill breakdown · select a skill to highlight its hits'));const enabled=new Set(p.skills.map(s=>s.id));let s={player:p,card,svg,wrap,tip,sample,enabled,skillRows:[],pointerMoved:false};for(const sk of p.skills){
  const row=elem('div','skill-row'+(sk.excluded?' unscored':'')),button=elem('button','skill-filter'),swatch=elem('span','swatch'),label=elem('span','skill-name',sk.name);
  swatch.style.background=colorsBySkill.get(sk.id);if(sk.excluded){swatch.classList.add('excluded-swatch');label.title='Excluded from leaderboard scoring';}button.append(swatch,label);button.title='Highlight '+sk.name+' hits';button.setAttribute('aria-pressed','false');
  button.addEventListener('click',()=>selectSkill(sections.indexOf(s),sk.id));
  const visibility=elem('button','skill-visibility','◉');visibility.title='Show or hide '+sk.name+' markers';visibility.setAttribute('aria-label',visibility.title);
  visibility.addEventListener('click',()=>{if(enabled.has(sk.id)){enabled.delete(sk.id);visibility.dataset.off='true';visibility.setAttribute('aria-pressed','false');}else{enabled.add(sk.id);visibility.dataset.off='false';visibility.setAttribute('aria-pressed','true');}renderAll();hideTips();});
  const total=elem('div','skill-num',n(sk.damage));
  const greatest=elem('button','skill-highest',n(sk.largest));greatest.title='Show largest and smallest individual hits';
  const options=elem('div','hit-options');options.hidden=true;options.style.gridColumn='1 / -1';
  const ordered=p.events.filter(e=>e.kind==='hit'&&e.skillId===sk.id).slice().sort((a,b)=>Number(b.damage)-Number(a.damage)||a.t-b.t);
  const chosen=ordered.slice(0,5);if(ordered.length&&ordered[ordered.length-1]&&!chosen.includes(ordered[ordered.length-1]))chosen.push(ordered[ordered.length-1]);
  for(let i=0;i<chosen.length;i++){const hit=chosen[i],pick=elem('button','',i===chosen.length-1&&i>=5?'Lowest: '+n(hit.damage):'#'+(i+1)+': '+n(hit.damage));pick.title='Locate hit at '+sec(hit.t)+'s';pick.addEventListener('click',()=>selectHit(sections.indexOf(s),hit));options.append(pick);}
  greatest.addEventListener('click',()=>{options.hidden=!options.hidden;});
  const detail=elem('div','skill-num',sk.hits+' hit'+(sk.hits===1?'':'s'));if(sk.observedUses)detail.append(elem('div','muted',sk.observedUses+' observed use'+(sk.observedUses===1?'':'s')));
  row.append(button,visibility,total,greatest,detail,options);rows.append(row);s.skillRows.push({button,skillId:sk.id});
}body.append(rows);card.append(body);$('players').append(card);sections.push(s);attachGestures(s);}
// Previews are fixed at the full selected window and share a damage scale. The
// detail charts retain independent skill/hit selection and synchronized zoom.
const previewMax=d.players.reduce((m,p)=>p.events.reduce((v,e)=>e.kind==='hit'?Math.max(v,e.damage||0):v,m),1);
function makePreview(p,i){const color=playerColors[i%playerColors.length],b=elem('button','preview');b.type='button';b.style.setProperty('--player-color',color);b.setAttribute('aria-pressed','false');b.title='Select '+p.name+' · '+n(p.damage)+' damage · '+n(p.hits)+' hits'+(d.personalComparison?' · '+p.sessionName+' · '+recordedDate(p.sessionStartMs):'');b.setAttribute('aria-label','Select '+p.name);b.append(elem('div','rank',d.personalComparison?(d.comparisonMode==='mixed'?p.arcanaName:'Personal best'):'#'+p.rank+(d.comparisonMode==='mixed'?' · '+p.arcanaName:'')),elem('div','name',p.name),elem('div','value',p.damage>=1e6?(p.damage/1e6).toFixed(2)+'m':n(p.damage)),elem('div','meta',n(p.hits)+' hits · '+n(p.damage/seconds)+' DPS'));
 const svg=svgEl('svg',{viewBox:'0 0 180 92','aria-hidden':'true'});svg.append(svgEl('path',{d:'M8 7 V78 H173 M8 42 H173',fill:'none',stroke:'#526781','stroke-width':'.8'}));const hits=p.events.filter(e=>e.kind==='hit');const step=Math.max(1,Math.ceil(hits.length/600));for(let j=0;j<hits.length;j++){const e=hits[j];if(j%step&&!e.excluded)continue;const x=8+165*e.t/WINDOW,y=78-70*(e.damage||0)/previewMax;svg.append(svgEl('circle',{cx:x,cy:y,r:2.8,fill:e.excluded?'#647184':color,stroke:e.excluded?'#ff6969':'none','stroke-width':'.8'}));if(e.excluded)svg.append(svgEl('line',{x1:x-2,y1:y-2,x2:x+2,y2:y+2,stroke:'#ff6969','stroke-width':'.8'}),svgEl('circle',{cx:x,cy:y,r:1.15,fill:color}));}b.append(svg);if(d.personalComparison)b.append(elem('div','meta',Number.isFinite(p.sessionStartMs)&&p.sessionStartMs>0?new Date(p.sessionStartMs).toLocaleDateString():'Not recorded'));b.addEventListener('click',()=>togglePlayer(i));$('previews').append(b);previews.push(b);}
const abbreviations=new Map(),usedAbbr=new Set();
for(const sk of d.players.flatMap(p=>p.skills)){if(sk.excluded||!sk.hits||abbreviations.has(sk.name)||sk.name.length<=10)continue;let ab=sk.name.split(/[^A-Za-z0-9]+/).filter(Boolean).map(w=>w[0].toUpperCase()).join('');if(ab.length<2)continue;const base=ab;let i=2;while(usedAbbr.has(ab))ab=base+i++;usedAbbr.add(ab);abbreviations.set(sk.name,ab);}
const skillIconData=JSON.parse($('skill-icons').textContent),skillByName=new Map(d.players.flatMap(p=>p.skills).map(s=>[s.name,s.id]));
function skillIcon(id,name){const src=skillIconData[id];if(!src)return null;const img=elem('img','skill-icon');img.src=src;img.alt='';img.title=name;return img;}
function abbrevNode(name,table=false,id=skillByName.get(name)){const t=elem('span','skill-token');t.title=name;const img=skillIcon(id,name);if(img)t.append(img);const short=elem('span','skill-short'+(abbreviations.has(name)?' abbr':''),abbreviations.get(name)||name);t.append(short);if(table)t.append(elem('span','skill-full',name));return t;}
function makeSkillKey(p){const key=elem('section','skill-key');key.append(elem('strong','skill-key-title','Skill key'));const items=elem('div','skill-key-items');const names=new Set([...d.players[p.a].skills,...d.players[p.b].skills].filter(s=>!s.excluded&&s.hits).map(s=>s.name));for(const [name,ab] of abbreviations){if(!names.has(name))continue;const entry=elem('span','skill-key-entry');entry.append(abbrevNode(name),elem('span','',name));items.append(entry);}key.append(items);return items.children.length?key:null;}
// Replace exact full skill names in existing descriptive findings without
// replacing a selected player's name, or injecting untrusted HTML.
const noteTokens=[...new Set([...abbreviations.keys(),...d.players.map(p=>p.name)])].sort((a,b)=>b.length-a.length);
function compactNote(note){const item=elem('div','finding');let i=0,buffer='';while(i<note.length){const token=noteTokens.find(t=>t&&note.startsWith(t,i)&&(!i||!/[A-Za-z0-9]/.test(note[i-1]))&&(!note[i+t.length]||!/[A-Za-z0-9]/.test(note[i+t.length])));if(!token){buffer+=note[i++];continue;}if(buffer){item.append(document.createTextNode(buffer));buffer='';}item.append(d.players.some(p=>p.name===token)?document.createTextNode(token):abbrevNode(token));i+=token.length;}if(buffer)item.append(document.createTextNode(buffer));return item;}
const skillName=id=>d.players.flatMap(p=>p.skills).find(s=>s.id===id)?.name||'Skill '+id;
function sequenceNode(ids){const r=elem('span','');ids.forEach((id,i)=>{if(i)r.append(document.createTextNode(' → '));r.append(abbrevNode(skillName(id),false,id));});return r;}
function chosenTrends(){const map=new Map();for(const i of overlayVisible)for(const seq of d.analysis.sequenceEvidence[i]){const key=seq.skills.join(','),r=map.get(key)||{skills:seq.skills,counts:[],gaps:[]};r.counts.push({name:d.players[i].name,count:seq.gaps.length});for(const g of seq.gaps)r.gaps.push(g);map.set(key,r);}const med=values=>{values.sort((a,b)=>a-b);return (values[Math.floor((values.length-1)/2)]+values[Math.floor(values.length/2)])/2;};return [...map.values()].filter(r=>r.counts.length>=2).sort((a,b)=>b.counts.length-a.counts.length||b.gaps.length-a.gaps.length||a.skills.join(',').localeCompare(b.skills.join(','))).slice(0,8).map(r=>({...r,medianGapsMs:[med(r.gaps.map(g=>g[0])),med(r.gaps.map(g=>g[1]))]}));}
let currentPair=null,contextExpanded=false;
// The Set preserves click order; keep canonical evidence and player colors
// indexed by the original export order. Reverse only the displayed pair.
function orientedPair(p,left){if(p.a===left)return p;return {...p,a:p.b,b:p.a,
 skills:p.skills.map(s=>({...s,aDamage:s.bDamage,bDamage:s.aDamage,aHits:s.bHits,bHits:s.aHits,aMedian:s.bMedian,bMedian:s.aMedian,aSamples:s.bSamples,bSamples:s.aSamples})),
 segments:p.segments?.map(m=>({...m,a:m.b,b:m.a})),
 peak:p.peak?{a:p.peak.b,b:p.peak.a}:undefined,
 mixedMatches:p.mixedMatches?.map(m=>({...m,a:m.b,b:m.a})),
 conditions:p.conditions.map(c=>({...c,a:c.b,b:c.a,aPresent:c.bPresent,bPresent:c.aPresent,delta:c.delta==null?null:-c.delta}))};}
function playerColor(i){return playerColors[i%playerColors.length];}
function colorName(el,i){el.style.color=playerColor(i);return el;}
function damageLead(el,a,b,p){const gap=Math.abs(a-b),winner=a>b?p.a:b>a?p.b:null;el.textContent=n(gap);el.classList.add('damage-lead');el.style.fontVariantNumeric='tabular-nums';if(winner!==null){el.style.color=playerColor(winner);el.title=d.players[winner].name+' leads by '+n(gap)+' damage';}else el.title='Equal damage';el.setAttribute('aria-label',el.title);return el;}
const contextIcons=JSON.parse($('context-icons').textContent);
function contextIcon(name){const key=name.replace(/^(Enemy|Player) · /,'');const src=contextIcons[key];if(!src)return elem('span','context-icon-fallback',name.slice(0,2));const img=elem('img','context-icon');img.src=src;img.alt=name;img.title=name;return img;}
function renderContext(panel,p,pa,pb){
 if(!p.conditions?.length){panel.hidden=true;return;}
 const toggle=elem('button','context-toggle');toggle.type='button';panel.classList.toggle('expanded',contextExpanded);
 function updateToggle(){toggle.setAttribute('aria-expanded',String(contextExpanded));toggle.textContent='Buff / debuff '+(contextExpanded?'‹':'›');toggle.title=contextExpanded?'Compact icons':'Expand effect names';}
 updateToggle();toggle.addEventListener('click',()=>{contextExpanded=!contextExpanded;panel.classList.toggle('expanded',contextExpanded);updateToggle();});panel.append(toggle);
 const w=elem('div','analysis-scroll'),t=elem('table','context-table'),h=elem('tr','');for(const [i,x] of ['Effect',pa.name,pb.name].entries()){const th=elem('th','',x);if(i===1||i===2)colorName(th,i===1?p.a:p.b);th.title=x;h.append(th);}t.append(h);
 const conditions=p.conditions,find=name=>conditions.find(c=>c.name===name),consumed=new Set();
 function labelCell(name,icons,qualifier=''){const cell=elem('td','context-label-cell'),label=elem('div','context-label');cell.title=name+(qualifier?' · '+qualifier:'');for(const icon of icons)label.append(contextIcon(icon));label.append(elem('span','context-label-text',name));cell.append(label);if(qualifier)cell.append(elem('span','context-qualifier',qualifier));return cell;}
 function durationCell(v,present){const absent=present===false||v===0,full=v===seconds;const cell=elem('td',full?'full-uptime':absent?'muted':v==null?'unknown-strength':'',absent?'—':v==null?'?':full?'✓':v<0.05?'<0.1s':v.toFixed(1)+'s');cell.title=absent?'No recorded effect in this burst':v==null?'Recorded duration not established':full?'Recorded active for the full '+seconds+'-second window':v+' seconds within the burst';cell.setAttribute('aria-label',cell.title);return cell;}
 function durationRow(c){const row=elem('tr',c.significant?'condition-difference':'');row.dataset.effect=c.name;const scope=c.name.startsWith('Enemy · ')?'Enemy':c.name.startsWith('Player · ')?'Player':'';row.append(labelCell(c.name,[c.name],scope),durationCell(c.a,c.aPresent),durationCell(c.b,c.bPresent));t.append(row);}
 const aspects=['Might','Fortification','Swiftness','Reversal'];
 const groups=[{name:'Pet debuffs',names:['Purrling','Pet Lightning','KartRider Balloon']},{name:'Brio',names:['Brio · Protection','Brio · Magic Protection']},...['Enemy','Player'].map(scope=>({name:scope+' · Fateweaver',names:aspects.map(a=>scope+' · Aspect of '+a),scope}))];
 function renderGroup(g){
   const rows=g.names.map(name=>find(name)||{name,a:pa.context?.groupedConditions?0:null,b:pb.context?.groupedConditions?0:null,significant:false});
   // Fateweaver may condense independently on each side: all four full or
   // all four absent. Mixed, partial or unknown evidence stays individual.
   const uniform=k=>rows.every(c=>c[k]===seconds)?seconds:rows.every(c=>c[k]===0)?0:null;
   const a=uniform('a'),b=uniform('b');
   const compact=g.scope?a!==null&&b!==null:a===seconds&&b===seconds;
   if(compact){const row=elem('tr',a!==b?'condition-difference':'');row.dataset.effect=g.name;row.append(labelCell(g.name,g.scope?['Fateweaver']:g.names,g.scope||''),durationCell(a),durationCell(b));t.append(row);}else for(const c of rows)durationRow(c);
   for(const name of g.names)consumed.add(name);
 }
 const songIds={'Battlefield Overture':680,Vivace:192,'March Song':193,'Enduring Melody':681};
 const songFor=(player,name)=>player.context?.music?.find(m=>m.id===songIds[name]);
 function appendUptime(cell,song){if(song&&song.coveredMs<WINDOW){const seconds=song.coveredMs/1000;cell.append(elem('div','context-qualifier',seconds<0.05?'<0.1s':seconds.toFixed(1)+'s'));cell.title+=' · '+seconds+'s recorded active within burst';}}
 function strength(c,k){const v=c?.[k];return c?.[k+'Present']===false?'—':v==null?'?':v.toFixed(1)+'%';}
 function metricCoverage(player,c){const song=songFor(player,c.name),metric=song?.metrics?.find(m=>m.label+' %'===c.measure);return metric&&metric.coveredMs<song.coveredMs?metric.coveredMs/1000:null;}
 function musicCell(c,k,player){const text=strength(c,k),cell=elem('td',text==='—'?'muted':text==='?'?'unknown-strength':'');cell.append(elem('div','context-value',text));cell.title=c.name+' · '+c.measure+' · '+(text==='—'?'No recorded effect':text==='?'?'Unknown strength':text+' recorded strength');const known=metricCoverage(player,c);if(known!==null)cell.append(elem('div','context-qualifier',known.toFixed(1)+'s known'));appendUptime(cell,songFor(player,c.name));return cell;}
 for(const c of conditions){
   if(consumed.has(c.name))continue;
   const group=groups.find(g=>g.names.includes(c.name));if(group){renderGroup(group);continue;}
   if(c.name==='Enduring Melody'){
     consumed.add(c.name);const metrics=conditions.filter(m=>m.name===c.name),row=elem('tr',metrics.some(m=>m.significant)?'condition-difference':'');row.dataset.effect=c.name;row.append(labelCell(c.name,[c.name],'D/P · MD/MP'));
     for(const [k,player] of [['a',pa],['b',pb]]){const absent=metrics.every(m=>m[k+'Present']===false),cell=elem('td',absent?'muted':'');if(absent){cell.textContent='—';cell.title='No recorded effect in this burst';}else{const value=name=>{const v=metrics.find(m=>m.measure===name)?.[k];return v==null?'?':v.toFixed(1);};cell.append(elem('div','context-value',value('Defense')+'/'+value('Protection')),elem('div','context-value muted',value('Magic Defense')+'/'+value('Magic Protection')));cell.title='Recorded protective values: Defense / Protection; Magic Defense / Magic Protection (provisional mapping)';appendUptime(cell,songFor(player,c.name));}row.append(cell);}t.append(row);continue;
   }
   if(c.name==='Vivace'||c.name==='Battlefield Overture'){
     consumed.add(c.name);const metrics=conditions.filter(m=>m.name===c.name),viv=c.name==='Vivace',name=viv?'Vivace':'BFO';
     const primary=metrics.filter(m=>m.measure!=='Bonus damage %'),keys=viv?['LSMA','MFCP']:['MCMBAMAX'];
     const full=primary.length===keys.length&&primary.every(m=>['a','b'].every(k=>m[k]!=null&&m[k+'Present']!==false))&&[pa,pb].every(player=>{const song=songFor(player,c.name);return song?.coveredMs===WINDOW&&keys.every(key=>song.metrics.find(m=>m.key===key)?.coveredMs===WINDOW);});
     const qualifier=m=>m.measure==='Magic attack %'?'MA':m.measure==='Casting speed %'?'CS':m.measure==='Bonus damage %'?'BD':'ATK';
     if(!viv||full){const row=elem('tr',metrics.some(m=>m.significant)?'condition-difference':'');row.dataset.effect=c.name;row.append(labelCell(name,[c.name],metrics.map(qualifier).join(' / ')));for(const [k,player] of [['a',pa],['b',pb]]){const cell=elem('td','');if(metrics.every(m=>m[k+'Present']===false)){cell.textContent='—';cell.title='No recorded effect';}else{for(const m of metrics){const v=strength(m,k),line=elem('div','context-value',v);line.title=m.measure;line.setAttribute('aria-label',m.measure+': '+v);cell.append(line);const known=metricCoverage(player,m);if(known!==null)cell.append(elem('div','context-qualifier',known.toFixed(1)+'s known'));}cell.title=metrics.map(m=>m.measure+': '+strength(m,k)).join(' · ');appendUptime(cell,songFor(player,c.name));}row.append(cell);}t.append(row);}
     else for(const m of metrics){const row=elem('tr',m.significant?'condition-difference':'');row.dataset.effect=c.name+' '+m.measure;row.append(labelCell(name,[c.name],qualifier(m)),musicCell(m,'a',pa),musicCell(m,'b',pb));t.append(row);}continue;
   }
   if(c.measure.endsWith('(s)')){durationRow(c);continue;}
   const row=elem('tr',c.significant?'condition-difference':'');row.dataset.effect=c.name;row.append(labelCell(c.name==='Battlefield Overture'?'BFO':c.name,[c.name]),musicCell(c,'a',pa),musicCell(c,'b',pb));t.append(row);
 }
 w.append(t);panel.append(w,elem('p','context-legend','✓ full '+seconds+'s · — absent · ? unknown. ATK: max attack · MA: magic attack · CS: casting speed · BD: bonus damage. D/P · MD/MP: defense/protection · magic defense/protection.'));
}

function navButton(label,fn){const b=elem('button','',label);b.type='button';b.addEventListener('click',fn);return b;}
function renderSegments(panel,p){
 const section=elem('section','pattern-block segment-section'),matches=seconds===10?[]:(p.segments||[]);section.append(elem('h4','','10-second comparisons'));
 const nav=elem('div','pattern-nav'),content=elem('div','segment-content');section.append(nav,content);
 const modes=matches.map((m,i)=>({label:i===0?'Aligned · closest':'Aligned · '+(i+1),m,index:i,peak:false}));if(p.peak)modes.push({label:'Highest damage',m:p.peak,index:0,peak:true});
 const buttons=[];function show(index){const mode=modes[index];if(!mode)return;buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===index)));content.replaceChildren();content.append(elem('p','muted',mode.peak?'Each player’s highest-damage 10s within their burst.':'Similar recorded hit patterns; one-second columns have no internal order.'),draw(mode.m,mode.index,mode.peak));}
 const time=ms=>Number((ms/1000).toFixed(3))+'s';
 function draw(m,index,peak){const card=elem('div','segment-match');const head=elem('div','segment-head');head.append(elem('strong','',peak?'Highest damage · individual windows':index===0?'Closest match':'Additional match '+index),elem('span','muted',peak?'Each player’s strongest 10s':m.matched+' matched skill-time observations · '+m.a.observations+' / '+m.b.observations));card.append(head);
 const scroll=elem('div','segment-scroll'),ticks=elem('div','segment-grid');for(let j=0;j<10;j++)ticks.append(elem('span','segment-tick',j+'–'+(j+1)+'s'));scroll.append(ticks);
 for(const [side,i] of [['a',p.a],['b',p.b]]){const seg=m[side],line=elem('div','segment-line');line.dataset.player=String(i);line.append(colorName(elem('strong','',d.players[i].name),i),elem('span','',time(seg.startMs)+'–'+time(seg.endMs)),elem('span','muted',n(seg.damage)+' dmg · '+seg.hits+' hits'));scroll.append(line);const grid=elem('div','segment-grid');for(const [j,bin] of seg.bins.entries()){const cell=elem('div','segment-cell'+(bin.hits?'':' empty'));cell.style.borderTopColor=playerColor(i);cell.title=time(seg.startMs+j*1000)+'–'+time(seg.startMs+(j+1)*1000)+' · '+n(bin.damage)+' damage';if(!bin.hits)cell.textContent='—';for(const sk of bin.skills){const label=elem('span','segment-skill');label.append(abbrevNode(skillName(sk.id),false,sk.id),document.createTextNode(sk.hits>1?' ×'+sk.hits:''));cell.append(label);}grid.append(cell);}scroll.append(grid);}
 card.append(scroll);return card;}
 for(const [i,mode] of modes.entries()){const b=navButton(mode.label,()=>show(i));buttons.push(b);nav.append(b);}show(0);panel.append(section);
}
function renderFindingEvidence(root,finding,p){
 root.replaceChildren();root.append(elem('h4','','Recorded timeline · 0–'+seconds+'s'));
 if(finding.kind==='sequence')root.append(sequenceNode(finding.skills));
 for(const i of finding.players||[p.a,p.b]){
  const ev=d.analysis.patternEvidence?.[i],color=playerColor(i),first=finding.kind==='first';
  const points=first?(ev?.firstHits||[]).filter(([id])=>finding.skills.includes(id)).sort((a,b)=>a[1]-b[1]):[];
  const spans=first?points.map(([id,t])=>[t,t]):new Map(ev?.occurrences||[]).get(finding.skills.join(','))||[];
  const row=elem('div','evidence-row'),head=elem('div','evidence-summary');head.append(colorName(elem('strong','',d.players[i].name),i),elem('span','',spans.length+(first?' first hits':' occurrences')));row.append(head);
  const svg=svgEl('svg',{viewBox:'0 0 620 62',role:'img','aria-label':d.players[i].name+' recorded '+(first?'first hits':'sequence occurrences')});const x=t=>12+596*Math.max(0,Math.min(WINDOW,t))/WINDOW;
  svg.append(svgEl('rect',{x:12,y:10,width:596,height:28,rx:4,fill:'#223348'}));
  for(let t=0;t<=seconds;t+=5){svg.append(svgEl('line',{x1:x(t*1000),x2:x(t*1000),y1:10,y2:41,stroke:'#506884','stroke-width':'.8'}));const label=svgEl('text',{x:x(t*1000),y:54,fill:'#b6c9df','font-size':10,'text-anchor':t===0?'start':t===seconds?'end':'middle'});label.textContent=t+'s';svg.append(label);}
  for(const [j,[a,b]] of spans.entries()){const y=14+(j%3)*8,mark=a===b?svgEl('circle',{cx:x(a),cy:y,r:3,fill:color}):svgEl('line',{x1:x(a),x2:x(b),y1:y,y2:y,stroke:color,'stroke-width':5,'stroke-linecap':'round'}),tip=svgEl('title',{});tip.textContent=(first?skillName(points[j][0])+' · ':'')+(a/1000).toFixed(3)+'s'+(b!==a?'–'+(b/1000).toFixed(3)+'s':'');mark.append(tip);svg.append(mark);}
  row.append(svg);const text=first?points.map(([id,t])=>skillName(id)+' '+(t/1000).toFixed(3)+'s').join(' · '):spans.map(([a,b])=>(a/1000).toFixed(3)+'–'+(b/1000).toFixed(3)+'s').join(' · ');row.append(elem('div','evidence-times',text||'Not recorded in this window'));root.append(row);
 }
 root.append(elem('p','muted','Highlights mark observed hits or ordered hit spans, not casts.'));
}
function renderFindings(panel,p){
 const findings=(p.patternFindings||[]).map(f=>({...f,note:p.notes[f.noteIndex]}));
 const trends=chosenTrends();for(const t of trends)findings.push({kind:'sequence',skills:t.skills,players:[...overlayVisible],note:'Shared sequence: '+t.skills.map(skillName).join(' → ')+' · '+t.counts.map(c=>c.name+' ×'+c.count).join(' · ')+' · Median gaps '+t.medianGapsMs.map(ms=>(ms/1000).toFixed(2)+'s').join(' / ')});
 const section=elem('section','pattern-block');section.append(elem('h4','','Sequence findings'),elem('p','muted','Shared sequences: selected players only.'));
 if(!findings.length){section.append(elem('p','muted','No material hit-order or shared sequence findings in these windows.'));panel.append(section);return;}
 const nav=elem('div','pattern-nav'),body=elem('div','finding-body'),evidence=elem('div','finding-evidence');section.append(nav,body,evidence);let index=0,all=false;
 const individual=navButton('Individual',()=>{all=false;render();}),viewAll=navButton('View all',()=>{all=true;render();}),prev=navButton('‹ Previous',()=>{index=Math.max(0,index-1);render();}),next=navButton('Next ›',()=>{index=Math.min(findings.length-1,index+1);render();}),counter=elem('span','finding-index');nav.append(individual,viewAll,prev,counter,next);
 function render(){individual.setAttribute('aria-pressed',String(!all));viewAll.setAttribute('aria-pressed',String(all));prev.disabled=index===0;next.disabled=index===findings.length-1;counter.textContent=(index+1)+' / '+findings.length;body.replaceChildren();if(all){const list=elem('div','finding-list');for(const [i,f] of findings.entries()){const b=navButton('',()=>{index=i;render();});b.className='finding-choice';b.setAttribute('aria-pressed',String(i===index));b.append(compactNote(f.note));list.append(b);}body.append(list);}else{const focus=elem('div','finding-focus');focus.append(compactNote(findings[index].note));body.append(focus);}renderFindingEvidence(evidence,findings[index],p);}
 render();panel.append(section);
}

function makeAnalysis(){
 const root=$('analysis-body'),a=d.analysis;root.replaceChildren();if(!a)return;
 const order=[...overlayVisible],pairs=[];for(let left=0;left<order.length;left++)for(let right=left+1;right<order.length;right++){const x=order[left],y=order[right],i=a.pairs.findIndex(p=>(p.a===x&&p.b===y)||(p.a===y&&p.b===x));if(i>=0)pairs.push({p:orientedPair(a.pairs[i],x),i});}
 if(!pairs.length){currentPair=null;root.append(elem('p','muted',d.personalComparison?'Select at least two recordings above to compare.':'Select at least two players above to compare.'));return;}
 if(!pairs.some(x=>x.i===currentPair)){const prior=pairs.find(x=>chosenPair&&chosenPair.every(k=>[keyFor(d.players[x.p.a]),keyFor(d.players[x.p.b])].includes(k)));currentPair=(prior||pairs[0]).i;}
 const picker=elem('div','pair-select'),select=elem('select','');select.setAttribute('aria-label','Player pair');for(const {p,i} of pairs){const option=elem('option','',d.players[p.a].name+' vs '+d.players[p.b].name);option.value=String(i);select.append(option);}select.value=String(currentPair);picker.append(elem('strong','','Compare'),select);root.append(picker);
 select.addEventListener('change',()=>{currentPair=Number(select.value);const selected=a.pairs[currentPair];chosenPair=[keyFor(d.players[selected.a]),keyFor(d.players[selected.b])];makeAnalysis();$('analysis-body').querySelector('select').focus();});
 const p=pairs.find(x=>x.i===currentPair).p,pa=d.players[p.a],pb=d.players[p.b];chosenPair=[keyFor(pa),keyFor(pb)];
 const key=makeSkillKey(p);if(key&&d.comparisonMode!=='mixed')root.append(key);
 const score=elem('div','comparison-score');for(const i of [p.a,p.b]){const player=d.players[i],box=elem('div','');box.append(colorName(elem('small','',player.name),i),...(d.comparisonMode==='mixed'?[elem('div','muted',player.arcanaName)]:[]),elem('div','value',n(player.damage)));score.append(box);}const gapBox=elem('div','');gapBox.append(elem('small','','Δ damage'),damageLead(elem('div','value'),pa.damage,pb.damage,p));score.append(gapBox);root.append(score);
 const heading=({rotation:'Rotation differences',conditions:'Buff & debuff differences',gear:'Gear / build difference',damage:'Damage differences',none:'Comparison summary'})[p.focus]||'Comparison summary';
 const layout=elem('div','analysis-layout'),skillPanel=elem('section','analysis-main'),contextPanel=elem('aside','context-panel');layout.append(skillPanel,contextPanel);root.append(layout);skillPanel.append(elem('h3','',d.comparisonMode==='mixed'?'Similar damage patterns':heading));
 if(d.comparisonMode==='mixed'){
   const matches=p.mixedMatches||[];
   skillPanel.append(elem('p','muted','Recorded hits only. Similar timing or damage does not imply equivalent skills or rotations.'));
   if(!matches.length)skillPanel.append(elem('p','muted','No sufficiently similar material skill patterns in these windows.'));
   else {
     const wrap=elem('div','analysis-scroll'),table=elem('table','skill-table mixed-table'),header=elem('tr','');
     header.append(colorName(elem('th','',pa.name),p.a),colorName(elem('th','',pb.name),p.b),elem('th','','Δ damage'));table.append(header);
     for(const m of matches){
       const caption=elem('tr',''),label=elem('td','muted',[m.timing?'Similar hit frequency & timing':'',m.damage?'Similar total damage':''].filter(Boolean).join(' · '));label.colSpan=3;label.style.textAlign='left';caption.append(label);table.append(caption);
       const row=elem('tr','');for(const s of [m.a,m.b]){const cell=elem('td','');const icon=skillIcon(s.id,s.name);if(icon)cell.append(icon,document.createTextNode(' '));cell.append(elem('strong','',s.name),elem('div','value',n(s.damage)),elem('div','muted',n(s.hits)+' hits'));row.append(cell);}row.append(damageLead(elem('td',''),m.a.damage,m.b.damage,p));table.append(row);
     }wrap.append(table);skillPanel.append(wrap);
   }
   renderContext(contextPanel,p,pa,pb);return;
 }
 // A single side-by-side skill table communicates raw hit differences without
 // repeating the same numbers in a paragraph for every skill.
 const wrap=elem('div','analysis-scroll'),table=elem('table','skill-table'),header=elem('tr','');for(const [i,text] of ['Skill',pa.name,pb.name,'Δ damage'].entries()){const th=elem('th','',text);if(i===1||i===2)colorName(th,i===1?p.a:p.b);header.append(th);}table.append(header);
 for(const s of p.skills){const material=Math.abs(s.aHits-s.bHits)>=2&&Math.abs(s.aHits-s.bHits)>=.25*Math.max(s.aHits,s.bHits)||((s.aHits===0)!==(s.bHits===0))&&(s.aDamage>=.1*pa.damage||s.bDamage>=.1*pb.damage);const row=elem('tr','');const label=elem('td','');label.append(abbrevNode(s.name,true,s.id));row.append(label);for(const k of ['a','b']){const td=elem('td','',n(s[k+'Damage']));td.append(elem('div',material&&s[k+'Hits']>s[k==='a'?'bHits':'aHits']?'hit-difference':'muted',s[k+'Hits']+' hits'));if(s[k+'Median']!==null)td.append(elem('div','muted','Med. '+n(s[k+'Median'])+' ('+s[k+'Samples']+')'));row.append(td);}row.append(damageLead(elem('td',''),s.aDamage,s.bDamage,p));table.append(row);}wrap.append(table);skillPanel.append(wrap,elem('small','','Med. = median noncritical hit; number in parentheses = sample count.'));
 const secondary=p.notes.slice(p.rotationNoteCount??(p.focus==='rotation'?p.notes.length:0)).filter(note=>!note.startsWith('Significant difference in '));
 skillPanel.append(elem('h3','','Hit order & sequences'));
 if(p.takeaway)skillPanel.append(elem('p','muted',p.takeaway));
 renderSegments(skillPanel,p);renderFindings(skillPanel,p);
 if(secondary.length){skillPanel.append(elem('h3','',p.secondaryFocus==='gear'?'Gear / build context':'Hit-strength & other findings'));const g=elem('div','secondary-findings');for(const note of secondary)g.append(compactNote(note));skillPanel.append(g);}
 renderContext(contextPanel,p,pa,pb);

}
for(const [i,p] of d.players.entries()){makePreview(p,i);makeSection(p);}$('previews').style.setProperty('--count',d.players.length);
const overlayWrap=$('overlay-wrap');overlaySection={overlay:true,wrap:overlayWrap,svg:$('overlay-chart'),tip:$('overlay-tip'),sample:$('overlay-sample'),events:sections.flatMap((s,i)=>s.player.events.map(e=>({...e,_section:i,_original:e}))),pointerMoved:false};attachGestures(overlaySection);
function updateLegend(){const legend=$('overlay-legend');legend.replaceChildren();for(const i of overlayVisible){const s=sections[i],b=elem('button','overlay-player'),dot=elem('i','player-dot');b.style.setProperty('--player-color',playerColors[i%playerColors.length]);b.append(dot,elem('span','',s.player.name+' ×'));b.setAttribute('aria-pressed','true');b.title='Deselect '+s.player.name;b.addEventListener('click',()=>togglePlayer(i));legend.append(b);}}
let pulseTimer=null,pulseIndex=0,pulseCycles=0,pulseRunning=false;
function stopPulse(){if(pulseTimer!==null)clearTimeout(pulseTimer);pulseTimer=null;pulseRunning=false;for(const b of previews)b.classList.remove('selection-pulse');}
function cancelAutoOpen(){firstSelectionPending=false;stopPulse();}
function syncPulse(){
 if(comparisonPage||overlayVisible.size||!previews.length||document.hidden){stopPulse();return;}
 if(pulseRunning)return;
 pulseRunning=true;pulseIndex=0;pulseCycles=0;
 function step(){
   if(!pulseRunning)return;
   for(const b of previews)b.classList.remove('selection-pulse');
   if(comparisonPage||overlayVisible.size||document.hidden){stopPulse();return;}
   if(pulseIndex===previews.length){pulseIndex=0;pulseCycles++;}
   if(firstSelectionPending&&pulseCycles>=2){
     cancelAutoOpen();
     // Ranking can differ from export/roster order for each duration.
     const top=d.players.map((p,i)=>({p,i})).sort((a,b)=>a.p.rank-b.p.rank||a.i-b.i).slice(0,2);
     chosenKeys=top.map(({p})=>keyFor(p));restoreSelection();updatePlayers();return;
   }
   previews[pulseIndex++].classList.add('selection-pulse');
   pulseTimer=setTimeout(step,650);
 }
 step();
}
activeController.signal.addEventListener('abort',stopPulse,{once:true});
document.addEventListener('visibilitychange',syncPulse,{signal:activeController.signal});
// Pointer-down wins the race against the final timer even before click/tap.
$('previews').addEventListener('pointerdown',()=>{firstSelectionPending=false;},{signal:activeController.signal});
function updatePlayers(){if(currentPair!==null&&(!overlayVisible.has(d.analysis.pairs[currentPair].a)||!overlayVisible.has(d.analysis.pairs[currentPair].b)))currentPair=null;for(const [i,s] of sections.entries()){const on=overlayVisible.has(i);previews[i].setAttribute('aria-pressed',String(on));s.card.hidden=!on||comparisonPage;}const detail=$('players'),ordered=[...overlayVisible].map(i=>sections[i].card);const visibleOrder=[...detail.children].filter(card=>ordered.includes(card));if(ordered.some((card,i)=>card!==visibleOrder[i]))for(const card of ordered)detail.append(card);if(selectedSkill&&!overlayVisible.has(selectedSkill.section))selectedSkill=null;if(selectedHit&&!overlayVisible.has(selectedHit.section))selectedHit=null;$('overlay-view').hidden=comparisonPage||!overlayVisible.size;$('players').hidden=comparisonPage||!overlayVisible.size;$('analysis').hidden=!comparisonPage;$('selection-bar').hidden=comparisonPage||(!selectedSkill&&!selectedHit);updateLegend();if(comparisonPage)makeAnalysis();hideTips();renderAll();syncPulse();}
function togglePlayer(i){cancelAutoOpen();const k=keyFor(d.players[i]);if(overlayVisible.has(i)){overlayVisible.delete(i);chosenKeys=chosenKeys.filter(x=>x!==k);}else{overlayVisible.add(i);if(!chosenKeys.includes(k))chosenKeys.push(k);}updatePlayers();}
function setMode(mode){if(mode==='overlay')cancelAutoOpen();comparisonPage=mode==='overlay';isCompare=comparisonPage;$('overlay-mode').setAttribute('aria-pressed',String(comparisonPage));$('side-mode').setAttribute('aria-pressed',String(!comparisonPage));updatePlayers();}
$('select-all').addEventListener('click',()=>{cancelAutoOpen();for(const p of d.players)if(!chosenKeys.includes(keyFor(p)))chosenKeys.push(keyFor(p));restoreSelection();updatePlayers();});$('select-none').addEventListener('click',()=>{cancelAutoOpen();chosenKeys=[];overlayVisible.clear();updatePlayers();});$('overlay-mode').addEventListener('click',()=>setMode('overlay'));$('side-mode').addEventListener('click',()=>setMode('side'));
function restoreSelection(){overlayVisible.clear();for(const k of chosenKeys){const i=d.players.findIndex(p=>keyFor(p)===k);if(i>=0)overlayVisible.add(i);}}
restoreSelection();setMode(isCompare?'overlay':'side');
$('clear-skill').addEventListener('click',()=>{selectedSkill=null;renderAll()});
$('clear-hit').addEventListener('click',()=>{selectedHit=null;renderAll()});
$('heading').textContent=d.arcanaName+(d.personalComparison?' · '+d.personalComparison.playerName:'')+' · '+seconds+'s Burst Comparison';document.title='Midir · '+$('heading').textContent;if(d.personalComparison)$('selection-prompt').textContent='Select recordings to compare';$('overlay-heading').textContent='Overlaid '+seconds+'-second windows';$('zoom-label').textContent='0–'+seconds+'s';
if(d.comparisonMode==='mixed')$('analysis').querySelector('.card-header .name').textContent='Damage pattern comparison';$('comparison-subtitle').textContent='Personal Bests · best recorded '+seconds+'-second windows aligned from 0–'+seconds+'s · '+d.timeShiftLabel;if(d.personalComparison)$('comparison-subtitle').textContent+=' · Personal recording ranks are independent per duration';if(d.dateRange){$('comparison-subtitle').textContent+=' · '+(d.dateRange.from||'Earliest')+' – '+(d.dateRange.through||'Latest')+' (recording start; '+d.dateRange.timeZone+')';}
const missing=roster.filter(r=>!d.players.some(p=>keyFor(p)===r.key));$('missing-duration').hidden=!missing.length;$('missing-duration').textContent=missing.length?'No eligible '+seconds+'s record: '+missing.map(r=>r.name).join(', '):'';
if(source.durationWindows){const tabs=$('duration-tabs');tabs.hidden=false;for(const duration of [10,30,60]){const b=elem('button','',duration+'s');b.type='button';b.setAttribute('aria-pressed',String(duration===seconds));b.addEventListener('click',()=>{if(duration!==activeSeconds)mount(duration);});tabs.append(b);}}
$('reset').addEventListener('click',()=>clampWindow(0,WINDOW));document.addEventListener('pointerdown',e=>{if(!e.target.closest('.chartbox'))hideTips();},{signal:activeController.signal});document.addEventListener('keydown',e=>{if(e.key==='Escape')hideTips();},{signal:activeController.signal});renderAll();
}
mount(activeSeconds);
})();</script></body></html>`;
}

/** Fetch only local registry raster icons when exporting; embed them in the
 * standalone report. Missing assets never prevent an evidence export. */
export async function loadBurstSkillIcons(players:ComparisonPlayer[], registry:Record<number,{iconUrl?:string}>):Promise<Record<number,string>> {
  const ids=[...new Set(players.flatMap(p=>p.skills.map(s=>s.id)))];
  const result:Record<number,string>={},controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),4000);
  try{await Promise.all(ids.map(async id=>{const path=registry[id]?.iconUrl;
    if(!path||!/^\/images\/[A-Za-z0-9_./%-]+\.(?:png|jpe?g|webp|gif)$/i.test(path)||path.includes('..'))return;
    try{const response=await fetch(path,{signal:controller.signal});if(!response.ok)return;const blob=await response.blob();if(blob.size>128000||!/^image\/(?:png|jpeg|webp|gif)$/.test(blob.type))return;
      const url=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=reject;reader.readAsDataURL(blob);});result[id]=url;
    }catch{/* text fallback */}
  }));}finally{clearTimeout(timer);}return result;
}

export function downloadBurstComparisonHTML(arcanaName: string, players: ComparisonPlayer[], dateRange?: BurstDateRange, skillIcons:Record<number,string>={}, windows?: ComparisonWindows, personal?:PersonalComparison, selectedPlayerCount?: number): void {
  const html = buildBurstComparisonHTML(arcanaName, players, dateRange,skillIcons,windows,personal);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  const entries = windows ? [...windows[10], ...windows[30], ...windows[60]] : players;
  const count = personal ? 1 : selectedPlayerCount ?? new Set(entries.map(p => normalizeBurstPlayerName(p.name))).size;
  link.download = burstExportFilename(arcanaName, count, entries[0]?.timeShiftCategory || 'without-time-shift', 'html');
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
