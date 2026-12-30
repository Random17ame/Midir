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
 <ol class="ml-5 mt-0 mb-3 text-body-2">
  <li class="mb-4">
   <strong>Create a Cloudflare account.</strong>
   <ul class="ml-5 mt-1">
    <li>Open the <a href="https://dash.cloudflare.com/" target="_blank" rel="noopener noreferrer">Cloudflare Dashboard</a>.</li>
    <li>Create a free Cloudflare account or sign in to an existing account.</li>
   </ul>
   <p class="text-caption text-medium-emphasis mt-1">Choose your account name carefully, as it may appear in your generated share links.</p>
  </li>
  <li class="mb-4">
   <strong>Create storage for your reports.</strong>
   <ul class="ml-5 mt-1">
    <li>In the sidebar, navigate to <strong>Storage &amp; databases → R2 Object Storage</strong>.</li>
    <li>If prompted, activate R2 and complete the billing setup.
     <p class="text-caption text-medium-emphasis mt-1 mb-1">Under normal usage, even several links a week should remain within the free monthly allowance. Excessive storage or traffic may incur charges.</p>
    </li>
    <li>Click <strong>Create Bucket</strong>.</li>
    <li>Enter <code>exports</code> as the bucket name (or choose your own name).</li>
    <li>Select <strong>Standard</strong> storage and leave the location on Automatic.</li>
    <li>Click <strong>Create Bucket</strong>.</li>
    <li>Leave public access disabled.</li>
   </ul>
  </li>
  <li class="mb-4">
   <strong>Create your Worker.</strong>
   <ul class="ml-5 mt-1">
    <li>In the sidebar, navigate to <strong>Compute → Workers &amp; Pages</strong>.</li>
    <li>Click <strong>Create application</strong>.</li>
    <li>Select <strong>Hello World</strong>.</li>
    <li>Name your Worker <code>share-links</code> (or choose your own name).</li>
    <li>Click <strong>Deploy</strong>.</li>
   </ul>
  </li>
  <li class="mb-4">
   <strong>Install Midir's sharing code.</strong>
   <ul class="ml-5 mt-1">
    <li>Click <strong>Copy Worker Code</strong> below.</li>
    <li>Return to Cloudflare and navigate to <strong>Compute → Workers &amp; Pages → share-links</strong> (or your chosen Worker name).</li>
    <li>Click <strong>Edit code</strong> in the upper-right corner.</li>
    <li>Click inside the code editor and press <strong>Ctrl+A</strong>, followed by <strong>Ctrl+V</strong> (Cmd+A and Cmd+V on macOS).</li>
    <li>Click <strong>Deploy</strong>.</li>
   </ul>
   <div class="d-flex flex-wrap ga-2 my-2"><v-btn size="small" variant="tonal" prepend-icon="mdi-content-copy" :disabled="busy" @click="copyWorker">Copy Worker Code</v-btn><v-btn size="small" variant="text" :disabled="busy" @click="showCode">Show code</v-btn></div>
   <v-textarea v-if="workerCodeVisible" :model-value="workerCode" label="Worker code (copy all)" readonly rows="5" hide-details class="mb-2"/>
  </li>
  <li class="mb-4">
   <strong>Connect your storage.</strong>
   <ul class="ml-5 mt-1">
    <li>Navigate to <strong>Compute → Workers &amp; Pages → share-links</strong>.</li>
    <li>On the <strong>Overview</strong> page, locate the <strong>Bindings</strong> section.</li>
    <li>Click <strong>Add a binding</strong>.</li>
    <li>Select <strong>R2 bucket</strong>.</li>
    <li>Enter the following:
     <dl class="ml-3 my-1">
      <dt class="font-weight-medium">Variable name</dt><dd class="ml-3"><code>REPORTS</code></dd>
      <dt class="font-weight-medium mt-1">R2 bucket</dt><dd class="ml-3"><code>exports</code> (or the bucket created in Step 2)</dd>
     </dl>
    </li>
    <li>Save and deploy your changes.</li>
   </ul>
  </li>
  <li class="mb-4">
   <strong>Create your private upload key.</strong>
   <ul class="ml-5 mt-1">
    <li>Return to Midir.</li>
    <li>Click <strong>Generate Upload Key</strong>, then <strong>Copy Upload Key</strong> below these instructions.</li>
    <li>Return to Cloudflare and navigate to <strong>Compute → Workers &amp; Pages → share-links → Settings</strong>.</li>
    <li>Find <strong>Variables and Secrets</strong> and click <strong>Add</strong>.</li>
    <li>Enter the following:
     <dl class="ml-3 my-1">
      <dt class="font-weight-medium">Type</dt><dd class="ml-3">Secret</dd>
      <dt class="font-weight-medium mt-1">Variable name</dt><dd class="ml-3"><code>UPLOAD_KEY</code></dd>
      <dt class="font-weight-medium mt-1">Value</dt><dd class="ml-3">Paste your copied key</dd>
     </dl>
    </li>
    <li>Click <strong>Deploy</strong>.</li>
   </ul>
   <p class="text-caption text-medium-emphasis mt-1">Keep this key private. It prevents unauthorized uploads to your storage.</p>
  </li>
  <li class="mb-4">
   <strong>Enable automatic cleanup.</strong>
   <ul class="ml-5 mt-1">
    <li>Navigate to <strong>Compute → Workers &amp; Pages → share-links → Settings</strong>.</li>
    <li>Find <strong>Triggers</strong> or <strong>Trigger Events</strong>.</li>
    <li>Add a <strong>Cron Trigger</strong>.</li>
    <li>Enter the following schedule: <code>15 * * * *</code></li>
    <li>Save your changes.</li>
   </ul>
   <p class="text-caption text-medium-emphasis mt-1">This automatically removes expired reports every hour.</p>
  </li>
  <li>
   <strong>Connect Midir to Cloudflare.</strong>
   <ul class="ml-5 mt-1">
    <li>Navigate to <strong>Compute → Workers &amp; Pages → share-links</strong>.</li>
    <li>On the <strong>Overview</strong> page, copy the website address displayed near the top (not a preview URL). It should look similar to: <code class="d-block my-1" style="overflow-wrap:anywhere">https://share-links.example.workers.dev</code></li>
    <li>Return to Midir and paste this address into <strong>Service URL</strong>.</li>
    <li>Click <strong>Save</strong>, then <strong>Test Connection</strong>.</li>
    <li>Once connected successfully, try sharing a saved session.</li>
   </ul>
  </li>
 </ol>
 <p class="text-body-2 mb-2"><strong>Already connected?</strong> If a Worker code update is needed, repeat Step 4 using your existing Worker. Keep your existing storage, binding and upload key.</p>
 <p class="text-caption text-medium-emphasis mb-2">The storage and Worker names are only suggestions. If you choose different names, select those when following the steps. Only <code>REPORTS</code> and <code>UPLOAD_KEY</code> must match exactly.</p>
 <p class="text-caption"><a href="https://developers.cloudflare.com/r2/pricing/" target="_blank" rel="noopener noreferrer">Storage pricing</a> · <a href="https://developers.cloudflare.com/workers/platform/pricing/" target="_blank" rel="noopener noreferrer">Worker pricing</a>. The optional setup ZIP includes the full guide, code and command-line scripts.</p><v-btn class="mt-3" variant="tonal" prepend-icon="mdi-download" :disabled="busy" @click="downloadSetup">Download setup package</v-btn></v-expansion-panel-text></v-expansion-panel></v-expansion-panels>
 <template v-if="config?.canManage"><v-text-field v-model="url" label="Service URL" placeholder="https://share-links.example.workers.dev" :disabled="busy"/><v-text-field v-model="key"  :type="keyVisible ? 'text' : 'password'" autocomplete="off" label="Private upload key (blank retains key for unchanged URL)" :disabled="busy"/><div class="d-flex flex-wrap ga-2 mb-2"><v-btn size="small" variant="tonal" :disabled="busy || config.configured || !!key" @click="generateKey">Generate Upload Key</v-btn><v-btn size="small" variant="text" :disabled="busy || !key" @click="copyKey">Copy Upload Key</v-btn><v-btn size="small" variant="text" :disabled="busy || !key" @click="keyVisible=!keyVisible">{{keyVisible ? 'Hide key' : 'Show key'}}</v-btn></div><v-switch v-model="lan" label="Allow trusted LAN devices to create public share links" :disabled="busy"/>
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
