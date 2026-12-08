<template>
  <div class="records-view pa-4 pa-md-6">
    <div class="d-flex flex-wrap align-center ga-3 mb-5">
      <div>
        <div class="text-h5 font-weight-bold">Personal Bests</div>
        <div class="text-caption text-medium-emphasis">Best 30-second boss burst · Saved sessions</div>
      </div>
      <v-spacer />
      <v-btn size="small" color="primary" variant="tonal" prepend-icon="mdi-file-export-outline"
        :disabled="scanning || exporting || rangeFailures > 0 || !comparedRecords.length" :loading="exporting"
        @click="exportComparison">Export Comparison ({{ comparedRecords.length }})</v-btn>
      <v-btn size="small" variant="tonal" prepend-icon="mdi-refresh" :disabled="!!activeRange || exporting" :loading="scanning && !rangeScanning"
        @click="scanNewSessions">Update Leaderboards</v-btn>
      <v-btn size="small" variant="text" :disabled="scanning || exporting || !!activeRange" @click="rebuildIndex"
        title="Re-read all saved sessions and rebuild the local leaderboard">Rebuild</v-btn>
    </div>

    <v-card class="mb-4 pa-3" variant="outlined" rounded="lg">
      <div class="d-flex align-center flex-wrap ga-2">
        <div class="font-weight-medium">Historical date range</div>
        <v-chip size="small" :color="activeRange ? 'secondary' : undefined">{{ activeRange ? 'Temporary leaderboard' : 'All-time leaderboard' }}</v-chip>
        <v-spacer />
        <v-btn v-if="activeRange" size="small" variant="text" :disabled="scanning || exporting" @click="returnToAllTime">Back to All-time</v-btn>
      </div>
      <div class="text-caption text-medium-emphasis mb-3">Choose either or both dates (inclusive, local recording start date). Search recalculates each player's best within the range without changing the all-time cache.</div>
      <div class="d-flex flex-wrap align-center ga-3">
        <v-text-field v-model="fromDate" type="date" label="From" density="compact" variant="outlined" hide-details clearable :disabled="scanning || exporting" class="range-date" />
        <v-text-field v-model="throughDate" type="date" label="Through" density="compact" variant="outlined" hide-details clearable :disabled="scanning || exporting" class="range-date" />
        <v-btn size="small" color="secondary" variant="tonal" :loading="rangeScanning" :disabled="scanning || exporting || (!fromDate && !throughDate)" @click="searchDateRange">Search / Update Range</v-btn>
        <v-btn v-if="activeRange" size="small" variant="tonal" :disabled="scanning || exporting || rangeFailures > 0 || !ranked.length" @click="exportRangeCsv">Export Ranking CSV</v-btn>
      </div>
      <div v-if="activeRange" class="text-caption mt-2">Applied: {{ burstRangeLabel(activeRange) }}<span v-if="rangeDirty"> · Dates edited; search to apply changes.</span></div>
      <div v-if="rangeFailures" class="text-caption text-warning mt-1">Incomplete range: {{ rangeFailures }} recording(s) could not be read. Search again before exporting.</div>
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
        Preparing comparison · {{ exportCompleted }} / {{ exportTotal }} recordings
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
          <th class="text-right">30s Damage</th>
          <th class="text-right d-none d-sm-table-cell">30s DPS</th>
          <th class="d-none d-md-table-cell">Session</th>
          <th class="d-none d-sm-table-cell">Recorded</th>
        </tr></thead>
        <tbody>
          <tr v-for="(record, i) in ranked" :key="record.playerKey">
            <td class="select-col"><v-checkbox-btn density="compact" color="primary"
              :model-value="isCompared(record.playerKey)" :disabled="scanning || exporting || (!isCompared(record.playerKey) && comparedRecords.length >= MAX_COMPARISON_PLAYERS)"
              :aria-label="`Compare ${record.playerName}`" @update:model-value="toggleCompared(record.playerKey, !!$event)" /></td>
            <td class="text-medium-emphasis">{{ i + 1 }}</td>
            <td class="font-weight-medium">{{ record.playerName }}
              <div v-if="selectedArcana.name === MIXED_BURST_BOARD" class="text-caption d-flex align-center ga-1" :style="{ color: arcanaByName.get(record.arcanaName)?.color }">
                <img v-if="arcanaByName.get(record.arcanaName)?.icon" :src="arcanaByName.get(record.arcanaName)?.icon" width="18" height="18" alt="" />{{ record.arcanaName }}
              </div>
              <div class="text-caption text-medium-emphasis d-sm-none">{{ formatSessionDate(record) }}</div>
            </td>
            <td class="text-right font-weight-bold" :style="{ color: arcanaByName.get(record.arcanaName)?.color }"
              :title="`${formatNumber(record.damage)} damage · ${record.hits} observed hits · ${formatTimestamp(record.startMs)}`">
              {{ formatNumber(record.damage) }}
            </td>
            <td class="text-right d-none d-sm-table-cell">{{ formatNumber(Math.round(record.damage / 30)) }}</td>
            <td class="text-medium-emphasis text-truncate session-col d-none d-md-table-cell"
              :title="`${latestSessionName(record)} · Burst ${formatTimestamp(record.startMs)}`">{{ latestSessionName(record) }}</td>
            <td class="text-medium-emphasis d-none d-sm-table-cell" :title="sessionDateDescription(record)">{{ formatSessionDate(record) }}</td>
          </tr>
        </tbody>
      </v-table>
      <div v-else class="text-medium-emphasis text-body-2 px-4 py-8 text-center">
        {{ scanning ? 'Processing recorded bursts…' : activeRange ? 'No eligible records in the selected date range.' : 'No records indexed yet. Select Update Leaderboards to scan saved sessions.' }}
      </div>
    </v-card>
    <div class="text-caption text-medium-emphasis mt-3">
      Compare up to {{ MAX_COMPARISON_PLAYERS }} players · First five selected by default · Export loads winning recordings only when requested.
    </div>
    <div class="text-caption text-medium-emphasis mt-1">
      {{ indexedCount }} saved {{ indexedCount === 1 ? 'session' : 'sessions' }} indexed · Only hits on recognized boss entities count; hit counts are not casts.
      Only explicit updates, range searches or exports read saved session files; opening this page never scans recordings.
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue';
import type { TimeShiftCategory } from '@/utils/timeShiftEvidence';
import { getSessions, getSessionSummary } from '@/apicall';
import { listArcanaIdentities } from '@/utils/arcanaEncounter';
import { skillNameMap, condNameMap } from '@/store';
import { prepareBurstComparison, downloadBurstComparisonHTML, BurstRecordMismatchError, type ComparisonPlayer } from '@/utils/burstComparisonExport';
import {
  BURST_INDEX_KEY, MIXED_BURST_BOARD, burstSessionSignature, computeSessionBursts,
  loadBurstIndex, newBurstIndex, rankBurstRecords, retainAvailableBurstSessions,
  type BurstIndex, type BurstRecord
} from '@/utils/burstLeaderboard';
import { buildBurstRangeIndex, resolveBurstDateRange, burstRangeLabel, burstRangeFilename, buildBurstRangeCsv, sessionsInBurstRange, type ResolvedBurstDateRange } from '@/utils/burstDateRange';

const arcanaIdentities = listArcanaIdentities();
const arcanas = [...arcanaIdentities, { name: MIXED_BURST_BOARD, color: '#a8bdd6', icon: '' }];
const arcanaByName = new Map(arcanaIdentities.map(a => [a.name, a]));
const selectedIndex = ref(0);
const timeShiftCategory = ref<TimeShiftCategory>('without-time-shift');
const selectedArcana = computed(() => arcanas[selectedIndex.value] || arcanas[0]);
const ledger = ref<BurstIndex>(readIndex());
const knownSessionNames = ref<Record<string, string>>({});
const fromDate = ref<string | null>('');
const throughDate = ref<string | null>('');
const activeRange = ref<ResolvedBurstDateRange | null>(null);
const rangeLedger = ref<BurstIndex | null>(null);
const rangeFailures = ref(0);
const rangeScanning = ref(false);
const rangeDirty = computed(() => !!activeRange.value && ((fromDate.value || '') !== activeRange.value.from || (throughDate.value || '') !== activeRange.value.through));
const displayedLedger = computed(() => activeRange.value && rangeLedger.value ? rangeLedger.value : ledger.value);
const ranked = computed(() => selectedArcana.value ? rankBurstRecords(displayedLedger.value, selectedArcana.value.name, timeShiftCategory.value) : []);
const indexedCount = computed(() => Object.keys(displayedLedger.value.sessions).length);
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

function readIndex(): BurstIndex {
  try { return loadBurstIndex(localStorage.getItem(BURST_INDEX_KEY)); }
  catch { return newBurstIndex(); }
}
function persistIndex(): void {
  try { localStorage.setItem(BURST_INDEX_KEY, JSON.stringify(ledger.value)); }
  catch { errorMessage.value = 'Local cache could not be saved. Records will be rescanned next time.'; }
}
function formatNumber(n: number): string { return n.toLocaleString(); }
function formatTimestamp(n: number): string { return new Date(n).toLocaleString(); }
// The cache predates sessionStartMs: recover the saved recording's original
// start time from its existing signature without rereading any session.
function recordedSessionMs(record: BurstRecord): number | null {
  if (Number.isFinite(record.sessionStartMs) && (record.sessionStartMs || 0) > 0) return record.sessionStartMs!;
  try {
    const signature = ledger.value.sessions[record.sessionId]?.signature;
    const seconds = signature ? Number(JSON.parse(signature)?.[1]) : NaN;
    if (Number.isFinite(seconds) && seconds > 0) return seconds * 1000;
  } catch { /* Historical non-JSON session signature. */ }
  return null;
}
function formatSessionDate(record: BurstRecord): string {
  const ms = recordedSessionMs(record);
  return ms === null ? '—' : new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}
function sessionDateDescription(record: BurstRecord): string {
  const ms = recordedSessionMs(record);
  return ms === null ? 'Original recording date unavailable' : 'Recording started: ' + formatTimestamp(ms);
}
function latestSessionName(record: BurstRecord): string {
  return activeRange.value ? record.sessionName : knownSessionNames.value[record.sessionId] || record.sessionName;
}
function refreshLedger(): void {
  ledger.value = { version: ledger.value.version, sessions: { ...ledger.value.sessions } };
}

async function exportComparison(): Promise<void> {
  if (scanning.value || exporting.value || rangeFailures.value || !selectedArcana.value || !comparedRecords.value.length) return;
  const records = comparedRecords.value.slice();
  const arcanaName = selectedArcana.value.name;
  const exportRange = activeRange.value;
  const currentRanks = new Map(ranked.value.map((r, i) => [r.playerKey, i + 1]));
  exporting.value = true;
  exportCompleted.value = 0;
  const uniqueIds = [...new Set(records.map(r => r.sessionId))];
  exportTotal.value = uniqueIds.length;
  errorMessage.value = '';
  try {
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    const summaries = new Map<string, Awaited<ReturnType<typeof getSessionSummary>>>();
    if (exportRange) {
      const available = await getSessions();
      const candidates = sessionsInBurstRange(available, exportRange);
      if (candidates.length !== Object.keys(rangeLedger.value?.sessions || {}).length || candidates.some(item =>
        rangeLedger.value?.sessions[item.id]?.signature !== burstSessionSignature(item))) {
        errorMessage.value = 'The saved recordings in this range changed. Search / Update Range before exporting.';
        return;
      }
    }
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
    let staleSessionId = '';
    let staleRecord: BurstRecord | null = null;
    for (const record of records) {
      try {
        const player = prepareBurstComparison(
          record, summaries.get(record.sessionId)!, names, currentRanks.get(record.playerKey) || 0, conditionNames
        );
        if (exportRange) player.sessionStartMs = record.sessionStartMs ?? null;
        prepared.push(player);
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
      // Export is user-initiated. Refresh only the changed source recording;
      // never substitute a new winning window silently in a shared report.
      const available = await getSessions();
      const item = available.find(s => s.id === staleSessionId);
      const sessionName = item?.name || records.find(r => r.sessionId === staleSessionId)?.sessionName || staleSessionId;
      if (item) {
        const summary = summaries.get(staleSessionId)!;
        const updatedRecords = computeSessionBursts(summary, staleSessionId, sessionName);
        // If a freshly calculated record cannot be exported from the *same*
        // summary, refreshing the cache again cannot help. Report the problem
        // rather than sending the user through an endless refresh loop.
        const failedRecord = staleRecord;
        const refreshedMatch = failedRecord && updatedRecords.find(r =>
          r.playerKey === failedRecord.playerKey && r.arcanaName === failedRecord.arcanaName && r.timeShiftCategory === failedRecord.timeShiftCategory);
        if (refreshedMatch) {
          try {
            prepareBurstComparison(refreshedMatch, summary, names, 0);
          } catch (error) {
            if (!(error instanceof BurstRecordMismatchError)) throw error;
            errorMessage.value = `${sessionName} still fails comparison verification after recalculation. Repeating Export will not fix it. Please provide the source .ndjson recording for diagnosis.`;
            return;
          }
        }
        ledger.value.sessions[staleSessionId] = {
          signature: burstSessionSignature(item), records: updatedRecords,
        };
      } else {
        delete ledger.value.sessions[staleSessionId];
      }
      refreshLedger();
      persistIndex();
      errorMessage.value = item
        ? `${sessionName} was refreshed from its saved recording. Review the updated rankings and select Export Comparison again.`
        : 'A source recording is no longer available. The leaderboard entry was removed.';
      return;
    }
    downloadBurstComparisonHTML(arcanaName, prepared, exportRange ? { from: exportRange.from, through: exportRange.through, timeZone: exportRange.timeZone } : undefined);
    statusMessage.value = `Exported ${prepared.length} player${prepared.length === 1 ? '' : 's'} for ${arcanaName}.`;
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : 'Unable to export this comparison.';
    console.warn('Burst comparison export failed:', error);
  } finally { if (!isUnmounted) exporting.value = false; }
}

// Temporary failures are deliberately excluded from cache reuse until a fresh read succeeds.
const rangeRejectedIds = new Set<string>();
async function searchDateRange(): Promise<void> {
  if (scanning.value || exporting.value) return;
  let range: ResolvedBurstDateRange;
  try { range = resolveBurstDateRange(fromDate.value || '', throughDate.value || ''); }
  catch (error) { errorMessage.value = error instanceof Error ? error.message : 'Invalid date range.'; return; }
  scanning.value = true; rangeScanning.value = true; discovering.value = true;
  statusMessage.value = ''; errorMessage.value = ''; completed.value = 0; toProcess.value = 0; currentSession.value = '';
  const token = ++runId;
  const cancelled = () => isUnmounted || token !== runId;
  try {
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    if (cancelled()) return;
    const available = await getSessions();
    if (cancelled()) return;
    const primary = { version: ledger.value.version, sessions: { ...ledger.value.sessions } };
    const previous = rangeLedger.value ? { version: rangeLedger.value.version, sessions: { ...rangeLedger.value.sessions } } : null;
    for (const id of rangeRejectedIds) { delete primary.sessions[id]; if (previous) delete previous.sessions[id]; }
    discovering.value = false;
    const result = await buildBurstRangeIndex(available, range, primary, previous, getSessionSummary,
      (done, total, name) => { if (!cancelled()) { completed.value = done; toProcess.value = total; currentSession.value = name; } }, cancelled);
    if (cancelled() || result.cancelled) return;
    rangeLedger.value = result.index;
    activeRange.value = range;
    rangeFailures.value = result.failures;
    for (const id of Object.keys(result.index.sessions)) rangeRejectedIds.delete(id);
    statusMessage.value = `${result.total - result.failures} / ${result.total} recording(s) evaluated · ${result.reused} reused from current cache.`;
    if (result.failures) errorMessage.value = 'Some recordings could not be read. Range results are incomplete; retry the search.';
  } catch (error) {
    errorMessage.value = 'Unable to search the requested range. Previous results, if any, are unchanged.';
    console.warn('Historical leaderboard search failed:', error);
  } finally {
    if (!cancelled()) { scanning.value = false; rangeScanning.value = false; discovering.value = false; currentSession.value = ''; }
  }
}
function returnToAllTime(): void {
  if (scanning.value || exporting.value) return;
  activeRange.value = null; rangeLedger.value = null; rangeFailures.value = 0; rangeRejectedIds.clear();
  statusMessage.value = ''; errorMessage.value = '';
}
function exportRangeCsv(): void {
  if (!activeRange.value || !selectedArcana.value || scanning.value || exporting.value || rangeFailures.value || !ranked.value.length) return;
  const content = buildBurstRangeCsv(ranked.value, selectedArcana.value.name, activeRange.value);
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a'); link.href = url;
  link.download = `midir-${selectedArcana.value.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${timeShiftCategory.value}-${burstRangeFilename(activeRange.value)}.csv`;
  document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
async function scanNewSessions(): Promise<void> {
  if (scanning.value) return;
  if (exporting.value || activeRange.value) return;
  scanning.value = true;
  discovering.value = true;
  statusMessage.value = '';
  errorMessage.value = '';
  completed.value = 0;
  currentSession.value = '';
  const token = ++runId;
  try {
    // The user opted in to this scan. Let the pending state paint first.
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    if (isUnmounted || token !== runId) return;
    const available = (await getSessions()).filter(s => s.id !== 'live' && s.id !== 'live-session.ndjson' && s.id.endsWith('.ndjson'));
    if (isUnmounted || token !== runId) return;
    const names: Record<string, string> = {};
    for (const item of available) names[item.id] = item.name;
    knownSessionNames.value = names;
    if (retainAvailableBurstSessions(ledger.value, new Set(available.map(s => s.id)))) {
      refreshLedger();
      persistIndex();
    }
    const newSessions = available.filter(session => ledger.value.sessions[session.id]?.signature !== burstSessionSignature(session));
    toProcess.value = newSessions.length;
    discovering.value = false;
    let failures = 0;
    // Deliberately serial and exclusively user-initiated: nothing runs during
    // live capture, on a timer, or from the session-saving path.
    for (const session of newSessions) {
      if (isUnmounted || token !== runId) return;
      currentSession.value = session.name;
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      if (isUnmounted || token !== runId) return;
      try {
        const summary = await getSessionSummary(session.id);
        if (isUnmounted || token !== runId) return;
        ledger.value.sessions[session.id] = {
          signature: burstSessionSignature(session),
          records: computeSessionBursts(summary, session.id, session.name),
        };
        refreshLedger();
        persistIndex();
      } catch (error) {
        failures++;
        console.warn('Could not index saved session for burst leaderboard:', session.id, error);
      }
      completed.value++;
    }
    if (failures) errorMessage.value = `${failures} session(s) could not be read. Select Update Leaderboards to retry.`;
    statusMessage.value = newSessions.length ? `${newSessions.length - failures} recording(s) indexed${failures ? `; ${failures} failed` : ''}.` : 'Already up to date. No new recordings.';
  } catch (error) {
    if (!isUnmounted) {
      errorMessage.value = 'Unable to list saved sessions. Try checking again.';
      console.warn('Burst leaderboard session discovery failed:', error);
    }
  } finally {
    if (!isUnmounted && token === runId) {
      scanning.value = false;
      discovering.value = false;
      currentSession.value = '';
    }
  }
}
function rebuildIndex(): void {
  if (scanning.value) return;
  if (exporting.value || activeRange.value) return;
  ledger.value = newBurstIndex();
  persistIndex();
  void scanNewSessions();
}
onUnmounted(() => { isUnmounted = true; runId++; });
</script>

<style scoped>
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
.session-col { max-width: 260px; }
</style>
