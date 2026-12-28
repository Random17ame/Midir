<template><v-dialog :model-value="!!pendingReportLink" persistent max-width="520"><v-card v-if="pendingReportLink"><v-card-title>Create Share Link</v-card-title><v-card-text>
 <p class="mb-3">{{pendingReportLink.filename}}<span v-if="pendingReportLink.kind==='bundle'"> · {{pendingReportLink.reportCount}} reports</span></p><v-alert type="warning" variant="tonal" density="compact" class="mb-3">Anyone with the link can view and download the complete report or batch, including embedded evidence. Only share recordings you have permission to disclose.</v-alert>
 <p v-if="!result" class="text-caption text-medium-emphasis mb-2">Already shared this report? Reuse an active link from Settings → Share Links instead of uploading it again.</p>
 <v-select v-if="!result" v-model="days" :items="[{title:'24 hours',value:1},{title:'7 days',value:7},{title:'30 days',value:30}]" label="Expires after" :disabled="busy"/>
 <v-alert v-if="error" type="error" variant="tonal">{{error}}</v-alert><template v-if="result"><v-text-field :model-value="result.url" label="Share URL" readonly/><p class="text-caption">Expires {{new Date(result.expires).toLocaleString()}}. Downloaded reports remain available offline. Find this link again under Settings → Share Links.</p></template>
 </v-card-text><v-card-actions><v-btn :disabled="busy" @click="close">{{result?'Done':'Cancel'}}</v-btn><v-btn :disabled="busy" variant="text" @click="download">{{pendingReportLink.kind==='bundle'?'Download ZIP':'Download HTML'}}</v-btn><v-spacer/><v-btn v-if="result" color="primary" @click="copy">{{copied?'Copied':'Copy link'}}</v-btn><v-btn v-else color="primary" :loading="busy" :disabled="busy" @click="publish">Upload &amp; create link</v-btn></v-card-actions></v-card></v-dialog></template>
<script setup lang="ts">
import {ref,watch} from 'vue';import {pendingReportLink,publishReport,downloadLocalReport,type SharedReport} from '@/utils/reportShare';
const days=ref(7),busy=ref(false),result=ref<SharedReport|null>(null),error=ref(''),copied=ref(false);
watch(pendingReportLink,()=>{result.value=null;error.value='';copied.value=false;});
function download(){const a=pendingReportLink.value;if(a)downloadLocalReport(a.filename,a.blob);}
function close(){if(!busy.value)pendingReportLink.value=null;}
async function publish(){if(!pendingReportLink.value||busy.value||result.value)return;busy.value=true;error.value='';try{result.value=await publishReport(pendingReportLink.value,days.value);}catch(e){error.value=e instanceof Error?e.message:'Unable to share report.';}finally{busy.value=false;}}
async function copy(){if(!result.value)return;try{await navigator.clipboard.writeText(result.value.url);copied.value=true;}catch{error.value='Select and copy the URL manually.';}}
</script>
