<template><div class="pa-3">
 <div class="text-h6 mb-2">Share Links</div>
 <v-alert v-if="error" type="error" variant="tonal" class="mb-2">{{error}}</v-alert><v-alert v-if="status" type="success" variant="tonal" class="mb-2">{{status}}</v-alert>
 <v-card v-if="config?.configured && config.canManage" variant="outlined" class="pa-3 mb-4">
  <div class="d-flex align-center flex-wrap ga-2 mb-2"><div class="font-weight-medium">Active share links ({{activeReports.length}})</div><v-spacer/><v-btn size="small" variant="text" prepend-icon="mdi-refresh" :loading="busy" :disabled="busy" @click="refresh">Refresh</v-btn></div>
  <p class="text-body-2 text-medium-emphasis mb-3">Copy an existing link instead of exporting the same report again. Links remain available until they expire or are revoked.</p>
  <v-text-field v-if="activeReports.length" v-model="search" label="Find a shared report" prepend-inner-icon="mdi-magnify" clearable density="compact" hide-details class="mb-2"/>
  <p v-if="!historyLoaded" class="text-caption">{{busy?'Loading active links…':'Unable to load active links. Use Refresh to try again.'}}</p>
  <p v-else-if="!activeReports.length" class="text-caption">No active share links.</p>
  <p v-else-if="!filteredReports.length" class="text-caption">No matching reports.</p>
  <div v-for="r in filteredReports" :key="r.id" class="py-2" style="border-bottom:1px solid rgba(var(--v-theme-on-surface),.12)">
   <div class="font-weight-medium text-body-2" style="overflow-wrap:anywhere">{{r.filename || r.title}}</div>
   <div v-if="r.filename" class="text-caption">{{r.title}}</div>
   <div class="text-caption text-medium-emphasis"><span v-if="r.reportCount">{{r.reportCount}} reports · </span>Expires {{new Date(r.expires).toLocaleString()}}</div>
   <v-text-field :model-value="r.url" readonly density="compact" variant="outlined" hide-details class="mt-2" aria-label="Share URL" @focus="selectURL"/>
   <div class="d-flex flex-wrap ga-1 mt-1"><v-btn size="small" variant="tonal" prepend-icon="mdi-content-copy" :disabled="busy" @click="copyReport(r)">{{copiedId===r.id?'Copied':'Copy link'}}</v-btn><v-btn size="small" variant="text" :disabled="busy" @click="openReport(r)">Open</v-btn><v-btn size="small" variant="text" :disabled="busy" @click="revoke(r)">Revoke</v-btn></div>
  </div>
 </v-card>
 <v-expansion-panels class="mb-4" v-model="setupPanel"><v-expansion-panel value="setup"><v-expansion-panel-title>Set up your own report service</v-expansion-panel-title><v-expansion-panel-text>
 <p class="text-body-2 my-2">Browser-only setup. No terminal, Node.js, or AI prompt required. Already connected? To enable batch links, copy and deploy the updated Worker code in your existing Worker. Keep your bucket, key and bindings.</p>
 <ol class="ml-5 my-2 text-body-2">
  <li class="mb-2"><strong>Create storage.</strong> Open the <a href="https://dash.cloudflare.com/" target="_blank" rel="noopener noreferrer">Cloudflare dashboard</a> and enable R2. Create a Standard bucket named <code>midir-private-reports</code>. Keep public access disabled.</li>
  <li class="mb-2"><strong>Create a Worker.</strong> Workers &amp; Pages → Create application → Hello World → Deploy. Name it <code>midir-report-sharing</code> or choose an unused name. Set a neutral workers.dev subdomain if asked. Skip AI or Git onboarding.</li>
  <li class="mb-2"><strong>Install the code.</strong> Open Edit code. Replace all template JavaScript with the code below and Deploy.
   <div class="d-flex flex-wrap ga-2 my-2"><v-btn size="small" variant="tonal" prepend-icon="mdi-content-copy" :disabled="busy" @click="copyWorker">Copy Worker Code</v-btn><v-btn size="small" variant="text" :disabled="busy" @click="showCode">Show code</v-btn></div>
   <v-textarea v-if="workerCodeVisible" :model-value="workerCode" label="Worker code (copy all)" readonly rows="5" hide-details class="mb-2"/>
  </li>
  <li class="mb-2"><strong>Connect storage.</strong> Worker → Bindings → Add binding → R2 bucket. Variable name: <code>REPORTS</code>. Select the bucket from step 1 and save/deploy.</li>
  <li class="mb-2"><strong>Set your key.</strong> Use Generate Upload Key below, then Copy Upload Key. In the Worker, Settings → Variables and Secrets → Add → Secret. Name: <code>UPLOAD_KEY</code>. Paste the key and deploy/save. Keep the key private; never paste it into the source code.</li>
  <li class="mb-2"><strong>Enable cleanup.</strong> Worker → Settings → Triggers → Cron Triggers (or Trigger Events). Add <code>15 * * * *</code> to delete expired reports every hour.</li>
  <li><strong>Connect Midir.</strong> Copy the production HTTPS workers.dev address from the Worker overview into Service URL below (not a preview URL). Save and Test connection, then try sharing a report. To remove your username from the address, change Your subdomain on the Workers &amp; Pages page. This affects every Worker in the account and may break old links. Update the URL here and re-enter your existing key.</li>
 </ol>
 <p class="text-caption">Each user deploys their own service. <a href="https://developers.cloudflare.com/r2/pricing/" target="_blank" rel="noopener noreferrer">R2 pricing</a> · <a href="https://developers.cloudflare.com/workers/platform/pricing/" target="_blank" rel="noopener noreferrer">Workers pricing</a>. Usage charges may apply. The optional setup ZIP includes the full guide, code and command-line scripts.</p><v-btn class="mt-3" variant="tonal" prepend-icon="mdi-download" :disabled="busy" @click="downloadSetup">Download setup package</v-btn></v-expansion-panel-text></v-expansion-panel></v-expansion-panels>
 <template v-if="config?.canManage"><v-text-field v-model="url" label="Service URL" placeholder="https://midir-report-sharing.example.workers.dev" :disabled="busy"/><v-text-field v-model="key"  :type="keyVisible ? 'text' : 'password'" autocomplete="off" label="Private upload key (blank retains key for unchanged URL)" :disabled="busy"/><div class="d-flex flex-wrap ga-2 mb-2"><v-btn size="small" variant="tonal" :disabled="busy || config.configured || !!key" @click="generateKey">Generate Upload Key</v-btn><v-btn size="small" variant="text" :disabled="busy || !key" @click="copyKey">Copy Upload Key</v-btn><v-btn size="small" variant="text" :disabled="busy || !key" @click="keyVisible=!keyVisible">{{keyVisible ? 'Hide key' : 'Show key'}}</v-btn></div><v-switch v-model="lan" label="Allow trusted LAN devices to create public share links" :disabled="busy"/>
 <div class="d-flex flex-wrap ga-2"><v-btn color="primary" :disabled="busy" @click="save">Save</v-btn><v-btn :disabled="busy||!config.configured" @click="test">Test connection</v-btn><v-btn :disabled="busy||!config.configured" @click="disconnect">Disconnect</v-btn></div>
 </template>
 <v-alert v-else-if="config" type="info" variant="tonal">Manage Share Links using localhost on the capture computer. LAN uploads require the host's explicit permission.</v-alert>
 <p class="text-caption mt-3">Anyone with a link can read and download the complete report. Private exports are not supported for hosting because embedded evidence may reveal names. Disconnecting does not revoke existing links. Never expose Midir to the internet or distribute share-links.json.</p>
</div></template>
<script setup lang="ts">
import {ref,computed,onMounted,onUnmounted} from 'vue';
import {downloadShareSetup,getShareWorkerCode,getShareConfig,saveShareConfig,disconnectShare,testShare,listSharedReports,activeSharedReports,revokeSharedReport,type ReportShareConfig,type SharedReport} from '@/utils/reportShare';
const config=ref<ReportShareConfig|null>(null),url=ref(''),key=ref(''),lan=ref(false),busy=ref(false),error=ref(''),status=ref(''),reports=ref<SharedReport[]>([]);
const search=ref<string|null>(''),now=ref(Date.now()),copiedId=ref(''),historyLoaded=ref(false),setupPanel=ref<string|undefined>(undefined);
const activeReports=computed(()=>activeSharedReports(reports.value,now.value));
const filteredReports=computed(()=>activeSharedReports(activeReports.value,now.value,search.value||''));
let timer: ReturnType<typeof setInterval>|undefined;
const workerCode=ref(''),workerCodeVisible=ref(false),keyVisible=ref(false);
async function run(fn:()=>Promise<void>){if(busy.value)return;busy.value=true;error.value='';status.value='';try{await fn();}catch(e){error.value=e instanceof Error?e.message:'Share Links request failed.';}finally{busy.value=false;}}
async function load(){const c=await getShareConfig();config.value=c;url.value=c.url;lan.value=c.lan;key.value='';keyVisible.value=false;reports.value=[];historyLoaded.value=false;copiedId.value='';setupPanel.value=c.configured?undefined:'setup';if(c.canManage&&c.configured)await fetchReports();}
async function fetchReports(){historyLoaded.value=false;reports.value=[];copiedId.value='';reports.value=await listSharedReports();now.value=Date.now();historyLoaded.value=true;}
onMounted(()=>{void run(load);timer=setInterval(()=>{now.value=Date.now();},1000);});
onUnmounted(()=>{if(timer!==undefined)clearInterval(timer);});
async function fetchCode(){if(!workerCode.value)workerCode.value=await getShareWorkerCode();}
function showCode(){void run(async()=>{await fetchCode();workerCodeVisible.value=!workerCodeVisible.value;});}
function copyWorker(){void run(async()=>{await fetchCode();try{await navigator.clipboard.writeText(workerCode.value);status.value='Worker code copied.';}catch{workerCodeVisible.value=true;status.value='Select and copy the displayed Worker code.';}});}
function generateKey(){if(!config.value?.canManage||config.value.configured||key.value)return;void run(async()=>{key.value=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');keyVisible.value=false;status.value='Upload key generated. Copy it to the Worker secret before saving.';});}
function copyKey(){void run(async()=>{if(!config.value?.canManage||!key.value)return;try{await navigator.clipboard.writeText(key.value);status.value='Upload key copied. Keep it private.';}catch{keyVisible.value=true;status.value='Select and copy the key manually.';}});}
function downloadSetup(){void run(downloadShareSetup);}
function save(){void run(async()=>{await saveShareConfig(url.value,key.value,lan.value);await load();status.value='Settings saved.';});}
function test(){void run(async()=>{const s=await testShare();if(s.service!=='midir-report-sharing'||![1,2].includes(s.version))throw new Error('Unexpected service version.');status.value=s.version===1?'Connection verified. Deploy the new Worker code to enable batch links.':'Connection verified. Batch links available.';});}
function refresh(){void run(fetchReports);}
function selectURL(e:FocusEvent){if(e.target instanceof HTMLInputElement)e.target.select();}
function stillActive(r:SharedReport){now.value=Date.now();return activeReports.value.some(row=>row.id===r.id);}
function copyReport(r:SharedReport){if(!stillActive(r))return;void run(async()=>{try{await navigator.clipboard.writeText(r.url);copiedId.value=r.id;status.value='Share link copied.';}catch{status.value='Select and copy the displayed URL manually.';}});}
function openReport(r:SharedReport){if(stillActive(r))window.open(r.url,'_blank','noopener,noreferrer');}
function revoke(r:SharedReport){if(confirm('Revoke this link? Previously downloaded reports remain accessible.'))void run(async()=>{await revokeSharedReport(r.id);reports.value=reports.value.filter(row=>row.id!==r.id);if(copiedId.value===r.id)copiedId.value='';await fetchReports();status.value='Link revoked.';});}
function disconnect(){if(confirm('Disconnect this service? Existing links remain active until revoked or expired.'))void run(async()=>{await disconnectShare();await load();});}
</script>
