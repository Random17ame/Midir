<template>
  <v-card variant="outlined" class="pa-4 mb-4">
    <div class="text-h6 mb-2">Automatic session saving</div>
    <p class="text-body-2 text-medium-emphasis mb-3">Optional host-side saving. Works with the meter window closed. Manual save and clear remain available.</p>
    <v-select v-model="mode" :items="modes" label="Save trigger" :disabled="busy || !loaded" variant="outlined" density="comfortable" />
    <template v-if="mode !== 'disabled'">
      <v-text-field v-model.number="delaySeconds" label="Safety delay (seconds)" type="number" :min="0" :max="120" :step="1" variant="outlined" hint="If another encounter starts during the delay, saving waits for its end." persistent-hint :disabled="busy || !loaded" />
      <v-text-field v-if="mode === 'timed'" v-model.number="intervalMinutes" label="Recording duration (minutes)" type="number" :min="1" :max="1440" :step="1" variant="outlined" hint="Measured from the first recognized encounter; save at a safe boundary after the interval." persistent-hint :disabled="busy || !loaded" />
      <p class="text-caption text-medium-emphasis mb-3">Allow time between fights. A new encounter that begins during the actual disk write may have delayed or missing initial packets. Applying these settings copies this device's current session naming and scheduler preferences to the host for unattended saves.</p>
    </template>
    <v-btn color="primary" variant="tonal" :loading="busy" :disabled="!loaded || !valid" @click="apply">Apply auto-save settings</v-btn>
    <v-alert v-if="message" :type="failed ? 'warning' : 'success'" density="compact" variant="tonal" class="mt-3">{{ message }}</v-alert>
  </v-card>
</template>
<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { sessionNamePreferences } from '@/store';
import { normalizeSessionNamePreferences } from '@/utils/sessionNameFormat';
const modes = [
  {title:'Disabled',value:'disabled'},
  {title:'Encounter end (including wipes)',value:'encounter-end'},
  {title:'Encounter clear (individual gates)',value:'encounter-clear'},
  {title:'Dungeon clear (final gate or standalone)',value:'dungeon-clear'},
  {title:'Timed session — next encounter end',value:'timed'},
];
const mode=ref('disabled'), delaySeconds=ref(30), intervalMinutes=ref(60);
const busy=ref(false),loaded=ref(false),message=ref(''),failed=ref(false);
const valid=computed(()=>Number.isInteger(delaySeconds.value)&&delaySeconds.value>=0&&delaySeconds.value<=120&&Number.isInteger(intervalMinutes.value)&&intervalMinutes.value>=1&&intervalMinutes.value<=1440);
onMounted(async()=>{try{const r=await fetch('/api/state/autosave',{cache:'no-store'});if(!r.ok)throw new Error('Unable to load auto-save settings');const s=await r.json();mode.value=s.mode;delaySeconds.value=s.delaySeconds;intervalMinutes.value=s.intervalMinutes;loaded.value=true;}catch(e){failed.value=true;message.value=String(e)}});
async function apply(){if(!valid.value||busy.value)return;busy.value=true;message.value='';try{const r=await fetch('/api/state/autosave',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({mode:mode.value,delaySeconds:delaySeconds.value,intervalMinutes:intervalMinutes.value,naming:normalizeSessionNamePreferences(sessionNamePreferences.value)})});if(!r.ok)throw new Error('Unable to save auto-save settings');failed.value=false;message.value='Auto-save settings saved on the host.'}catch(e){failed.value=true;message.value=String(e)}finally{busy.value=false}}
</script>
