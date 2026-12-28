// SQLite client. The browser scorer remains authoritative for calculation.
import type { FightSummary } from '@/protocols';
import type { Session } from '@/types';
import type { ResolvedBurstDateRange } from './burstDateRange';
import { sessionsInBurstRange } from './burstDateRange';
import { BURST_INDEX_VERSION, BURST_DURATIONS, MIXED_BURST_BOARD, burstDuration, burstSessionSignature, computeSessionBursts, newBurstIndex, rankBurstRecords, type BurstRecord, type BurstDuration } from './burstLeaderboard';
import { planBurstDatabaseImport, type ImportSource } from './burstDatabaseMigration';
import type { TimeShiftCategory } from './timeShiftEvidence';

export type DatabaseMode = 'update' | 'rebuild' | 'import' | 'range';
export interface DatabaseStatus { storageAvailable: boolean; recoveryAvailable: boolean; recoveryPending?: boolean; schemaVersion: number; scoringVersion: number; revision?: number; indexedRecordings?: number; updateAllowed: boolean; reason: string; liveSessionReason?: string }
export interface DatabaseSource extends ImportSource { sessionName: string; recordingStartMs: number; recordingId?: string }
export interface DatabaseWinner extends BurstRecord { signature: string; recordingStartMs: number; recordingId?: string }
export interface DatabaseScope { arcana: string; category: TimeShiftCategory; range?: string }
export interface DatabaseRankings { revision: number; windows: Record<'10'|'30'|'60', DatabaseWinner[]>; scope: 'persisted-index'|'historical-workspace' }
export interface DatabaseCatalog { revision: number; entries: ImportSource[] }
export interface DatabaseHistory { revision: number; results: DatabaseWinner[]; nextOffset: number|null; scope: DatabaseRankings['scope'] }
interface Plan { operation: string; revision: number; recordings: DatabaseSource[]; reusable: Record<string,boolean>; mode: DatabaseMode }
interface Finish { revision: number; complete: boolean; remaining: number; range?: string; completed?: number }
export class LeaderboardAPIError extends Error { constructor(public status: number, public code: string, message: string) { super(message); this.name='LeaderboardAPIError'; } }
const rankOrder = (a: BurstRecord,b: BurstRecord) => b.damage-a.damage || a.startMs-b.startMs || a.playerKey.localeCompare(b.playerKey);
const windowKey = (d: BurstDuration) => String(d/1000) as '10'|'30'|'60';
export function databaseUpdateReason(status: DatabaseStatus|null): string {
  if (!status) return 'Leaderboard availability has not been checked.';
  if (status.schemaVersion !== 1 || status.scoringVersion !== BURST_INDEX_VERSION) return 'Leaderboard storage version is incompatible.';
  return status.storageAvailable && status.updateAllowed ? '' : status.reason || 'Leaderboard updates are unavailable.';
}
export class BurstDatabaseClient {
  constructor(private readonly request: typeof fetch = (...args) => fetch(...args)) {}
  private async call<T>(path: string, method='GET', body?: unknown): Promise<T> {
    const response=await this.request('/api/leaderboards'+path,{method,cache:'no-store',credentials:'same-origin',redirect:'error',...(body===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
    let data: any;
    try { data=await response.json(); } catch { throw new LeaderboardAPIError(response.status,'invalid_response','Leaderboard service returned an invalid response.'); }
    if (!response.ok) throw new LeaderboardAPIError(response.status,data?.code||'request_failed',data?.message||'Leaderboard request failed.');
    if (!data || typeof data!=='object') throw new Error('Invalid leaderboard response.');
    return data as T;
  }
  async status(): Promise<DatabaseStatus> { return this.call('/status'); }
  private query(scope: DatabaseScope): URLSearchParams { const q=new URLSearchParams({arcana:scope.arcana,category:scope.category});if(scope.range)q.set('range',scope.range);return q; }
  async rankings(scope: DatabaseScope): Promise<DatabaseRankings> {
    const data=await this.call<DatabaseRankings>('/rankings?'+this.query(scope));
    if (!Number.isSafeInteger(data.revision) || data.revision<0 || data.scope!==(scope.range?'historical-workspace':'persisted-index')) throw new Error('Invalid ranking snapshot.');
    for(const d of BURST_DURATIONS){ const k=windowKey(d), rows=data.windows?.[k]; if(rows!==null&&!Array.isArray(rows))throw new Error('Invalid ranking window.');data.windows[k]=[...(rows||[])].sort(rankOrder); }
    return data;
  }
  async catalog(revision: number, range?: string): Promise<DatabaseCatalog> {
    const q=new URLSearchParams({revision:String(revision)});if(range)q.set('range',range);
    const data=await this.call<DatabaseCatalog>('/catalog?'+q);
    if(data.revision!==revision||!Array.isArray(data.entries))throw new Error('Leaderboard revision changed.');return data;
  }
  async history(scope: DatabaseScope, playerKey: string, duration: BurstDuration, limit=50, offset=0, revision?: number): Promise<DatabaseHistory> {
    const q=this.query(scope); q.set('playerKey',playerKey);q.set('durationMs',String(duration));q.set('limit',String(limit));q.set('offset',String(offset));if(revision!==undefined)q.set('revision',String(revision));
    const data=await this.call<DatabaseHistory>('/history?'+q);if(!Number.isSafeInteger(data.revision)||data.revision<0||(revision!==undefined&&data.revision!==revision)||data.scope!==(scope.range?'historical-workspace':'persisted-index'))throw new Error('Invalid history snapshot.');return {...data,results:data.results||[]};
  }
  async begin(mode: DatabaseMode, revision: number, range?: ResolvedBurstDateRange, rescanRange=false, rescanRecordings: readonly string[]=[]): Promise<Plan> {
    if ((mode==='range')!==!!range || (rescanRange&&mode!=='range')||(rescanRecordings.length>0&&mode!=='update'))throw new Error('Invalid leaderboard operation scope.');
    return this.call('/updates','POST',{mode,revision,scoringVersion:BURST_INDEX_VERSION,...(range&&Number.isFinite(range.startMs)?{fromMs:range.startMs}:{}),...(range&&Number.isFinite(range.endExclusiveMs)?{throughExclusiveMs:range.endExclusiveMs}:{}),...(rescanRange?{rescanRange:true}:{}),...(rescanRecordings.length?{rescanRecordings}:{})});
  }
  async submit(plan: Plan, source: DatabaseSource, revision: number, records: BurstRecord[]|undefined): Promise<{revision:number;remaining:number;completed:number}> {
    return this.call('/updates/'+encodeURIComponent(plan.operation)+'/recordings/'+encodeURIComponent(source.sessionId),'PUT',{revision,scoringVersion:BURST_INDEX_VERSION,signature:source.signature,...(records===undefined?{reuse:true}:{records})});
  }
  async finish(plan: Plan, revision:number): Promise<Finish> { return this.call('/updates/'+encodeURIComponent(plan.operation)+'/finish','POST',{revision}); }
  async cancel(plan: Plan): Promise<void> { await this.call('/updates/'+encodeURIComponent(plan.operation),'DELETE'); }
  async closeRange(range: string): Promise<void> { await this.call('/ranges/'+encodeURIComponent(range),'DELETE'); }
  async recover(): Promise<{reindexRequired:boolean;storageAvailable:boolean}> { return this.call('/recovery','POST',{confirm:true}); }
}

interface RunOptions {
  mode: DatabaseMode; range?: ResolvedBurstDateRange; rescanRange?: boolean; rescanRecordings?: readonly string[]; rawBrowserIndex?: string|null; arcana: ReadonlySet<string>;
  load: (id:string)=>Promise<FightSummary>; progress?: (done:number,total:number,name:string)=>void; cancelled?:()=>boolean;
  // Only invoked after completed publication AND ranking/catalog verification.
  // Caller must compare current localStorage contents with the original raw snapshot before removal.
  migrationVerified?: (raw:string|null)=>void;
}
/** One session at a time. No automatic retries or browser fallback. A failed
 * rebuild/import/range is discarded; an incremental update keeps committed rows. */
export async function runDatabaseUpdate(client:BurstDatabaseClient, options:RunOptions): Promise<Finish> {
  const check=()=>{if(options.cancelled?.())throw new Error('Leaderboard operation cancelled.');};
  check();const status=await client.status();check();const reason=databaseUpdateReason(status);
  if(reason||status.revision===undefined)throw new Error(reason||'Leaderboard revision unavailable.');
  const plan=await client.begin(options.mode,status.revision,options.range,options.rescanRange,options.rescanRecordings);
  let finished=false, revision=plan.revision;
  const migration=options.mode==='import'?newBurstIndex():null;
  try {
    check();
    const byId=new Map(plan.recordings.map(s=>[s.sessionId,s]));
    const checkLive=async()=>{const state=await client.status();check();if(!state.storageAvailable||state.liveSessionReason)throw new Error(state.liveSessionReason||state.reason||"Leaderboard storage unavailable.");};
    const steps=options.mode==='import'?planBurstDatabaseImport(options.rawBrowserIndex??null,plan.recordings,options.arcana):plan.recordings.map(source=>({source,records:undefined}));
    let done=0;
    for(const step of steps){
      check();const source=byId.get(step.source.sessionId)!;options.progress?.(done,steps.length,source.sessionName);
      // Yield between recordings even when reusing cached rows.
      await new Promise<void>(resolve=>setTimeout(resolve,0));check();await checkLive();
      let records=step.records;
      if(options.mode==='range'&&plan.reusable[source.sessionId]===true&&!options.rescanRange)records=undefined;
      else if(records===undefined){ const summary=await options.load(source.sessionId);check();await checkLive();records=computeSessionBursts(summary,source.sessionId,source.sessionName); }
      if(migration){ if(!records)throw new Error('Missing migration records.'); migration.sessions[source.sessionId]={signature:source.signature,records:records.map(r=>({...r,sessionName:source.sessionName}))}; }
      const result=await client.submit(plan,source,revision,records);revision=result.revision;options.progress?.(++done,steps.length,source.sessionName);
    }
    check();const result=await client.finish(plan,revision);finished=true;
    if(!result.complete)throw new Error('Saved recordings changed during the update. Run the operation again.');
    if(migration){
      const catalog=await client.catalog(result.revision);check();
      if(catalog.entries.length!==Object.keys(migration.sessions).length||catalog.entries.some(e=>migration.sessions[e.sessionId]?.signature!==e.signature))throw new Error('Migration catalog verification failed; browser data retained.');
      for(const arcana of [...options.arcana,MIXED_BURST_BOARD])for(const category of ['without-time-shift','with-time-shift'] as const){
        check();const actual=await client.rankings({arcana,category});
        if(actual.revision!==result.revision)throw new Error('Migration revision changed; browser data retained.');
        for(const d of BURST_DURATIONS){const expected=rankBurstRecords(migration,arcana,category,d), rows=actual.windows[windowKey(d)];
          if(rows.length!==expected.length||rows.some((r,i)=>{const e=expected[i];return r.playerKey!==e.playerKey||r.playerName!==e.playerName||r.playerId!==e.playerId||r.sessionId!==e.sessionId||r.arcanaName!==e.arcanaName||r.timeShiftCategory!==e.timeShiftCategory||r.startMs!==e.startMs||r.endMs!==e.endMs||r.damage!==e.damage||r.hits!==e.hits||r.sessionStartMs!==e.sessionStartMs||r.signature!==migration.sessions[e.sessionId].signature;}))throw new Error('Migration ranking verification failed; browser data retained.');
        }
      }
      check();await client.catalog(result.revision);check();options.migrationVerified?.(options.rawBrowserIndex??null);
    }
    return result;
  } finally { if(!finished)try{await client.cancel(plan);}catch{/* expired or already interrupted; never retry writes */} }
}

/** Read only the top five distinct saved recordings per duration from one
 * revision/scope. Known copied recordings share their persistent ID; legacy
 * entries without one can resolve the replay-derived ID, then fall back to
 * the saved filename if no ID is available. Never modify the index. */
export async function personalComparisonHistory(client:BurstDatabaseClient, scope:DatabaseScope, snapshot:DatabaseRankings, playerKey:string, resolveLegacyIdentity?:(record:DatabaseWinner)=>Promise<string|null|undefined>):Promise<DatabaseRankings> {
  if (!playerKey || snapshot.scope !== (scope.range?'historical-workspace':'persisted-index')) throw new Error('Personal comparison scope changed.');
  const windows:DatabaseRankings['windows']={10:[],30:[],60:[]};
  for(const duration of BURST_DURATIONS){
    const key=windowKey(duration), winner=snapshot.windows[key].find(r=>r.playerKey===playerKey);
    if(!winner)continue;
    const seen=new Set<string>(); let offset=0;
    while(windows[key].length<5){
      const page=await client.history(scope,playerKey,duration,50,offset,snapshot.revision);
      if(page.revision!==snapshot.revision||page.scope!==snapshot.scope||!Array.isArray(page.results)||page.results.length>50)throw new Error('Invalid personal history snapshot.');
      for(const r of page.results){
        if(r.playerKey!==playerKey||burstDuration(r)!==duration||r.timeShiftCategory!==scope.category||(scope.arcana!==MIXED_BURST_BOARD&&r.arcanaName!==scope.arcana)||!r.sessionId||!r.signature||!Number.isFinite(r.damage)||r.damage<=0)throw new Error('Invalid personal history record.');
        const stableId=r.recordingId || (resolveLegacyIdentity ? await resolveLegacyIdentity(r) : undefined);
        const identity=stableId?'id:'+stableId:'file:'+r.sessionId;
        if(seen.has(identity))continue;
        seen.add(identity);windows[key].push(r);if(windows[key].length===5)break;
      }
      if(windows[key].length===5||page.nextOffset===null)break;
      if(!Number.isSafeInteger(page.nextOffset)||page.nextOffset!==offset+page.results.length||page.nextOffset<=offset)throw new Error('Invalid personal history continuation.');
      offset=page.nextOffset;
    }
    const first=windows[key][0];
    if(!first||first.sessionId!==winner.sessionId||first.signature!==winner.signature||first.playerId!==winner.playerId||first.arcanaName!==winner.arcanaName||first.damage!==winner.damage||first.hits!==winner.hits||first.startMs!==winner.startMs||first.endMs!==winner.endMs)throw new Error('Personal history no longer matches the displayed winner. Refresh the rankings before exporting.');
  }
  return {...snapshot,windows};
}

/** Called before and after exact saved-window reconstruction, not on every
 * ranking switch. A range must match the whole current date-scope inventory. */
export async function verifyDatabaseExportSources(client:BurstDatabaseClient, snapshot:DatabaseRankings, records:readonly DatabaseWinner[], list:()=>Promise<Session[]>, historical?:{token:string;range:ResolvedBurstDateRange}):Promise<void>{
  if((snapshot.scope==='historical-workspace')!==!!historical)throw new Error('Leaderboard export scope changed.');
  const catalog=await client.catalog(snapshot.revision,historical?.token);
  const signatures=new Map(catalog.entries.map(e=>[e.sessionId,e.signature]));
  const sessions=await list();const available=historical?sessionsInBurstRange(sessions,historical.range):sessions;
  const current=new Map(available.map(s=>[s.id,burstSessionSignature(s)]));
  if((historical&&(current.size!==signatures.size||[...signatures].some(([id,sig])=>current.get(id)!==sig)))||records.some(r=>signatures.get(r.sessionId)!==r.signature||current.get(r.sessionId)!==r.signature||!snapshot.windows[windowKey(burstDuration(r))].some(w=>w.sessionId===r.sessionId&&w.playerKey===r.playerKey&&w.startMs===r.startMs&&w.endMs===r.endMs&&w.damage===r.damage&&w.hits===r.hits&&w.arcanaName===r.arcanaName&&w.timeShiftCategory===r.timeShiftCategory&&w.playerId===r.playerId)))throw new Error('Saved recordings changed. Update the leaderboard or search the range again before exporting.');
  await client.catalog(snapshot.revision,historical?.token);
}
