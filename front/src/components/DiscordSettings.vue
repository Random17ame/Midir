<template>
 <div class="pa-3">
  <div class="text-h6 mb-2">Discord Sharing</div>
  <v-alert v-if="!available" type="info" variant="tonal">You can share to saved destinations from your local-network device. Open Midir using localhost on the capture computer to add, test or remove webhooks.</v-alert>
  <template v-else>
   <v-card variant="outlined" class="pa-3 mb-4">
    <div class="font-weight-medium">Create a Discord webhook</div>
    <ol class="ml-5 my-2 text-body-2"><li>Open your Discord server's Server Settings.</li><li>Go to Integrations → Webhooks.</li><li>Create a New Webhook, name it Midir and select the channel.</li><li>Copy Webhook URL and paste it below.</li></ol>
    <p class="text-caption">You need Manage Webhooks permission. Keep the URL secret. <a href="https://support.discord.com/hc/en-us/articles/228383668-Intro-to-Webhooks" target="_blank" rel="noopener noreferrer">Official Discord guide</a>.</p>
   </v-card>
   <v-alert v-if="error" type="error" variant="tonal" class="mb-3">{{ error }}</v-alert>
   <v-alert v-if="status" type="success" variant="tonal" class="mb-3">{{ status }}</v-alert>
   <v-list v-if="destinations.length" class="mb-3">
    <v-list-item v-for="d in destinations" :key="d.id" :title="d.name" subtitle="Webhook saved locally">
     <template #append><v-btn size="small" variant="tonal" :disabled="busy" @click="test(d.id)">Test</v-btn><v-btn icon="mdi-delete-outline" variant="text" size="small" :disabled="busy" aria-label="Remove destination" @click="remove(d)"></v-btn></template>
    </v-list-item>
   </v-list>
   <v-text-field v-model="name" label="Destination name" maxlength="80" :disabled="busy" placeholder="Party Reports"/>
   <v-text-field v-model="url" label="Webhook URL" type="password" autocomplete="off" :disabled="busy" placeholder="https://discord.com/api/webhooks/…"/>
   <v-btn color="primary" :disabled="busy || !name.trim() || !url.trim()" :loading="busy" @click="save">Add destination</v-btn>
   <p class="text-caption mt-3">Test sends a confirmation message. Anyone who can access this Midir instance on your trusted local network can send to saved destinations. Do not expose the Midir port to the internet. URLs are stored on this computer, not included in exports. To replace a webhook, add the new destination and remove the old one. Do not share or commit discord-webhooks.json.</p>
  </template>
 </div>
</template>
<script setup lang="ts">
import {ref,onMounted} from 'vue';
import {localDiscordAvailable,listDiscordDestinations,addDiscordDestination,removeDiscordDestination,testDiscordDestination,type DiscordDestination} from '@/utils/discordShare';
const available=localDiscordAvailable();const destinations=ref<DiscordDestination[]>([]),name=ref(''),url=ref(''),busy=ref(false),error=ref(''),status=ref('');
async function operation(fn:()=>Promise<void>){if(busy.value)return;busy.value=true;error.value='';status.value='';try{await fn();}catch(e){error.value=e instanceof Error?e.message:'Discord request failed.';}finally{busy.value=false;}}
onMounted(()=>{if(available)void operation(async()=>{destinations.value=await listDiscordDestinations();});});
function save(){void operation(async()=>{destinations.value=await addDiscordDestination(name.value,url.value);name.value='';url.value='';status.value='Destination saved.';});}
function test(id:string){void operation(async()=>{await testDiscordDestination(id);status.value='Test message sent.';});}
function remove(d:DiscordDestination){if(confirm(`Remove the saved destination “${d.name}”?`))void operation(async()=>{destinations.value=await removeDiscordDestination(d.id);status.value='Destination removed.';});}
</script>
