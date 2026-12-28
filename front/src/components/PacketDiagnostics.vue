<template>
  <v-card variant="outlined" class="pa-4 mb-4">
    <div class="d-flex align-center justify-space-between flex-wrap ga-2 mb-2">
      <div class="text-h6">Packet diagnostics</div>
      <v-chip v-if="status.active" color="warning" size="small" variant="tonal">Recording · {{ remaining }}s</v-chip>
      <v-chip v-else-if="status.file" size="small" color="success" variant="tonal">Capture finished</v-chip>
      <v-chip v-else size="small" variant="tonal">Off</v-chip>
    </div>
    <p class="text-body-2 text-medium-emphasis mb-3">
      Record incoming game payloads, all decoded opcodes and combat parsing outcomes for troubleshooting.
      Starts only on request and stops after 120 seconds or 32 MiB. Does not restart capture or alter saved sessions.
    </p>
    <v-alert type="warning" variant="tonal" density="compact" class="mb-3">
      Raw data can contain player names, chat, IDs, IP addresses and other private information. Capture only a short combat test while already logged in; don't post these files publicly.
    </v-alert>
    <div v-if="status.file" class="text-caption mb-3">
      {{ status.records.toLocaleString() }} records · {{ (status.bytes / 1048576).toFixed(2) }} MiB
      <v-progress-linear :model-value="Math.min(100, status.bytes / 33554432 * 100)" color="primary" class="my-2" />
      <div class="d-flex ga-3 flex-wrap">
        <span>Network: {{ count('filtered_network_packets') }}</span>
        <span>Decoded: {{ count('frame') }}</span>
        <span>0x7926 (legacy): {{ status.opcodes?.['0x7926'] || 0 }}</span>
        <span>0x7936 (new): {{ status.opcodes?.['0x7936'] || 0 }}</span>
        <span>Hits: {{ count('combat_hit') }}</span>
        <span>Frame errors: {{ count('frame_error') }}</span>
        <span>Combat errors: {{ count('combat_pack_error') + count('nested_message_error') + count('nested_action_error') }}</span>
      </div>
      <p v-if="!status.active" class="mt-1">Stopped: {{ status.reason }}. Stored in logs/packet-diagnostics.</p>
      <p v-if="status.error" class="text-error mt-1">File error: {{ status.error }}</p>
    </div>
    <div class="d-flex align-center flex-wrap ga-2">
      <v-btn v-if="!status.active" color="primary" variant="tonal" :disabled="!loaded || busy" @click="action('start')">Start diagnostics</v-btn>
      <v-btn v-else color="warning" variant="tonal" :disabled="busy" @click="action('stop')">Stop diagnostics</v-btn>
      <v-btn v-if="status.active" variant="outlined" :disabled="busy" @click="action('mark')">Mark test</v-btn>
      <v-btn v-if="status.file && !status.active" color="primary" variant="outlined" prepend-icon="mdi-download" href="/api/packet-diagnostics/download" download>Download log</v-btn>
    </div>
    <p v-if="status.active" class="text-caption text-medium-emphasis mt-2">Mark the test, then perform a few normal attacks and skills. Recording continues if this settings page is closed.</p>
    <v-alert v-if="error" class="mt-3" type="warning" variant="tonal" density="compact">{{ error }}</v-alert>
  </v-card>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
type DiagnosticsStatus = {
  active: boolean;
  file?: string;
  endsAt?: string;
  bytes: number;
  records: number;
  counts?: Record<string, number>;
  opcodes?: Record<string, number>;
  reason?: string;
  error?: string;
};
const status = ref<DiagnosticsStatus>({active:false,bytes:0,records:0});
const loaded = ref(false), busy = ref(false), error = ref('');
const now = ref(Date.now());
const remaining = computed(() => Math.max(0, Math.ceil((Date.parse(status.value.endsAt || '') - now.value) / 1000)) || 0);
const count = (key:string) => status.value.counts?.[key] || 0;
let timer: ReturnType<typeof setInterval> | undefined;
let disposed = false;
let polling = false;
let generation = 0;
async function refresh() {
  if (busy.value || polling || disposed) return;
  polling = true;
  const current = generation;
  now.value = Date.now();
  try {
    const res = await fetch('/api/packet-diagnostics/status',{cache:'no-store'});
    if (!res.ok) throw new Error((await res.text()).trim());
    const value: DiagnosticsStatus = await res.json();
    if (!disposed && generation === current) { status.value = value; if (!loaded.value) error.value = ''; loaded.value = true; }
  } catch (e) {
    if (!disposed && generation === current) { error.value = String(e); loaded.value = false; }
  } finally { polling = false; }
}
async function action(name:'start'|'stop'|'mark') {
  if (busy.value) return;
  generation++;
  busy.value = true;
  error.value = '';
  try {
    const res = await fetch('/api/packet-diagnostics/'+name,{method:'POST',headers:{'X-Midir-Diagnostics':'1'}});
    if (!res.ok) throw new Error((await res.text()).trim());
    status.value = await res.json();
    now.value = Date.now();
  } catch(e) {error.value=String(e);}
  finally {busy.value=false;}
}
onMounted(() => {void refresh(); timer = setInterval(refresh,1000);});
onUnmounted(() => {disposed = true; if (timer !== undefined) clearInterval(timer);});
</script>
