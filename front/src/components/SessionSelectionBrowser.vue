<template>
  <v-sheet rounded="lg" border class="pa-3 mb-3">
    <div class="d-flex align-center flex-wrap ga-1">
      <v-btn icon="mdi-arrow-up" size="small" variant="text" :disabled="disabled || scope.all || !scope.folderId" title="Parent folder" aria-label="Parent folder" @click="navigate(path.at(-1)?.parentId || '')"/>
      <v-btn icon="mdi-home-outline" size="small" variant="text" :disabled="disabled" title="Root folder" aria-label="Root folder" @click="navigate('')"/>
      <v-spacer/>
      <v-btn size="small" variant="tonal" :color="scope.all?'primary':undefined" :disabled="disabled" @click="showAll">All sessions</v-btn>
    </div>
    <div class="d-flex flex-wrap align-center ga-1 text-caption mb-2" aria-label="Current selection folder">
      <span v-if="scope.all" class="font-weight-bold">All sessions</span>
      <template v-else>
        <button type="button" class="crumb" :disabled="disabled" @click="navigate('')">Sessions</button>
        <template v-for="f in path" :key="f.id">
          <v-icon size="12">mdi-chevron-right</v-icon><button type="button" class="crumb" :disabled="disabled" @click="navigate(f.id)">{{ f.name }}</button>
        </template>
      </template>
    </div>
    <button v-if="!scope.all && folders.length" type="button" class="picker-folder-toggle" :aria-expanded="!foldersCollapsed" :disabled="disabled" @click="foldersCollapsed=!foldersCollapsed">
      <v-icon size="17">{{foldersCollapsed?'mdi-chevron-right':'mdi-chevron-down'}}</v-icon> Folders ({{folders.length}})
    </button>
    <div v-if="!scope.all && folders.length" v-show="!foldersCollapsed" class="picker-folders mb-2">
      <button v-for="f in folders" :key="f.id" type="button" class="picker-folder" :disabled="disabled" @click="navigate(f.id)">
        <v-icon color="amber-lighten-2" size="20">mdi-folder</v-icon><span class="text-truncate">{{f.name}}</span><span class="ml-auto text-caption text-medium-emphasis">{{counts.get(f.id)||0}}</span><v-icon size="16">mdi-chevron-right</v-icon>
      </button>
    </div>
    <div class="d-flex align-center flex-wrap ga-2">
      <v-checkbox v-if="!scope.all" :model-value="scope.recursive" :disabled="disabled" label="Include subfolders" density="compact" hide-details @update:model-value="setRecursive(!!$event)"/>
      <v-checkbox v-model="selectedOnly" :disabled="disabled" label="Review selected" density="compact" hide-details/>
    </div>
    <v-text-field v-model="query" :disabled="disabled" label="Search sessions in this view" prepend-inner-icon="mdi-magnify" density="compact" variant="outlined" hide-details clearable class="mt-2"/>
    <div class="d-flex align-center flex-wrap ga-2 my-2">
      <span class="text-caption">{{modelValue.length}} selected<span v-if="hiddenSelected"> · {{hiddenSelected}} outside this view</span></span>
      <v-spacer/>
      <v-btn size="x-small" variant="tonal" :disabled="disabled || !visible.length" @click="toggleVisible">{{allVisibleSelected?'Deselect shown':'Select shown'}} ({{visible.length}})</v-btn>
      <v-btn size="x-small" variant="text" :disabled="disabled || !modelValue.length" @click="emit('update:modelValue',[])">Clear selection</v-btn>
    </div>
    <div v-if="!visible.length" class="text-caption text-medium-emphasis py-3">No sessions in this view.</div>
    <v-virtual-scroll v-else :items="visible" height="230" :item-height="60">
      <template #default="{item,index}">
        <div v-if="!index || visible[index-1]?.dayKey!==item.dayKey" class="picker-date">{{item.dayLabel}}</div>
        <button type="button" class="picker-session" :aria-pressed="selectedSet.has(item.value)" :disabled="disabled" @click="toggle(item.value)">
          <v-icon :color="selectedSet.has(item.value)?'primary':undefined" size="22">{{selectedSet.has(item.value)?'mdi-checkbox-marked':'mdi-checkbox-blank-outline'}}</v-icon>
          <div class="picker-info">
            <div class="text-body-2 text-truncate" :title="item.title">{{item.title}}</div>
            <div v-if="scope.all || scope.recursive || selectedOnly" class="text-caption text-medium-emphasis text-truncate" :title="locations.get(item.value)">{{locations.get(item.value)}}</div>
          </div>
        </button>
      </template>
    </v-virtual-scroll>
  </v-sheet>
</template>
<script setup lang="ts">
import {computed,ref} from 'vue';
import type {Session} from '@/types';
import {childFolders,folderPath,folderLabel,sessionFolder,folderScopedSessions,folderScope,isPastSession,updateSessionSelection,type SessionOrganization,type FolderScope} from '@/utils/sessionOrganization';
import {buildBatchSessionChoices,batchChoiceMatchesSearch,isSavedBatchSession} from '@/utils/batchSessionSelection';
const props=withDefaults(defineProps<{modelValue:string[];scope:FolderScope;organization:SessionOrganization;sessions:Session[];disabled?:boolean}>(),{disabled:false});
const emit=defineEmits<{(e:'update:modelValue',value:string[]):void;(e:'update:scope',value:FolderScope):void}>();
const query=ref<string|null>(''),selectedOnly=ref(false),foldersCollapsed=ref(false);
const path=computed(()=>folderPath(props.organization,props.scope.folderId));
const folders=computed(()=>childFolders(props.organization,props.scope.folderId));
const selectedSet=computed(()=>new Set(props.modelValue));
const locations=computed(()=>new Map(props.sessions.filter(isPastSession).map(s=>[s.id,folderLabel(props.organization,sessionFolder(props.organization,s))])));
const counts=computed(()=>{const counts=new Map<string,number>();for(const s of props.sessions.filter(isSavedBatchSession))for(const f of folderPath(props.organization,sessionFolder(props.organization,s)))counts.set(f.id,(counts.get(f.id)||0)+1);return counts;});
const candidates=computed(()=>selectedOnly.value?props.sessions.filter(s=>selectedSet.value.has(s.id)):folderScopedSessions(props.sessions,props.organization,props.scope));
const visible=computed(()=>buildBatchSessionChoices(candidates.value).filter(c=>batchChoiceMatchesSearch(c.title,query.value||'')>=0));
const visibleIds=computed(()=>visible.value.map(c=>c.value));
const hiddenSelected=computed(()=>{const set=new Set(visibleIds.value);return props.modelValue.filter(id=>!set.has(id)).length;});
const allVisibleSelected=computed(()=>visibleIds.value.length>0&&visibleIds.value.every(id=>selectedSet.value.has(id)));
function navigate(id:string){if(!props.disabled){selectedOnly.value=false;emit('update:scope',folderScope(id,false,props.scope.recursive));}}
function showAll(){if(!props.disabled){selectedOnly.value=false;emit('update:scope',folderScope(props.scope.folderId,true,props.scope.recursive));}}
function setRecursive(value:boolean){if(!props.disabled){selectedOnly.value=false;emit('update:scope',{...props.scope,recursive:value});}}
function toggle(id:string){if(!props.disabled)emit('update:modelValue',updateSessionSelection(props.modelValue,[id],!selectedSet.value.has(id)));}
function toggleVisible(){if(!props.disabled)emit('update:modelValue',updateSessionSelection(props.modelValue,visibleIds.value,!allVisibleSelected.value));}
</script>
<style scoped>
.crumb{text-align:left;color:inherit}.crumb:hover{text-decoration:underline}
.picker-folder-toggle{display:flex;align-items:center;gap:4px;font-size:12px;padding:4px;color:inherit}.picker-folders{max-height:112px;overflow:auto}.picker-folder,.picker-session{display:flex;align-items:center;gap:9px;width:100%;padding:7px 8px;text-align:left;border-radius:5px;color:inherit}
.picker-folder:hover,.picker-session:hover{background:rgba(var(--v-theme-on-surface),.08)}.picker-session[aria-pressed="true"]{background:rgba(var(--v-theme-primary),.12)}
.picker-info{min-width:0;flex:1}.picker-date{font-size:11px;color:rgba(var(--v-theme-on-surface),.65);padding:6px 8px 2px;border-top:1px solid rgba(var(--v-theme-on-surface),.15)}
</style>
