<template>
 <v-dialog :model-value="!!pendingDiscordShare" persistent max-width="560">
  <v-card v-if="pendingDiscordShare">
   <v-card-title>Share to Discord</v-card-title>
   <v-card-text>
    <div class="d-flex align-center ga-2 mb-3"><v-icon>mdi-folder-zip-outline</v-icon><div style="overflow-wrap:anywhere">{{ pendingDiscordShare.filename }}<div class="text-caption">{{ (pendingDiscordShare.blob.size/1048576).toFixed(2) }} MiB</div></div></div>
    <v-alert v-if="error" type="error" variant="tonal" class="mb-3">{{ error }}</v-alert>
    <v-alert v-if="sent" type="success" variant="tonal" class="mb-3">Sent to Discord.</v-alert>
    <div v-if="!destinations.length && !loading" class="text-body-2 mb-3">Add a webhook in Settings → Discord Sharing. You can still download this ZIP.</div>
    <v-select v-model="destination" :items="destinations" item-title="name" item-value="id" label="Destination" :disabled="busy || sent" :loading="loading"/>
    <v-radio-group v-model="summary" :disabled="busy || sent" hide-details><v-radio :value="true" label="Encounter & participant summary"/><v-radio :value="false" label="Attachment only"/></v-radio-group>
    <v-sheet v-if="summary" border rounded="lg" class="pa-3 mb-3"><div class="font-weight-medium">{{ pendingDiscordShare.summary.title }}</div><div class="text-body-2" style="white-space:pre-wrap;overflow-wrap:anywhere">{{ pendingDiscordShare.summary.description }}</div></v-sheet>
    <v-textarea v-model="message" label="Optional message" rows="2" maxlength="2000" counter :disabled="busy || sent"/>
    <v-checkbox v-model="localCopy" label="Also save a local ZIP" hide-details :disabled="busy || sent"/>
    <p class="text-caption mt-2">Private reports mask names in the summary and report display; embedded combat evidence may still contain original identities. Only share with trusted recipients. Discord attachment limits apply.</p>
    <v-progress-linear v-if="busy" indeterminate class="mt-3"/><div v-if="progress" class="text-caption mt-2" role="status">{{ progress }}</div>
   </v-card-text>
   <v-card-actions><v-btn variant="text" :disabled="busy" @click="download">Download ZIP</v-btn><v-spacer/><v-btn variant="text" :disabled="busy" @click="close">{{ sent?'Done':'Cancel' }}</v-btn><v-btn color="primary" :loading="busy" :disabled="busy || loading || sent || !destination" @click="send">Share</v-btn></v-card-actions>
  </v-card>
 </v-dialog>
</template>
<script setup lang="ts">
import {ref,watch} from 'vue';
import {pendingDiscordShare,listDiscordDestinations,sendDiscordArtifact,downloadShareArtifact,type DiscordDestination} from '@/utils/discordShare';
const destinations=ref<DiscordDestination[]>([]),destination=ref(''),loading=ref(false),busy=ref(false),sent=ref(false),error=ref(''),progress=ref(''),summary=ref(true),localCopy=ref(true),message=ref('');
let lastDestination='';try{lastDestination=localStorage.getItem('midir-discord-destination')||'';}catch{/* optional */}
watch(pendingDiscordShare,async a=>{if(!a)return;sent.value=false;error.value='';progress.value='';message.value='';summary.value=true;localCopy.value=true;loading.value=true;destinations.value=[];destination.value='';try{const rows=await listDiscordDestinations();if(pendingDiscordShare.value!==a)return;destinations.value=rows;destination.value=rows.some(d=>d.id===lastDestination)?lastDestination:rows[0]?.id||'';}catch(e){if(pendingDiscordShare.value===a)error.value=e instanceof Error?e.message:'Unable to load destinations.';}finally{if(pendingDiscordShare.value===a)loading.value=false;}});
function download(){if(pendingDiscordShare.value)downloadShareArtifact(pendingDiscordShare.value);}
function close(){if(!busy.value)pendingDiscordShare.value=null;}
async function send(){const a=pendingDiscordShare.value;if(!a||busy.value||sent.value||!destination.value)return;busy.value=true;error.value='';progress.value='Preparing ZIP upload…';try{await sendDiscordArtifact(destination.value,a,summary.value,message.value,p=>progress.value=p);sent.value=true;lastDestination=destination.value;try{localStorage.setItem('midir-discord-destination',lastDestination);}catch{/* optional */}if(localCopy.value)downloadShareArtifact(a);}catch(e){error.value=e instanceof Error?e.message:'Share failed.';if(localCopy.value)downloadShareArtifact(a);}finally{busy.value=false;progress.value='';}}
</script>
