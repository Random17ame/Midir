<template>
  <div class="records-view pa-4 pa-md-6">
    <div class="d-flex flex-wrap align-center ga-3 mb-5">
      <div>
        <div class="text-h5 font-weight-bold">Personal Bests</div>
        <div class="text-caption text-medium-emphasis">Independent 10s / 30s / 60s boss records · Saved sessions</div>
      </div>
      <v-spacer />
      <v-btn size="small" color="primary" variant="tonal" prepend-icon="mdi-file-export-outline"
        :disabled="scanning || exporting || rankingLoading || !snapshot || rangeFailures > 0 || !comparedRecords.length" :loading="exporting"
        @click="exportComparison()">{{ comparedRecords.length === 1 ? 'Export Personal Bests' : `Export Comparison (${comparedRecords.length})` }}</v-btn>
      <v-btn size="small" variant="tonal" :disabled="scanning || exporting || rankingLoading || !snapshot || rangeFailures > 0 || !comparedRecords.length" @click="exportComparison(true)">Share to Discord</v-btn>
      <v-btn size="small" variant="tonal" :disabled="scanning || exporting || rankingLoading || !snapshot || rangeFailures > 0 || !comparedRecords.length" @click="exportComparison(false,true)">Create Share Link</v-btn>
      <span class="operation-tooltip" :title="primaryUpdateReason" :tabindex="primaryUpdateReason ? 0 : undefined">
        <v-btn size="small" variant="tonal" prepend-icon="mdi-refresh" :disabled="!!primaryUpdateReason" :loading="scanning && !rangeScanning"
          @click="scanNewSessions">Update Leaderboards</v-btn>
      </span>
      <span class="operation-tooltip" :title="primaryUpdateReason || 'Re-read all saved sessions and rebuild the leaderboard atomically'" :tabindex="primaryUpdateReason ? 0 : undefined">
        <v-btn size="small" variant="text" :disabled="!!primaryUpdateReason" @click="rebuildIndex">Rebuild</v-btn>
      </span>
      <v-btn v-if="scanning && !recoveryRunning" size="small" variant="text" :disabled="cancelRequested" @click="cancelOperation">{{ cancelRequested ? 'Stopping…' : 'Cancel' }}</v-btn>
      <span v-if="databaseStatus?.recoveryAvailable" class="operation-tooltip" :title="recoveryReason" :tabindex="recoveryReason ? 0 : undefined">
        <v-btn size="small" color="warning" variant="tonal" :disabled="!!recoveryReason" @click="recoverDatabase">Recover Leaderboard</v-btn>
      </span>
    </div>

    <div v-if="updateReason && !scanning && !exporting" class="text-caption text-medium-emphasis mb-3" role="status">{{ updateReason }}</div>
    <div v-if="migrationPending" class="text-caption text-medium-emphasis mb-3">Existing browser records will be checked and migrated on Update Leaderboards.</div>
    <v-card class="mb-4 pa-3" variant="outlined" rounded="lg">
      <div class="d-flex align-center flex-wrap ga-2">
        <div class="font-weight-medium">Historical date range</div>
        <v-chip size="small" :color="activeRange ? 'secondary' : undefined">{{ activeRange ? 'Temporary leaderboard' : 'All-time leaderboard' }}</v-chip>
        <v-spacer />
        <v-btn v-if="activeRange" size="small" variant="text" :disabled="scanning || exporting" @click="returnToAllTime">Back to All-time</v-btn>
      </div>
      <div class="text-caption text-medium-emphasis mb-3">Choose either or both dates (inclusive, local recording start date). Search recalculates each player's best within the range without changing the all-time database.</div>
      <div class="d-flex flex-wrap align-center ga-3">
        <v-text-field v-model="fromDate" type="date" label="From" density="compact" variant="outlined" hide-details clearable :disabled="scanning || exporting" class="range-date" />
        <v-text-field v-model="throughDate" type="date" label="Through" density="compact" variant="outlined" hide-details clearable :disabled="scanning || exporting" class="range-date" />
        <span class="operation-tooltip" :title="updateReason" :tabindex="updateReason ? 0 : undefined">
          <v-btn size="small" color="secondary" variant="tonal" :loading="rangeScanning" :disabled="!!updateReason || (!fromDate && !throughDate)" @click="searchDateRange">Search / Update Range</v-btn>
        </span>
        <v-btn v-if="activeRange" size="small" variant="tonal" :disabled="scanning || exporting || rankingLoading || !snapshot || rangeFailures > 0 || !ranked.length" @click="exportRangeCsv()">Export Ranking CSV</v-btn>
        <v-btn v-if="activeRange" size="small" variant="tonal" :disabled="scanning || exporting || rankingLoading || !snapshot || rangeFailures > 0 || !ranked.length" @click="exportRangeCsv(true)">Share Ranking ZIP</v-btn>
      </div>
      <div v-if="activeRange" class="text-caption mt-2">Applied: {{ burstRangeLabel(activeRange) }}<span v-if="rangeDirty"> · Dates edited; search to apply changes.</span></div>
      <div v-if="rangeFailures" class="text-caption text-warning mt-1">Range is incomplete or no longer current. Search again before exporting.</div>
    </v-card>

    <v-btn-toggle v-model="timeShiftCategory" mandatory density="compact" color="primary" class="mb-3" :disabled="scanning || exporting">
      <v-btn value="without-time-shift">Leaderboard</v-btn>
      <v-btn value="with-time-shift">TS Burstboard</v-btn>
    </v-btn-toggle>

    <div class="mb-4 records-arcana-container">
      <div class="records-arcana-list" role="group" aria-label="Leaderboard category">
        <button v-for="(arcana, i) in arcanas" :key="arcana.name" type="button" class="records-arcana-button"
          :aria-pressed="selectedIndex === i" :disabled="scanning || exporting" :title="arcana.name" :aria-label="arcana.name"
          :style="{ '--arcana-accent': arcana.color }" @click="selectedIndex = i">
          <img v-if="arcana.icon" class="records-arcana-icon" :src="arcana.icon" width="24" height="24" alt="" />
          <svg v-else class="records-arcana-icon" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M4 19h16v2H2V3h2zm2-2v-5h4v5zm5 0V7h4v10zm5 0V3h4v14z" /></svg>
          <span class="records-arcana-name" aria-hidden="true">{{ arcana.name }}</span>
          <span class="records-arcana-short" aria-hidden="true">{{ arcana.name === MIXED_BURST_BOARD ? 'Mix' : arcana.name.split(' ').map(word => word[0]).join('') }}</span>
        </button>
      </div>
    </div>

    <v-card class="records-card" elevation="0" variant="outlined" rounded="lg">
      <div class="d-flex align-center ga-3 px-4 pt-4 pb-3">
        <img v-if="selectedArcana?.icon" :src="selectedArcana.icon" width="35" height="35" alt="" />
        <div class="min-w-0 flex-grow-1">
          <div class="font-weight-bold text-h6">{{ selectedArcana?.name || 'Arcana' }}</div>
          <div class="text-caption text-medium-emphasis">{{ selectedArcana.name === MIXED_BURST_BOARD ? 'Best eligible burst across all Arcana per character' : 'One personal record per character' }}</div>
        </div>
        <span class="text-caption text-medium-emphasis">{{ ranked.length }} {{ ranked.length === 1 ? 'player' : 'players' }}</span>
      </div>

      <v-progress-linear v-if="exporting" :indeterminate="exportTotal === 0" :model-value="exportProgressPercent"
        height="5" color="secondary" :aria-label="`Prepared ${exportCompleted} of ${exportTotal} saved recordings`" />
      <div v-if="exporting" class="text-caption text-medium-emphasis px-4 py-2" role="status" aria-live="polite">
        Preparing export · {{ exportCompleted }} / {{ exportTotal }} recordings
      </div>
      <v-progress-linear v-if="scanning" :indeterminate="discovering" :model-value="progressPercent"
        height="5" color="primary" :aria-label="discovering ? (rangeScanning ? 'Finding range sessions' : 'Finding new sessions') : `Processed ${completed} of ${toProcess} sessions`" />
      <div v-if="scanning" class="text-caption text-medium-emphasis px-4 py-2" role="status" aria-live="polite">
        {{ discovering ? (rangeScanning ? 'Finding recordings in date range…' : 'Finding new recordings…') : `Processing ${completed} / ${toProcess} ${rangeScanning ? 'range recordings' : 'new sessions'}` }}
        <span v-if="currentSession && !discovering"> · {{ currentSession }}</span>
      </div>
      <div v-if="statusMessage && !scanning" class="text-caption text-medium-emphasis px-4 py-2" role="status">
        {{ statusMessage }}
      </div>
      <div v-if="errorMessage" class="text-caption text-warning px-4 pb-2" role="alert">{{ errorMessage }}</div>

      <v-table v-if="ranked.length" density="comfortable" class="records-table">
        <thead><tr>
          <th class="select-col"><span class="sr-only">Compare</span></th>
          <th class="rank-col">#</th>
          <th>Character</th>
          <th v-for="duration in BURST_DURATIONS" :key="duration" class="text-right duration-col" :aria-sort="sortDuration === duration ? 'descending' : 'none'"><button type="button" class="duration-sort" :disabled="scanning || exporting" @click="changeSortDuration(duration)">{{ duration / 1000 }}s{{ sortDuration === duration ? ' ↓' : '' }}</button></th>
          <th class="d-none d-md-table-cell">Session</th>
          <th class="d-none d-sm-table-cell">Recorded</th>
        </tr></thead>
        <tbody>
          <tr v-for="record in ranked" :key="record.playerKey">
            <td class="select-col"><v-checkbox-btn density="compact" color="primary"
              :model-value="isCompared(record.playerKey)" :disabled="scanning || exporting || (!isCompared(record.playerKey) && comparedRecords.length >= MAX_COMPARISON_PLAYERS)"
              :aria-label="`Compare ${record.playerName}`" @update:model-value="toggleCompared(record.playerKey, !!$event)" /></td>
            <td class="text-medium-emphasis">{{ ranksByDuration.get(sortDuration)?.get(record.playerKey) ?? '—' }}</td>
            <td class="font-weight-medium">{{ record.playerName }}
              <div v-if="recordFor(record.playerKey, sortDuration)" class="text-caption text-medium-emphasis d-sm-none">{{ formatSessionDate(record) }}</div>
            </td>
            <td v-for="duration in BURST_DURATIONS" :key="duration" class="text-right font-weight-bold duration-col" :style="{ color: scoreColors.get(recordFor(record.playerKey, duration)?.arcanaName || '') }"
              :title="durationTitle(record.playerKey, duration)">
              {{ recordFor(record.playerKey, duration) ? formatNumber(recordFor(record.playerKey, duration)!.damage) : '—' }}
              <div v-if="selectedArcana.name === MIXED_BURST_BOARD && recordFor(record.playerKey, duration)" class="text-caption duration-arcana" :title="recordFor(record.playerKey, duration)!.arcanaName">
                <img v-if="arcanaByName.get(recordFor(record.playerKey, duration)!.arcanaName)?.icon" :src="arcanaByName.get(recordFor(record.playerKey, duration)!.arcanaName)?.icon" width="16" height="16" alt="" />{{ recordFor(record.playerKey, duration)!.arcanaName.split(' ').map(word => word[0]).join('') }}
              </div>
            </td>
            <td class="text-medium-emphasis text-truncate session-col d-none d-md-table-cell"
              :title="recordFor(record.playerKey,sortDuration) ? `${latestSessionName(record)} · Burst ${formatTimestamp(record.startMs)}` : 'No eligible record'">{{ recordFor(record.playerKey, sortDuration) ? latestSessionName(record) : '—' }}</td>
            <td class="text-medium-emphasis d-none d-sm-table-cell" :title="recordFor(record.playerKey,sortDuration) ? sessionDateDescription(record) : 'No eligible record'">{{ recordFor(record.playerKey, sortDuration) ? formatSessionDate(record) : '—' }}</td>
          </tr>
        </tbody>
      </v-table>
      <div v-else class="text-medium-emphasis text-body-2 px-4 py-8 text-center">
        {{ !databaseStatus?.storageAvailable ? 'Leaderboard storage unavailable or awaiting connection.' : rankingLoading ? 'Loading stored rankings…' : scanning ? 'Processing recorded bursts…' : activeRange ? 'No eligible records in the selected date range.' : 'No records indexed yet. Select Update Leaderboards to scan saved sessions.' }}
      </div>
    </v-card>
    <div class="text-caption text-medium-emphasis mt-3">
      Compare up to {{ MAX_COMPARISON_PLAYERS }} players · Select one for their top five recordings per duration · First five players selected by default.
    </div>
    <div class="text-caption text-medium-emphasis mt-1">
      {{ indexedCount }} saved {{ indexedCount === 1 ? 'session' : 'sessions' }} indexed in SQLite · Only hits on recognized boss entities count; hit counts are not casts.
      Only explicit updates, range searches or exports read saved session files; opening this page queries stored rankings only.
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import type { TimeShiftCategory } from '@/utils/timeShiftEvidence';
import { getSessions, getSessionSummary } from '@/apicall';
import { listArcanaIdentities } from '@/utils/arcanaEncounter';
import { leaderboardTextColor } from '@/utils/leaderboardTextColor';
import { skillNameMap, condNameMap } from '@/store';
import { openReportLink } from "@/utils/reportShare";
import { shareReportFile } from "@/utils/discordShare";
import { boardShareSummary } from "@/utils/discordSummary";
import { buildBurstComparisonHTML, prepareBurstComparison, downloadBurstComparisonHTML, loadBurstSkillIcons, BurstRecordMismatchError, type ComparisonPlayer, type ComparisonWindows } from '@/utils/burstComparisonExport';
import { BURST_INDEX_KEY, BURST_INDEX_VERSION, BURST_DURATIONS, burstDuration, MIXED_BURST_BOARD, computeSessionBursts, type BurstRecord, type BurstDuration } from '@/utils/burstLeaderboard';
import { resolveBurstDateRange, burstRangeLabel, burstExportFilename, buildBurstRangeCsv, rangeSongOfTuanEvidence, type ResolvedBurstDateRange } from '@/utils/burstDateRange';
import { BurstDatabaseClient, databaseUpdateReason, runDatabaseUpdate, verifyDatabaseExportSources, personalComparisonHistory, type DatabaseStatus, type DatabaseRankings, type DatabaseWinner, type DatabaseMode } from '@/utils/burstDatabaseClient';

const arcanaIdentities = listArcanaIdentities();
const arcanas = [...arcanaIdentities, { name: MIXED_BURST_BOARD, color: '#a8bdd6', icon: '' }];
const arcanaByName = new Map(arcanaIdentities.map(a => [a.name, a]));
const scoreColors = new Map(arcanaIdentities.map(a => [a.name, leaderboardTextColor(a.color)]));
const selectedIndex = ref(0);
const timeShiftCategory = ref<TimeShiftCategory>('without-time-shift');
const selectedArcana = computed(() => arcanas[selectedIndex.value] || arcanas[0]);
const client = new BurstDatabaseClient();
const databaseStatus = shallowRef<DatabaseStatus | null>(null);
const snapshot = shallowRef<DatabaseRankings | null>(null);
const rankingLoading = ref(false);
const fromDate = ref<string | null>('');
const throughDate = ref<string | null>('');
const activeRange = ref<ResolvedBurstDateRange | null>(null);
const rangeToken = ref('');
const rangeCount = ref(0);
const rangeFailures = ref(0);
const rangeScanning = ref(false);
const rangeDirty = computed(() => !!activeRange.value && ((fromDate.value || '') !== activeRange.value.from || (throughDate.value || '') !== activeRange.value.through));
const sortDuration = ref<BurstDuration>(30_000);
const recordsByDuration = computed(() => new Map(BURST_DURATIONS.map(duration => [duration, snapshot.value?.windows[String(duration/1000) as '10'|'30'|'60'] || []])));
const recordsByPlayer = computed(() => new Map(BURST_DURATIONS.map(duration => [duration, new Map(recordsByDuration.value.get(duration)!.map(record=>[record.playerKey,record]))])));
const ranksByDuration = computed(() => new Map(BURST_DURATIONS.map(duration => [duration, new Map(recordsByDuration.value.get(duration)!.map((record,i)=>[record.playerKey,i+1]))])));
function recordFor(key:string,duration:BurstDuration):DatabaseWinner|undefined { return recordsByPlayer.value.get(duration)?.get(key); }
function durationTitle(key:string,duration:BurstDuration):string {
  const r=recordFor(key,duration);return r ? `${r.arcanaName} · ${formatNumber(r.damage)} damage · ${formatNumber(Math.round(r.damage/(duration/1000)))} DPS · ${r.hits} hits · ${latestSessionName(r)} · ${formatTimestamp(r.startMs)}` : 'No eligible record for this duration';
}
const ranked = computed(() => [...new Map([sortDuration.value,...BURST_DURATIONS.filter(d=>d!==sortDuration.value)].flatMap(d=>recordsByDuration.value.get(d)!).map(r=>[r.playerKey, r])).keys()].map(key=>recordFor(key,sortDuration.value) || recordFor(key,30_000) || recordFor(key,10_000) || recordFor(key,60_000)!));
const indexedCount = computed(() => activeRange.value ? rangeCount.value : databaseStatus.value?.indexedRecordings ?? 0);
const MAX_COMPARISON_PLAYERS = 8;
const comparedKeys = ref<string[]>([]);
const selectionTouched = ref(false);
const comparedRecords = computed(() => {
  const choice = selectionTouched.value ? comparedKeys.value : ranked.value.slice(0, 5).map(p => p.playerKey);
  const selected = new Set(choice);
  return ranked.value.filter(p => selected.has(p.playerKey)).slice(0, MAX_COMPARISON_PLAYERS);
});
function resetComparisonSelection(): void { comparedKeys.value = []; selectionTouched.value = false; }
watch([selectedIndex,timeShiftCategory], resetComparisonSelection);
function changeSortDuration(duration:BurstDuration):void {
  if (scanning.value || exporting.value || rankingLoading.value || duration===sortDuration.value) return;
  // Sorting never changes who is selected. Subsequent user actions can edit it.
  comparedKeys.value=comparedRecords.value.map(r=>r.playerKey);selectionTouched.value=true;
  sortDuration.value=duration;
}
function isCompared(key: string): boolean { return comparedRecords.value.some(r => r.playerKey === key); }
function toggleCompared(key: string, checked: boolean): void {
  if (scanning.value || exporting.value) return;
  const existing = comparedRecords.value.map(r => r.playerKey);
  selectionTouched.value = true;
  comparedKeys.value = checked
    ? [...existing, key].slice(0, MAX_COMPARISON_PLAYERS)
    : existing.filter(id => id !== key);
}
const exporting = ref(false);
const exportCompleted = ref(0);
const exportTotal = ref(0);
const exportProgressPercent = computed(() => exportTotal.value ? exportCompleted.value * 100 / exportTotal.value : 0);
const scanning = ref(false);
const discovering = ref(false);
const progressPercent = computed(() => toProcess.value ? (100 * completed.value / toProcess.value) : 0);
const statusMessage = ref('');
const completed = ref(0);
const toProcess = ref(0);
const currentSession = ref('');
const errorMessage = ref('');
let isUnmounted = false;
let runId = 0;

const cancelRequested = ref(false);
const recoveryRunning = ref(false);
const migrationPending = computed(() => databaseStatus.value?.storageAvailable && databaseStatus.value.revision === 0 && !!readBrowserIndex());
const updateReason = computed(() => scanning.value ? 'A leaderboard operation is in progress.' : exporting.value ? 'Wait for the export to finish.' : rankingLoading.value ? 'Wait for stored rankings to load.' : databaseUpdateReason(databaseStatus.value));
const primaryUpdateReason = computed(() => activeRange.value ? 'Return to All-time before updating the primary leaderboard.' : updateReason.value);
const recoveryReason = computed(() => scanning.value || exporting.value ? 'Wait for the current operation to finish.' : databaseStatus.value?.liveSessionReason || (!databaseStatus.value?.recoveryAvailable ? 'Recovery is unavailable.' : ''));
let queryId = 0;
let statusRequest = 0;
let pollTimer: ReturnType<typeof setTimeout> | undefined;
const rangeRejectedIds = new Set<string>();
const primaryRejectedIds = new Set<string>();
function readBrowserIndex(): string | null {
  try { return localStorage.getItem(BURST_INDEX_KEY); } catch { return null; }
}
function formatNumber(n: number): string { return Math.round(n).toLocaleString(); }
function formatTimestamp(n: number): string { return new Date(n).toLocaleString(); }
function recordedSessionMs(record: DatabaseWinner): number | null {
  return Number.isFinite(record.recordingStartMs) && record.recordingStartMs > 0 ? record.recordingStartMs : record.sessionStartMs ?? null;
}
function formatSessionDate(record: DatabaseWinner): string {
  const ms = recordedSessionMs(record);
  return ms === null ? '—' : new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}
function sessionDateDescription(record: DatabaseWinner): string {
  const ms = recordedSessionMs(record);
  return ms === null ? 'Original recording date unavailable' : 'Recording started: ' + formatTimestamp(ms);
}
function latestSessionName(record: BurstRecord): string { return record.sessionName; }
function invalidateRankings(): void { queryId++; snapshot.value = null; rankingLoading.value = false; }
function compatibleStatus(status: DatabaseStatus): boolean {
  return status.storageAvailable && status.schemaVersion === 1 && status.scoringVersion === BURST_INDEX_VERSION;
}
async function refreshRankings(): Promise<void> {
  const id = ++queryId;
  const scope = {arcana:selectedArcana.value.name, category:timeShiftCategory.value, ...(activeRange.value ? {range:rangeToken.value} : {})};
  snapshot.value = null; rankingLoading.value = true;
  try {
    const result = await client.rankings(scope);
    if (isUnmounted || id !== queryId) return;
    snapshot.value = result;
  } catch (error) {
    if (isUnmounted || id !== queryId) return;
    if (scope.range) rangeFailures.value = 1;
    errorMessage.value = error instanceof Error ? error.message : 'Unable to retrieve stored rankings.';
  } finally { if (!isUnmounted && id === queryId) rankingLoading.value = false; }
}
async function refreshStatus(refresh = false): Promise<void> {
  const id = ++statusRequest;
  try {
    const status = await client.status();
    if (isUnmounted || id !== statusRequest) return;
    databaseStatus.value = status;
    if (!compatibleStatus(status)) { invalidateRankings(); return; }
    if (!scanning.value && !exporting.value && !rankingLoading.value && !activeRange.value && (refresh || !snapshot.value || snapshot.value.revision !== status.revision)) await refreshRankings();
  } catch (error) {
    if (isUnmounted || id !== statusRequest) return;
    databaseStatus.value = null; invalidateRankings();
    errorMessage.value = error instanceof Error ? error.message : 'Leaderboard service is unavailable.';
  }
}
async function poll(): Promise<void> {
  if (isUnmounted) return;
  if (!scanning.value && !exporting.value) await refreshStatus();
  if (!isUnmounted) pollTimer = setTimeout(() => { void poll(); }, 2000);
}
watch([selectedIndex,timeShiftCategory], () => {
  invalidateRankings();
  if (databaseStatus.value && compatibleStatus(databaseStatus.value)) void refreshRankings();
});
function cancelOperation(): void { cancelRequested.value = true; }
async function releaseRange(token: string): Promise<void> { if (token) try { await client.closeRange(token); } catch { /* expired/replaced; server owns cleanup */ } }
function setProgress(done:number,total:number,name:string): void { completed.value=done;toProcess.value=total;currentSession.value=name;discovering.value=false; }
async function performOperation(mode:DatabaseMode, range?:ResolvedBurstDateRange, rawBrowserIndex?:string|null): Promise<void> {
  if (updateReason.value) return;
  // Preserve the selected character keys across refreshes, not transient row indices.
  const selection = selectionTouched.value ? [...comparedKeys.value] : null;
  scanning.value=true; rangeScanning.value=mode==='range'; discovering.value=true;
  cancelRequested.value=false; statusMessage.value=''; errorMessage.value=''; completed.value=0;toProcess.value=0;currentSession.value='';
  const token=++runId; ++statusRequest;
  const cancelled=()=>isUnmounted||token!==runId||cancelRequested.value;
  let finishedRange='';
  try {
    const result=await runDatabaseUpdate(client,{
      mode,range,rawBrowserIndex,arcana:new Set(arcanaIdentities.map(a=>a.name)),load:getSessionSummary,
      rescanRange:mode==='range' && rangeRejectedIds.size>0,
      rescanRecordings:mode==='update'?[...primaryRejectedIds].slice(0,24):undefined,
      progress:(done,total,name)=>{if(!cancelled())setProgress(done,total,name);},cancelled,
      migrationVerified:raw=>{
        // Never overwrite a newer tab's legacy data or remove it before all
        // 66 board/duration lists and the catalog have been verified.
        if(raw!==null && !cancelled()) try { if(localStorage.getItem(BURST_INDEX_KEY)===raw) localStorage.removeItem(BURST_INDEX_KEY); } catch { /* retained */ }
      },
    });
    finishedRange=result.range||'';
    if(cancelled()) return;
    if(mode==='range') {
      if(!range||!finishedRange)throw new Error('Missing completed historical workspace.');
      const catalog=await client.catalog(result.revision,finishedRange);
      if(cancelled())return;
      activeRange.value=range;rangeToken.value=finishedRange;rangeCount.value=catalog.entries.length;rangeFailures.value=0;rangeRejectedIds.clear();
      statusMessage.value=`${rangeCount.value} recording(s) evaluated in the temporary leaderboard.`;
    } else {
      if(mode==='update') for(const id of [...primaryRejectedIds].slice(0,24))primaryRejectedIds.delete(id);
      else primaryRejectedIds.clear();
      statusMessage.value=mode==='import'?'Browser index migrated and verified.':mode==='rebuild'?'Leaderboard rebuilt.':'Leaderboard updated.';
    }
    if(selection)comparedKeys.value=selection;
  } catch(error) {
    if(!isUnmounted) {
      errorMessage.value=error instanceof Error?error.message:'Leaderboard operation failed.';
      if(mode==='range' && finishedRange && activeRange.value)rangeFailures.value=1;
    }
  } finally {
    if(finishedRange && (isUnmounted || rangeToken.value!==finishedRange)) await releaseRange(finishedRange);
    if(!isUnmounted && token===runId) {
      invalidateRankings();
      // Keep the operation busy until the matching fresh snapshot is loaded.
      await refreshStatus();
      if(!isUnmounted && databaseStatus.value && compatibleStatus(databaseStatus.value)) await refreshRankings();
      scanning.value=false;rangeScanning.value=false;discovering.value=false;currentSession.value='';cancelRequested.value=false;
    }
  }
}

async function exportComparison(share = false, link = false): Promise<void> {
  if (scanning.value || exporting.value || rankingLoading.value || !snapshot.value || rangeFailures.value || !selectedArcana.value || !comparedRecords.value.length) return;
  const exportSnapshot = snapshot.value;
  const chosen = comparedRecords.value.map(r=>r.playerKey);
  let records = BURST_DURATIONS.flatMap(duration=>chosen.flatMap(key=>{const record=recordFor(key,duration);return record?[record]:[];}));
  const personal = chosen.length===1 ? {playerKey:chosen[0],playerName:comparedRecords.value[0].playerName} : undefined;
  const arcanaName = selectedArcana.value.name;
  const exportRange = activeRange.value;
  const currentRanks = ranksByDuration.value;
  exporting.value = true;
  exportCompleted.value = 0;
  exportTotal.value = 0;
  errorMessage.value = '';
  try {
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    const summaries = new Map<string, Awaited<ReturnType<typeof getSessionSummary>>>();
    const historical = exportRange ? {token:rangeToken.value,range:exportRange} : undefined;
    // Bind history to the same revision as the displayed rankings. The returned
    // history rows, rather than only the all-time winners, form the export snapshot.
    const examinedLegacy:DatabaseWinner[]=[];
    const legacyIdentities=new Map<string,string|null>();
    // A historical file without an ID in its original header can still have
    // a deterministic ID from replay. Resolve it on demand, retaining only
    // the ID here, not every potentially duplicated large session summary.
    const resolveLegacyIdentity=async(record:DatabaseWinner):Promise<string|null>=>{
      if(isUnmounted)throw new Error('Comparison export cancelled.');
      examinedLegacy.push(record);
      if(!legacyIdentities.has(record.sessionId)){
        const summary=await getSessionSummary(record.sessionId);
        legacyIdentities.set(record.sessionId,summary.recordingId||null);
      }
      return legacyIdentities.get(record.sessionId)!;
    };
    const evidenceSnapshot = personal ? await personalComparisonHistory(client,{arcana:arcanaName,category:timeShiftCategory.value,...(historical?{range:historical.token}:{})},exportSnapshot,personal.playerKey,resolveLegacyIdentity) : exportSnapshot;
    if (personal) records = BURST_DURATIONS.flatMap(d=>evidenceSnapshot.windows[String(d/1000) as '10'|'30'|'60']);
    const uniqueIds = [...new Set(records.map(r => r.sessionId))];
    exportTotal.value = uniqueIds.length;
    // Even skipped legacy copies participated in the history selection;
    // check their signatures as well, with the same revision/range guard.
    const verify = async()=>{
      await verifyDatabaseExportSources(client, evidenceSnapshot, records, getSessions, historical);
      if(examinedLegacy.length){
        const checked={...evidenceSnapshot,windows:{10:[...evidenceSnapshot.windows[10]],30:[...evidenceSnapshot.windows[30]],60:[...evidenceSnapshot.windows[60]]}};
        for(const r of examinedLegacy)checked.windows[String(burstDuration(r)/1000) as '10'|'30'|'60'].push(r);
        await verifyDatabaseExportSources(client,checked,examinedLegacy,getSessions,historical);
      }
    };
    await verify();
    for (const id of uniqueIds) {
      if (isUnmounted) return;
      summaries.set(id, await getSessionSummary(id));
      exportCompleted.value++;
      await new Promise<void>(resolve => setTimeout(resolve, 0));
    }
    if (isUnmounted) return;
    const names: Record<number, string> = {};
    for (const [id, value] of Object.entries(skillNameMap.value)) names[Number(id)] = value.name;
    const conditionNames: Record<number,string> = {};
    for (const [id,value] of Object.entries(condNameMap.value)) conditionNames[Number(id)] = value.name;
    const prepared: ComparisonPlayer[] = [];
    const windows: ComparisonWindows = {10:[],30:[],60:[]};
    let staleSessionId = '';
    let staleRecord: BurstRecord | null = null;
    for (const record of records) {
      try {
        const player = prepareBurstComparison(
          record, summaries.get(record.sessionId)!, names, personal ? windows[burstDuration(record)/1000 as 10|30|60].length+1 : currentRanks.get(burstDuration(record))?.get(record.playerKey) || 0, conditionNames
        );
        if (exportRange) player.sessionStartMs = record.recordingStartMs;
        else if (personal) player.sessionStartMs = record.recordingStartMs || player.sessionStartMs;
        if (personal) {
          const resolvedId=record.recordingId||legacyIdentities.get(record.sessionId)||undefined;
          if(resolvedId&&player.songOfTuan?.recordingId&&resolvedId!==player.songOfTuan.recordingId)throw new BurstRecordMismatchError(record.sessionId,record.playerName);
          player.recordingId=resolvedId||player.songOfTuan?.recordingId||undefined;
        }
        prepared.push(player);
        windows[player.windowSeconds!].push(player);
      } catch (error) {
        if (!(error instanceof BurstRecordMismatchError)) throw error;
        staleSessionId = error.sessionId;
        staleRecord = record;
        break;
      }
    }
    if (staleSessionId) {
      if (exportRange) {
        // Range exports must never repair or write the primary index. Force
        // a fresh read of the failing recording on the next explicit search.
        rangeRejectedIds.add(staleSessionId);
        rangeFailures.value = 1;
        errorMessage.value = 'A range record no longer matches its source. Search / Update Range to recalculate, then review and export again.';
        return;
      }
      // Exact-window mismatches require a fresh, explicitly guarded update.
      // Check the loaded source for reproducibility, but never write during export.
      const sessionName = staleRecord?.sessionName || staleSessionId;
      const summary = summaries.get(staleSessionId)!;
      const updatedRecords = computeSessionBursts(summary, staleSessionId, sessionName);
      const failedRecord = staleRecord;
      const refreshedMatch = failedRecord && updatedRecords.find(r =>
        r.playerKey === failedRecord.playerKey && r.arcanaName === failedRecord.arcanaName && r.timeShiftCategory === failedRecord.timeShiftCategory && burstDuration(r) === burstDuration(failedRecord));
      if (refreshedMatch) {
        try { prepareBurstComparison(refreshedMatch, summary, names, 0); }
        catch (error) {
          if (!(error instanceof BurstRecordMismatchError)) throw error;
          errorMessage.value = `${sessionName} still fails comparison verification after recalculation. Repeating Export will not fix it. Please provide the source .ndjson recording for diagnosis.`;
          return;
        }
      }
      primaryRejectedIds.add(staleSessionId);
      errorMessage.value = `${sessionName} needs recalculation. Select Update Leaderboards, review the updated rankings, then export again.`;
      return;
    }
    const icons = await loadBurstSkillIcons(prepared,skillNameMap.value);
    await verify();
    if (isUnmounted) return;
    const dateRange=exportRange ? { from: exportRange.from, through: exportRange.through, timeZone: exportRange.timeZone } : undefined;
    if(share||link){const entries=[...windows[10],...windows[30],...windows[60]];const category=entries[0]?.timeShiftCategory||'without-time-shift';const filename=burstExportFilename(arcanaName,chosen.length,category,'html'),html=buildBurstComparisonHTML(arcanaName,windows[30],dateRange,icons,windows,personal),preview=boardShareSummary(arcanaName,category,entries);if(link)openReportLink(filename,html,preview);else await shareReportFile(filename,html,preview);}
    else downloadBurstComparisonHTML(arcanaName, windows[30], dateRange,icons,windows,personal,chosen.length);
    statusMessage.value = personal ? `Exported personal bests for ${personal.playerName} · ${arcanaName}.` : `Exported ${chosen.length} players for ${arcanaName}.`;
  } catch (error) {
    if(exportRange)rangeFailures.value=1;
    errorMessage.value = error instanceof Error ? error.message : 'Unable to export this comparison.';
    console.warn('Burst comparison export failed:', error);
  } finally { if (!isUnmounted) exporting.value = false; }
}

async function searchDateRange(): Promise<void> {
  if (updateReason.value) return;
  let range: ResolvedBurstDateRange;
  try { range = resolveBurstDateRange(fromDate.value || '', throughDate.value || ''); }
  catch (error) { errorMessage.value=error instanceof Error?error.message:'Invalid date range.'; return; }
  await performOperation('range',range);
}
function returnToAllTime(): void {
  if (scanning.value || exporting.value) return;
  const token=rangeToken.value;activeRange.value=null;rangeToken.value='';rangeCount.value=0;rangeFailures.value=0;rangeRejectedIds.clear();
  statusMessage.value='';errorMessage.value='';invalidateRankings();void releaseRange(token);void refreshStatus(true);
}
async function exportRangeCsv(share = false): Promise<void> {
  if (!activeRange.value || !snapshot.value || rankingLoading.value || !selectedArcana.value || scanning.value || exporting.value || rangeFailures.value || !ranked.value.length) return;
  const exportSnapshot=snapshot.value;
  const range = activeRange.value, arcana = selectedArcana.value.name, category = timeShiftCategory.value;
  const records = BURST_DURATIONS.flatMap(duration=>recordsByDuration.value.get(duration)!);
  const groups = new Map<string, number[]>();
  records.forEach((r, i) => { const group = groups.get(r.sessionId) || []; group.push(i); groups.set(r.sessionId, group); });
  const verify = () => verifyDatabaseExportSources(client,exportSnapshot,records,getSessions,{token:rangeToken.value,range});
  exporting.value = true; exportCompleted.value = 0; exportTotal.value = groups.size; errorMessage.value = '';
  try {
    await verify();
    const evidence: ReturnType<typeof rangeSongOfTuanEvidence>[] = [];
    for (const [id, indices] of groups) {
      if (isUnmounted) return;
      try {
        const summary = await getSessionSummary(id);
        for (const i of indices) evidence[i] = rangeSongOfTuanEvidence(records[i], summary);
      } catch (error) {
        rangeRejectedIds.add(id); rangeFailures.value = 1; throw error;
      }
      exportCompleted.value++;
      await new Promise<void>(resolve => setTimeout(resolve, 0));
    }
    if (isUnmounted) return;
    await verify();
    if (isUnmounted) return;
    const content = buildBurstRangeCsv(records.map(r=>({...r,sessionStartMs:r.recordingStartMs})), arcana, range, evidence);
    if(share){await shareReportFile(burstExportFilename(arcana,new Set(records.map(r=>r.playerKey)).size,category,'csv'),content,boardShareSummary(arcana,category,records.map(r=>({name:r.playerName,arcanaName:r.arcanaName}))));}
    else {const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url;
    link.download = burstExportFilename(arcana, new Set(records.map(r => r.playerKey)).size, category, 'csv');
    document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 30_000);}
    statusMessage.value = `Exported ${records.length} ranking records.`;
  } catch (error) {
    rangeFailures.value=1;
    errorMessage.value = error instanceof Error ? error.message : 'Unable to export this ranking.';
  } finally { if (!isUnmounted) exporting.value = false; }
}

async function scanNewSessions(): Promise<void> {
  if (primaryUpdateReason.value) return;
  const raw=readBrowserIndex();
  const migrate=databaseStatus.value?.revision===0 && raw!==null;
  await performOperation(migrate?'import':'update',undefined,raw);
}
async function rebuildIndex(): Promise<void> {
  if(primaryUpdateReason.value)return;
  if(!window.confirm('Rebuild the leaderboard from all saved recordings? Existing rankings remain available until the replacement is complete.'))return;
  await performOperation('rebuild');
}
async function recoverDatabase(): Promise<void> {
  if(recoveryReason.value)return;
  if(!window.confirm('Quarantine the damaged leaderboard database? Saved recordings and player data will not be changed. Update Leaderboards afterward.'))return;
  scanning.value=true;recoveryRunning.value=true;discovering.value=true;errorMessage.value='';statusMessage.value='';++statusRequest;
  try {
    await client.recover();
    const oldRange=rangeToken.value;activeRange.value=null;rangeToken.value='';rangeCount.value=0;rangeFailures.value=0;rangeRejectedIds.clear();primaryRejectedIds.clear();
    invalidateRankings();void releaseRange(oldRange);
    statusMessage.value='Leaderboard recovery completed. Select Update Leaderboards to populate it.';
  }catch(error){errorMessage.value=error instanceof Error?error.message:'Leaderboard recovery failed.';}
  finally{scanning.value=false;recoveryRunning.value=false;discovering.value=false;if(!isUnmounted)await refreshStatus(true);}
}
onMounted(() => { void poll(); }); // status/rankings only; never starts indexing
onUnmounted(() => { isUnmounted=true;runId++;queryId++;statusRequest++;clearTimeout(pollTimer);void releaseRange(rangeToken.value); });
</script>

<style scoped>
.operation-tooltip { display:inline-flex; }
.operation-tooltip:focus-visible { outline:2px solid currentColor; outline-offset:2px; }
.range-date { flex: 0 1 210px; min-width: 150px; }
.records-view { max-width: 1240px; margin: 0 auto; }
.records-card { background: rgba(30, 39, 53, .55); }
/* Measure the actual available panel width, not the browser viewport. The
   eleven categories always occupy one row; only their labels change. */
.records-arcana-container { container: arcana-selector / inline-size; min-width:0; }
.records-arcana-list { display:grid; grid-auto-flow:column; grid-auto-columns:minmax(0,1fr); gap:2px; min-width:0; }
.records-arcana-button { display:flex; align-items:center; justify-content:center; gap:3px; min-width:0; min-height:44px; padding:3px 1px; border:1px solid rgba(160,181,205,.26); border-radius:6px; background:rgba(90,115,146,.12); color:inherit; font-size:.72rem; line-height:1.15; text-align:center; }
.records-arcana-icon { display:block; width:min(24px,100%); height:auto; aspect-ratio:1; flex-shrink:1; object-fit:contain; }
.records-arcana-name, .records-arcana-short { display:none; }
.records-arcana-button[aria-pressed="true"] { border-color:var(--arcana-accent); box-shadow:inset 0 -3px var(--arcana-accent); background:rgba(130,155,185,.25); }
.records-arcana-button:hover:not(:disabled) { background:rgba(130,155,185,.22); }
.records-arcana-button:focus-visible { outline:2px solid #b6dafe; outline-offset:-2px; }
.records-arcana-button:disabled { opacity:.55; }
@container arcana-selector (min-width:650px) {
  .records-arcana-list { gap:4px; }
  .records-arcana-button { padding:4px 3px; }
  .records-arcana-short { display:block; white-space:nowrap; font-weight:600; }
}
@container arcana-selector (min-width:1100px) {
  .records-arcana-list { gap:6px; }
  .records-arcana-button { flex-direction:column; min-height:62px; padding:4px 3px; }
  .records-arcana-short { display:none; }
  .records-arcana-name { display:block; min-width:0; max-width:100%; overflow-wrap:normal; }
}
.records-table { background: transparent; }
.records-table :deep(th) { color: rgba(210, 219, 230, .75); }
.records-table :deep(td), .records-table :deep(th) { padding: 10px 12px; }
.rank-col { width: 42px; }
.select-col { width: 44px; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.session-col { max-width: 200px; }
.duration-sort { font:inherit; color:inherit; white-space:nowrap; padding:4px; }
.duration-col { font-variant-numeric:tabular-nums; white-space:nowrap; }
.duration-arcana { display:flex; align-items:center; justify-content:flex-end; gap:3px; }
@media(max-width:650px){.records-table :deep(td),.records-table :deep(th){padding:5px 4px;font-size:.76rem}.select-col,.rank-col{width:auto}}
</style>
