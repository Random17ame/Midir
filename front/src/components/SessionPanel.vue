<template>
  <v-navigation-drawer
    v-model="isNavDrawerOpen"
    floating
    class="modern-drawer"
    width="320"
  >
    <div class="d-flex flex-column fill-height" ref="mainContainerRef">
      <!-- Sticky Header Section -->
      <div ref="headerRef">
        <v-list-item>
          <v-list-item-title class="text-h6"> Sessions </v-list-item-title>
          <template #append>
            <v-btn icon="mdi-refresh" size="small" variant="text" :loading="catalogLoading" title="Refresh sessions" aria-label="Refresh sessions" @click="fetchSessions" />
          </template>
        </v-list-item>

        <div v-if="catalogMessage" class="px-3 pb-2 text-caption text-medium-emphasis" role="status">{{ catalogMessage }}</div>
        <div class="px-3 pb-2 d-flex align-center ga-1">
          <v-text-field
            v-model="searchQuery"
            density="compact"
            variant="solo-filled"
            hide-details
            placeholder="Search name, player, arcana..."
            prepend-inner-icon="mdi-magnify"
            clearable
            class="text-caption"
          ></v-text-field>
          <v-btn :color="activeFilterCount ? 'primary' : undefined" variant="tonal" size="small" icon="mdi-filter-variant"
            :title="'Filters (' + activeFilterCount + ')'" aria-label="Filter sessions" @click="filtersOpen=true" />
        </div>
        <div v-if="activeFilterCount" class="px-3 pb-1 d-flex align-center justify-space-between">
          <span class="text-caption">{{ activeFilterCount }} active filters</span>
          <v-btn size="x-small" variant="text" @click="clearFilters">Clear</v-btn>
        </div>

        <div class="px-3 pb-2 pt-2">
          <v-btn block size="small" color="primary" variant="tonal" prepend-icon="mdi-folder-zip" @click="openBatchExport">Batch Export Sessions</v-btn>
        </div>
        <div class="px-3 pb-2">
          <v-btn block size="small" variant="tonal" prepend-icon="mdi-delete-sweep" @click="openBatchDelete">Batch Delete Sessions</v-btn>
        </div>
        <v-divider></v-divider>

        <!-- ADDED MIGRATE ALL BUTTON WITH PROGRESS BAR -->
        <div v-if="sessions.some(s => !s.summary && s.id !== 'live') || (isMigratingAll && totalToMigrate > 0)" class="px-3 pb-2 mt-2">
          <v-btn block color="primary" variant="tonal" size="small" @click="migrateAll" :loading="isMigratingAll && totalToMigrate === 0">
            <v-icon start>mdi-autorenew</v-icon>
            Migrate All Missing
          </v-btn>
          
          <div v-if="isMigratingAll && totalToMigrate > 0" class="mt-2">
            <div class="text-caption text-grey d-flex justify-space-between mb-1">
              <span>Migrating...</span>
              <span>{{ migrationProgress }} / {{ totalToMigrate }}</span>
            </div>
            <v-progress-linear
              :model-value="(migrationProgress / totalToMigrate) * 100"
              color="primary"
              height="6"
              rounded
            ></v-progress-linear>
          </div>
        </div>

        <v-list density="compact" nav>
          <v-list-item
            prepend-icon="mdi-access-point"
            title="Live"
            :active="activeSessionId === 'live'"
            @click="selectSession('live')"
          >
            <template v-slot:append>
              <v-icon color="red" icon="mdi-record" />
            </template>
          </v-list-item>
        </v-list>
        
        <v-divider></v-divider>
        <div class="px-3 py-2">
          <div class="d-flex align-center ga-1">
            <v-btn icon="mdi-arrow-up" size="x-small" variant="text" title="Parent folder (drop a session here to move it up)" aria-label="Parent folder" :disabled="allFolders || !currentFolder" @click="goParent" :class="{'session-drop-active':dragHover===parentFolder && !!dragSessionId && !!currentFolder && !allFolders}" @dragover="dragOverFolder($event,parentFolder)" @dragleave="leaveFolder($event,parentFolder)" @drop="dropOnFolder($event,parentFolder)" />
            <v-btn icon="mdi-home-outline" size="x-small" variant="text" title="Root folder (drop a session here to move it out of folders)" aria-label="Root folder" @click="navigateFolder('')" :class="{'session-drop-active':dragHover==='' && !!dragSessionId}" @dragover="dragOverFolder($event,'')" @dragleave="leaveFolder($event,'')" @drop="dropOnFolder($event,'')" />
            <v-spacer />
            <v-btn icon="mdi-folder-plus-outline" size="x-small" variant="text" title="New folder" aria-label="New folder" :disabled="organizationBlocked" @click="openNewFolder()" />
            <v-btn icon="mdi-folder-move-outline" size="x-small" variant="text" title="Move sessions" aria-label="Move sessions" :disabled="organizationBlocked" @click="openMoveSessions()" />
            <v-btn :color="allFolders ? 'primary' : undefined" icon="mdi-format-list-bulleted" size="x-small" variant="text" title="All sessions" aria-label="All sessions" @click="showAllSessions" />
          </div>
          <div class="folder-breadcrumb d-flex flex-wrap align-center ga-1 text-caption" aria-label="Current folder">
            <span v-if="allFolders" class="font-weight-bold">All sessions</span>
            <template v-else>
              <button type="button" class="folder-crumb" @click="navigateFolder('')" :class="{'session-drop-active':dragHover==='' && !!dragSessionId}" @dragover="dragOverFolder($event,'')" @dragleave="leaveFolder($event,'')" @drop="dropOnFolder($event,'')">Sessions</button>
              <template v-for="f in currentPath" :key="f.id">
                <v-icon size="12">mdi-chevron-right</v-icon><button type="button" class="folder-crumb text-truncate" :title="f.name" @click="navigateFolder(f.id)" :class="{'session-drop-active':dragHover===f.id}" @dragover="dragOverFolder($event,f.id)" @dragleave="leaveFolder($event,f.id)" @drop="dropOnFolder($event,f.id)">{{ f.name }}</button>
              </template>
            </template>
          </div>
          <div v-if="organizationError" role="alert" class="text-caption text-warning">{{ organizationError }}</div>
          <button v-if="visibleFolders.length" type="button" class="folder-section-toggle" :aria-expanded="!foldersCollapsed" aria-controls="saved-folder-list" @click="toggleFolders">
            <v-icon size="17">{{ foldersCollapsed ? 'mdi-chevron-right' : 'mdi-chevron-down' }}</v-icon><span>Folders ({{visibleFolders.length}})</span>
          </button>
          <div id="saved-folder-list" v-show="!foldersCollapsed" class="session-folder-list">
            <div v-for="f in visibleFolders" :key="f.id" class="d-flex align-center ga-1 folder-row" :class="{'session-drop-active':dragHover===f.id}" @dragover="dragOverFolder($event,f.id)" @dragleave="leaveFolder($event,f.id)" @drop="dropOnFolder($event,f.id)">
              <button type="button" class="folder-open d-flex align-center ga-2 flex-grow-1" :title="folderDisplayName(f)" @click="navigateFolder(f.id)">
                <v-icon color="amber-lighten-2" size="20">mdi-folder</v-icon><span class="text-truncate">{{ folderDisplayName(f) }}</span>
                <span class="text-caption text-medium-emphasis ml-auto" title="Total saved sessions in folder and subfolders">{{ folderCounts.get(f.id) || 0 }}</span>
              </button>
              <v-menu location="bottom end">
                <template #activator="{props}"><v-btn v-bind="props" icon="mdi-dots-vertical" size="x-small" variant="text" :aria-label="'Folder actions for '+f.name" :disabled="organizationBlocked" /></template>
                <v-list density="compact">
                  <v-list-item prepend-icon="mdi-pencil" title="Rename / move folder" @click="openEditFolder(f)" />
                  <v-list-item prepend-icon="mdi-folder-plus-outline" title="New subfolder" @click="openNewFolder(f.id)" />
                  <v-list-item prepend-icon="mdi-folder-remove-outline" title="Remove folder" @click="openRemoveFolder(f)" />
                </v-list>
              </v-menu>
            </div>
          </div>
          <div v-if="dragSessionId" class="text-caption text-primary">Drop on a folder, breadcrumb, or root.</div>
          <div class="d-flex align-center flex-wrap ga-1">
            <span class="text-caption text-medium-emphasis">{{ filteredSessions.length }} saved sessions</span><v-spacer/>
            <v-checkbox v-if="!allFolders" v-model="includeSubfolders" label="Include subfolders" density="compact" hide-details class="folder-recursive" />
          </div>
        </div>
        <v-divider />
        <div v-if="pendingSessionSave" class="px-3 py-3" role="status" aria-live="polite">
          <div class="d-flex align-center ga-2">
            <v-progress-circular indeterminate size="18" width="2" color="primary" />
            <div class="flex-grow-1" style="min-width: 0">
              <div class="font-weight-medium text-truncate">{{ pendingSessionSave.name }}</div>
              <div class="text-caption text-medium-emphasis">Saving Session…</div>
            </div>
          </div>
          <v-progress-linear indeterminate color="primary" class="mt-2" rounded height="3" />
        </div>
      </div>

      <div class="d-flex flex-column" style="flex: 1 1 auto; overflow: hidden;">
          <div v-if="!filteredSessions.length" class="px-3 py-4 text-caption text-medium-emphasis">No saved sessions match this view.</div>
          <v-list v-else density="compact" nav class="fill-height pa-0 overflow-hidden">
            <v-virtual-scroll
              :items="filteredSessions"
              :item-height="allFolders || includeSubfolders ? 135 : 115"
              height="100%"
            >
              <template v-slot="{ item }">
                <v-list-item
                  :key="item.id"
                  :active="activeSessionId === item.id"
                  @click="selectSession(item.id)"
                  :draggable="!organizationBlocked" @dragstart="startSessionDrag($event,item)" @dragend="endSessionDrag"
                  class="session-item py-2 align-start"
                  :class="{ 'can-migrate': !item.summary && item.id !== 'live' }"
                  :style="{height: allFolders || includeSubfolders ? '135px' : '115px'}"
                >
                  <div class="d-flex flex-column w-100 justify-start">
                    <!-- Top Row: Name | Datetime -->
                    <div class="d-flex align-center justify-space-between w-100 mb-2">
                      <div class="text-subtitle-2 font-weight-bold text-truncate" style="flex: 1; min-width: 0;">{{ item.name }}</div>
                      
                      <!-- Right: Datetime -->
                      <div class="text-caption text-grey text-right" style="flex: 1;">
                        <v-tooltip :text="getExactSessionTime(item)" location="top">
                          <template v-slot:activator="{ props }">
                            <span v-bind="props" style="cursor: help;">{{ formatSessionTime(item) }}</span>
                          </template>
                        </v-tooltip>
                        <template v-if="item.summary && item.summary.duration"> &bull; {{ formatDuration(item.summary.duration) }}</template>
                      </div>
                    </div>
                    
                    <div v-if="(allFolders || includeSubfolders) && sessionLocation(item)" class="text-caption text-medium-emphasis text-truncate mb-1" :title="sessionLocation(item)"><v-icon size="12">mdi-folder-outline</v-icon> {{ sessionLocation(item) }}</div>
                    <!-- Middle Row: Players & Enemies -->
                    <div v-if="item.summary" class="d-flex" style="gap: 16px;">
                      <!-- Players Column -->
                      <div v-if="item.summary.players && item.summary.players.length > 0" class="d-flex flex-column" style="gap: 2px; flex: 1; min-width: 0;">
                        <template v-for="(p, idx) in item.summary.players.slice(0, 3)" :key="'p'+idx">
                          <div class="d-flex align-center" style="gap: 4px;">
                            <v-img v-if="p.arcanaIcon" :src="p.arcanaIcon" width="14" height="14" class="rounded flex-shrink-0" style="flex: 0 0 14px;"></v-img>
                            <v-icon v-else size="14" color="grey" style="flex: 0 0 14px;">mdi-account</v-icon>
                            <span class="text-truncate" style="font-size: 11px;">{{ p.name }}</span>
                          </div>
                        </template>
                        <span v-if="item.summary.players.length > 3" class="text-grey mt-1" style="font-size: 10px;">
                          +{{ item.summary.players.length - 3 }} more
                        </span>
                      </div>
                      
                      <!-- Enemies Column -->
                      <div v-if="item.summary.enemies && item.summary.enemies.length > 0" class="d-flex flex-column" style="gap: 2px; flex: 1; min-width: 0;">
                        <template v-for="(e, idx) in getUniqueEnemies(item.summary.enemies).slice(0, 3)" :key="'e'+idx">
                          <div class="d-flex align-center" style="gap: 4px;">
                            <v-icon size="14" color="red-lighten-2" style="flex: 0 0 14px;">mdi-sword-cross</v-icon>
                            <span class="text-truncate text-grey" style="font-size: 11px;">{{ e.name }}</span>
                          </div>
                        </template>
                        <span v-if="getUniqueEnemies(item.summary.enemies).length > 3" class="text-grey mt-1" style="font-size: 10px;">
                          +{{ getUniqueEnemies(item.summary.enemies).length - 3 }} more
                        </span>
                      </div>
                    </div>
                  </div>

                  <template v-slot:append>
                    <div class="session-actions align-self-start">
                      <v-menu location="bottom end">
                        <template v-slot:activator="{ props }">
                          <v-btn
                            icon="mdi-dots-vertical"
                            variant="text"
                            size="x-small"
                            v-bind="props"
                            @click.stop
                          ></v-btn>
                        </template>
                        <v-list density="compact" nav>
                          <v-list-item 
                            v-if="!item.summary && item.id !== 'live'" 
                            prepend-icon="mdi-autorenew" 
                            title="Generate Summary" 
                            base-color="blue-lighten-2"
                            @click="migrateSingle(item)"
                          ></v-list-item>
                          
                          <v-list-item v-if="item.id === activeSessionId && item.id !== 'live'" prepend-icon="mdi-export-variant" title="Export HTML report" @click="openExport(item)"></v-list-item>
                          <v-list-item prepend-icon="mdi-folder-move-outline" title="Move to folder" :disabled="organizationBlocked" @click="openMoveSessions(item)"></v-list-item>
                          <v-list-item prepend-icon="mdi-folder-open" title="Show session file in Explorer" @click="showFile(item)"></v-list-item>
                          <v-list-item 
                            prepend-icon="mdi-pencil" 
                            title="Rename" 
                            @click="openRenameDialog(item)"
                          ></v-list-item>
                          
                          <v-list-item 
                            prepend-icon="mdi-delete" 
                            title="Delete" 
                            base-color="red-lighten-2"
                            @click="openDeleteDialog(item)"
                          ></v-list-item>
                        </v-list>
                      </v-menu>
                    </div>
                  </template>
                </v-list-item>
                <v-divider></v-divider>
              </template>
            </v-virtual-scroll>
          </v-list>
      </div>
    </div>
  </v-navigation-drawer>
  <v-dialog v-model="filtersOpen" max-width="480">
    <v-card><v-card-title>Filter saved sessions</v-card-title><v-card-text>
      <v-select v-model="sessionFilters.content" :items="contentChoices" label="Content type" multiple chips closable-chips clearable density="comfortable" />
      <v-select v-model="sessionFilters.party" :items="partyChoices" label="Recorded party count" multiple chips closable-chips clearable density="comfortable" />
      <v-select v-model="sessionFilters.schedule" :items="scheduleChoices" label="Schedule" multiple chips closable-chips clearable density="comfortable" />
      <div class="text-caption text-medium-emphasis">Matches any selected value within each filter and all selected filter categories. Uses the recorded players and current enabled schedules; content is identified from saved enemy race IDs.</div>
      <div class="text-caption mt-2">{{ filteredSessions.length }} matching saved sessions</div>
    </v-card-text><v-card-actions><v-btn variant="text" @click="clearFilters">Clear all</v-btn><v-spacer/><v-btn color="primary" @click="filtersOpen=false">Done</v-btn></v-card-actions></v-card>
  </v-dialog>
  <v-dialog v-model="folderDialog.visible" max-width="440">
    <v-card><v-card-title>{{ folderDialog.id ? 'Rename / move folder' : 'New folder' }}</v-card-title><v-card-text>
      <v-text-field v-model="folderDialog.name" label="Folder name" maxlength="80" counter autofocus @keydown.enter.prevent="saveFolder" />
      <v-select v-model="folderDialog.parentId" :items="folderDestinations" label="Parent folder" />
      <div v-if="folderDialog.error" role="alert" class="text-error text-caption">{{ folderDialog.error }}</div>
    </v-card-text><v-card-actions><v-spacer/><v-btn variant="text" @click="folderDialog.visible=false">Cancel</v-btn><v-btn color="primary" :disabled="!folderDialog.name.trim()" @click="saveFolder">Save</v-btn></v-card-actions></v-card>
  </v-dialog>
  <v-dialog v-model="removeFolderDialog.visible" max-width="440">
    <v-card><v-card-title>Remove folder?</v-card-title><v-card-text>
      “{{ removeFolderDialog.folder?.name }}” will be removed. Its sessions and subfolders will move to the parent folder. No recordings will be deleted.
      <div v-if="removeFolderDialog.error" role="alert" class="text-error text-caption mt-2">{{ removeFolderDialog.error }}</div>
    </v-card-text><v-card-actions><v-spacer/><v-btn variant="text" @click="removeFolderDialog.visible=false">Cancel</v-btn><v-btn color="primary" @click="confirmRemoveFolder">Remove folder</v-btn></v-card-actions></v-card>
  </v-dialog>
  <v-dialog v-model="moveDialog.visible" max-width="560">
    <v-card><v-card-title>Move saved sessions</v-card-title><v-card-text>
      <v-autocomplete v-model="moveDialog.ids" :items="moveChoices" label="Sessions" multiple chips closable-chips clearable density="comfortable" />
      <div class="d-flex ga-2 mb-3"><v-btn size="small" variant="tonal" @click="selectVisibleForMove">Select all in current view ({{ filteredSessions.length }})</v-btn></div>
      <v-select v-model="moveDialog.folderId" :items="allFolderDestinations" label="Destination" />
      <div class="text-caption text-medium-emphasis">Only the organization changes; recording files stay in place.</div>
      <div v-if="moveDialog.error" role="alert" class="text-error text-caption">{{ moveDialog.error }}</div>
    </v-card-text><v-card-actions><v-spacer/><v-btn variant="text" @click="moveDialog.visible=false">Cancel</v-btn><v-btn color="primary" :disabled="!moveDialog.ids.length" @click="confirmMoveSessions">Move {{ moveDialog.ids.length || '' }}</v-btn></v-card-actions></v-card>
  </v-dialog>
  <v-dialog v-model="exportDialog.visible" :persistent="exportDialog.running" max-width="480px"><v-card>
    <v-card-title>Export offline HTML report</v-card-title><v-card-text>
      <div class="d-flex flex-wrap align-center ga-4">
        <v-checkbox :model-value="exportDialog.split" :disabled="exportDialog.running" label="Split Report" density="compact" hide-details @update:model-value="toggleReportOption('single','split',$event)"></v-checkbox>
        <v-checkbox :model-value="exportDialog.privacy" :disabled="exportDialog.running" label="Private" density="compact" hide-details @update:model-value="toggleReportOption('single','privacy',$event)"></v-checkbox>
      </div>
      <div class="d-flex flex-wrap ga-2 mb-2">
        <v-btn v-if="exportDialog.split" size="small" variant="tonal" :disabled="exportDialog.running" @click="openPlayerSelection('single','split')">Edit split selection ({{ exportDialog.included.length }})</v-btn>
        <v-btn v-if="exportDialog.privacy" size="small" variant="tonal" :disabled="exportDialog.running" @click="openPlayerSelection('single','privacy')">Edit private selection ({{ exportDialog.privateAll ? 'All' : exportDialog.privateNames.length }})</v-btn>
      </div>
      <v-checkbox v-model="exportDialog.targetOnly" label="Only damage to selected Combat Target" density="compact" hide-details></v-checkbox><p class="text-caption" v-if="exportDialog.targetOnly && !selectedTargetId">Select a Combat Target in the damage panel before exporting.</p><p class="text-caption">Single-file report with interactive scatter points, skill details and no visible application branding. </p>
    </v-card-text><v-card-actions><v-spacer/><v-btn variant="text" :disabled="exportDialog.running" @click="exportDialog.visible = false">Cancel</v-btn><v-btn variant="tonal" :disabled="exportDialog.running" @click="saveExport(true)">Share to Discord</v-btn><v-btn variant="tonal" :disabled="exportDialog.running || exportDialog.privacy" title="Public report links are unavailable for Private exports" @click="saveExport(false,true)">Create Share Link</v-btn><v-btn color="primary" :loading="exportDialog.running" :disabled="exportDialog.running" @click="saveExport()">Save HTML</v-btn></v-card-actions></v-card>
  </v-dialog>
  <v-dialog v-model="batchDialog.visible" :persistent="batchDialog.running" max-width="680px"><v-card>
    <v-card-title>Batch Export Sessions</v-card-title>
    <v-card-text>
      <p class="text-body-2 mb-3">Choose saved sessions to export in one ZIP. Each HTML report can be opened independently or imported directly from the ZIP into Companion. The currently loaded session will not change.</p>
      <SessionSelectionBrowser v-model="batchDialog.ids" v-model:scope="batchFolderScope" :sessions="batchInventory" :organization="organization" :disabled="batchDialog.running || batchLoading" />
      <v-sheet rounded="lg" border class="pa-3 mb-3">
        <div class="d-flex align-center justify-space-between mb-2">
          <span class="text-subtitle-2">Quick selection</span>
          <v-btn icon="mdi-refresh" size="small" variant="text" title="Refresh saved sessions" aria-label="Refresh saved sessions" :loading="batchLoading" :disabled="batchDialog.running" @click="refreshBatchInventory" />
        </div>
        <v-btn-toggle v-model="batchFilter.kind" mandatory density="compact" color="primary" :disabled="batchDialog.running" class="mb-3">
          <v-btn value="dates">Date range</v-btn><v-btn value="scheduled">Scheduled runs</v-btn>
        </v-btn-toggle>
        <div class="d-flex flex-wrap ga-2">
          <v-text-field v-model="batchFilter.from" type="date" label="From" density="compact" variant="outlined" hide-details :disabled="batchDialog.running" style="flex:1 1 140px;min-width:0" />
          <v-text-field v-model="batchFilter.through" type="date" label="Through" density="compact" variant="outlined" hide-details :disabled="batchDialog.running" style="flex:1 1 140px;min-width:0" />
        </div>
        <template v-if="batchFilter.kind === 'scheduled'">
          <v-select v-model="batchFilter.group" :items="batchGroups" label="Group schedule" density="compact" variant="outlined" hide-details class="mt-3" :disabled="batchDialog.running" />
          <v-autocomplete v-model="batchFilter.occurrence" :items="batchOccurrences" label="Run window" density="compact" variant="outlined" hide-details class="mt-2" :disabled="batchDialog.running" />
          <p class="text-caption text-medium-emphasis mt-2">Dates refer to the scheduled window's starting day, including overnight runs. Leave dates blank for all runs. Uses your current Group Run Scheduler rules.</p>
          <p v-if="batchGroups.length === 1" class="text-caption mt-1">No enabled valid schedules. Add one in Settings → Appearance → Session Naming.</p>
        </template>
        <p v-else class="text-caption text-medium-emphasis mt-2">Inclusive local recording-start dates. Leave either bound blank for an open range.</p>
        <p v-if="batchInventoryMessage" class="text-caption mt-2" role="status">{{ batchInventoryMessage }}</p>
        <p v-if="batchFilterError && (batchFilter.from || batchFilter.through)" class="text-caption text-error mt-2" role="alert">{{ batchFilterError }}</p>
        <div class="d-flex align-center flex-wrap ga-2 mt-3">
          <v-btn color="primary" variant="tonal" size="small" :disabled="batchDialog.running || batchLoading || !batchInventoryCurrent || !batchMatch.ids.length" @click="applyBatchSelection">Select {{ batchMatch.ids.length }} matching</v-btn>
          <span class="text-caption text-medium-emphasis">Matches in the folder scope above; replaces the entire selection.</span>
        </div>
      </v-sheet>
      <div class="d-flex flex-wrap align-center ga-4">
        <v-checkbox :model-value="batchDialog.split" :disabled="batchDialog.running || !batchDialog.ids.length" label="Split Report" density="compact" hide-details @update:model-value="toggleReportOption('batch','split',$event)"></v-checkbox>
        <v-checkbox :model-value="batchDialog.privacy" :disabled="batchDialog.running || !batchDialog.ids.length" label="Private" density="compact" hide-details @update:model-value="toggleReportOption('batch','privacy',$event)"></v-checkbox>
      </div>
      <div class="d-flex flex-wrap ga-2 mb-2">
        <v-btn v-if="batchDialog.split" size="small" variant="tonal" :disabled="batchDialog.running" @click="openPlayerSelection('batch','split')">Edit split selection ({{ batchDialog.included.length }})</v-btn>
        <v-btn v-if="batchDialog.privacy" size="small" variant="tonal" :disabled="batchDialog.running" @click="openPlayerSelection('batch','privacy')">Edit private selection ({{ batchDialog.privateAll ? 'All' : batchDialog.privateNames.length }})</v-btn>
      </div>
      <p class="text-caption">Batch reports contain all combat targets for their session. Use single-session export for a specific selected Combat Target.</p>
      <v-progress-linear v-if="batchDialog.running" indeterminate class="mt-2"></v-progress-linear>
      <p v-if="batchDialog.progress" class="text-caption">{{ batchDialog.progress }}</p>
    </v-card-text>
    <v-card-actions><v-spacer/><v-btn variant="text" :disabled="batchDialog.running" @click="batchDialog.visible=false">Cancel</v-btn><v-btn variant="tonal" :disabled="!batchDialog.ids.length || batchDialog.running || batchLoading" @click="saveBatchExport(true)">Share to Discord</v-btn><v-btn variant="tonal" :disabled="!batchDialog.ids.length || batchDialog.running || batchLoading || batchDialog.privacy" title="Public report links are unavailable for Private exports" @click="saveBatchExport(false,true)">Create Share Link</v-btn><v-btn color="primary" :loading="batchDialog.running" :disabled="!batchDialog.ids.length || batchDialog.running || batchLoading" @click="saveBatchExport()">Download ZIP</v-btn></v-card-actions>
  </v-card></v-dialog>
  <v-dialog v-model="playerSelection.visible" persistent max-width="520px"><v-card>
    <v-card-title>{{ playerSelection.kind === 'split' ? 'Split Report' : 'Private' }}</v-card-title>
    <v-card-text>
      <v-progress-linear v-if="playerSelection.loading" indeterminate></v-progress-linear>
      <p v-if="playerSelection.error" class="text-error">{{ playerSelection.error }}</p>
      <template v-if="!playerSelection.loading && !playerSelection.error">
        <v-radio-group v-if="playerSelection.kind === 'privacy'" v-model="playerSelection.all" hide-details>
          <v-radio label="All players" :value="true"></v-radio>
          <v-radio label="Select players" :value="false"></v-radio>
        </v-radio-group>
        <v-select v-if="playerSelection.kind === 'split' || !playerSelection.all" v-model="playerSelection.selected" :items="playerSelection.choices" label="Players" multiple chips closable-chips density="comfortable"></v-select>
      </template>
    </v-card-text>
    <v-card-actions><v-spacer/><v-btn variant="text" @click="playerSelection.visible=false">Cancel</v-btn><v-btn color="primary" :disabled="playerSelection.loading || !!playerSelection.error || (!playerSelection.selected.length && !(playerSelection.kind==='privacy' && playerSelection.all))" @click="confirmPlayerSelection">Confirm</v-btn></v-card-actions>
  </v-card></v-dialog>
  <v-dialog v-model="batchDelete.visible" :persistent="batchDelete.running" max-width="600px"><v-card>
    <v-card-title>Batch Delete Saved Sessions</v-card-title>
    <v-card-text>
      <SessionSelectionBrowser v-model="batchDelete.ids" v-model:scope="deleteFolderScope" :sessions="sessions" :organization="organization" :disabled="batchDelete.running" />
      <p class="text-body-2">Permanently delete {{ batchDelete.ids.length }} saved session(s), including matching packet captures? This cannot be undone.</p>
      <p v-if="batchDelete.progress" class="text-caption">{{ batchDelete.progress }}</p>
    </v-card-text>
    <v-card-actions><v-spacer/><v-btn variant="text" :disabled="batchDelete.running" @click="batchDelete.visible=false">Cancel</v-btn>
    <v-btn color="red" :disabled="!batchDelete.ids.length || batchDelete.running" :loading="batchDelete.running" @click="confirmBatchDelete">Delete selected</v-btn></v-card-actions>
  </v-card></v-dialog>
  <v-dialog v-model="renameDialog.visible" max-width="500px">
    <v-card>
      <v-card-title> Rename Session </v-card-title>
      <v-card-text>
        <v-text-field
          v-model="renameDialog.newName"
          label="New session name"
          @keydown.enter="saveRename"
        ></v-text-field>
      </v-card-text>
      <v-card-actions>
        <v-spacer></v-spacer>
        <v-btn variant="text" @click="renameDialog.visible = false"
          >Cancel</v-btn
        >
        <v-btn color="primary" @click="saveRename">Save</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>

  <!-- ADDED DELETE CONFIRMATION DIALOG -->
  <v-dialog v-model="deleteDialog.visible" max-width="500px">
    <v-card>
      <v-card-title class="text-h5">Confirm Deletion</v-card-title>
      <v-card-text>
        Are you sure you want to permanently delete the session
        <strong>"{{ deleteDialog.session?.name }}"</strong>? This will delete
        both the event log and the packet capture. This action cannot be undone.
      </v-card-text>
      <v-card-actions>
        <v-spacer></v-spacer>
        <v-btn variant="text" @click="deleteDialog.visible = false"
          >Cancel</v-btn
        >
        <v-btn color="red-darken-1" variant="tonal" @click="confirmDelete"
          >Delete</v-btn
        >
      </v-card-actions>
    </v-card>
  </v-dialog>


</template>

<script lang="ts">
import { defineComponent, onMounted, onUnmounted, inject, reactive, ref, watch } from "vue";
import { getSessionCatalog, getSessionSummary, renameSession, deleteSession, revealSessionFile, migrateSession, migrateAllSessions } from "@/apicall";
import { sessions, activeSessionId, isNavDrawerOpen, pendingSessionSave, fightSummary, condNameMap, liveFavoriteConditions, liveHiddenConditions, toggleLiveConditionPref } from "@/store";
import { Session } from "@/types";
import { EntityState, ActiveCondition } from "@/protocols";
import { computed } from "vue";
import SessionSelectionBrowser from "./SessionSelectionBrowser.vue";
import { skillNameMap, selectedTargetId, sessionNamePreferences } from "@/store";
import { batchScheduleChoices, selectBatchSessions, captureBatchNaming, type ScheduledBatchNaming, type BatchSelectionFilter } from "@/utils/batchSessionSelection";
import { v4 as uuidv4 } from 'uuid';
import { SESSION_ORGANIZATION_KEY, SESSION_FOLDER_COLLAPSED_KEY, folderScope, folderScopedSessions, moveDraggedSession, emptyOrganization, decodeOrganization, folderPath, folderLabel, childFolders, withinFolder, sessionFolder, createFolder, editFolder, removeFolder, moveSessions, renameMembership, isPastSession, CONTENT_CHOICES, partyCount, emptySessionFilters, filterCount, browseSessions, type SessionOrganization, type SessionFolder } from "@/utils/sessionOrganization";
import { eligibleReportPlayers, playerNameKey, resolveReportSelection } from "@/utils/reportPlayers";
import { openReportLink, openBatchReportLink } from "@/utils/reportShare";
import { shareReportFile, openDiscordShare } from "@/utils/discordShare";
import { sessionShareEvidence, sessionShareSummary, type SessionShareEvidence } from "@/utils/discordSummary";
import { exportPortableReport, buildPortableReportHTML } from "@/utils/portableReport";
import { prepareBundleReport, makeSessionBundle, type BundleReport } from "@/utils/sessionBundle";
import { getReportNaming, reportDownloadName, batchReportDownloadName, type ReportNaming } from "@/utils/reportExportNaming";


export default defineComponent({
  name: "SessionPanel",
  components: {SessionSelectionBrowser},
  setup() {
    const appEvent = inject("appEvent");

    const searchQuery = ref("");
    const isMigratingAll = ref(false);
    const migrationProgress = ref(0);
    const totalToMigrate = ref(0);

    const organizationError=ref(''), organizationBlocked=ref(false);
    const organization=ref<SessionOrganization>(emptyOrganization());
    try { organization.value=decodeOrganization(localStorage.getItem(SESSION_ORGANIZATION_KEY)); }
    catch { organizationError.value='Saved folders could not be read. Folder editing is disabled to preserve the original data.';organizationBlocked.value=true; }
    const commitOrganization=(next:SessionOrganization)=>{
      if(organizationBlocked.value)throw new Error(organizationError.value);
      // Publish only after persistence succeeds; never silently lose changes.
      try {localStorage.setItem(SESSION_ORGANIZATION_KEY,JSON.stringify(next));}
      catch {throw new Error('Unable to save folders. Local storage may be full or disabled.');}
      organization.value=next;organizationError.value='';
    };
    const currentFolder=ref(''), allFolders=ref(false), includeSubfolders=ref(false);
    const foldersCollapsed=ref(false);
    try {foldersCollapsed.value=localStorage.getItem(SESSION_FOLDER_COLLAPSED_KEY)==='1';} catch { /* optional presentation preference */ }
    const toggleFolders=()=>{foldersCollapsed.value=!foldersCollapsed.value;try{localStorage.setItem(SESSION_FOLDER_COLLAPSED_KEY,foldersCollapsed.value?'1':'0');}catch{/* folder data remains unchanged */}};
    const dragSessionId=ref(''),dragHover=ref<string|null>(null);
    const endSessionDrag=()=>{dragSessionId.value='';dragHover.value=null;};
    const startSessionDrag=(event:DragEvent,session:Session)=>{
      if(organizationBlocked.value||!isPastSession(session)||!event.dataTransfer){event.preventDefault();return;}
      dragSessionId.value=session.id;dragHover.value=null;
      event.dataTransfer.effectAllowed='move';
      event.dataTransfer.clearData?.();
      // No file path or personal data is exposed to another drop destination.
      event.dataTransfer.setData('application/x-midir-session','move');
    };
    const dragOverFolder=(event:DragEvent,id:string)=>{
      if(!dragSessionId.value||organizationBlocked.value)return;
      event.preventDefault();event.stopPropagation();dragHover.value=id;if(event.dataTransfer)event.dataTransfer.dropEffect='move';
    };
    const leaveFolder=(event:DragEvent,id:string)=>{
      if(event.relatedTarget && event.relatedTarget instanceof Node && (event.currentTarget as HTMLElement)?.contains(event.relatedTarget))return;
      if(dragHover.value===id)dragHover.value=null;
    };
    const dropOnFolder=(event:DragEvent,id:string)=>{
      if(!dragSessionId.value)return;
      event.preventDefault();event.stopPropagation();
      const dragged=dragSessionId.value;endSessionDrag();
      try {const next=moveDraggedSession(organization.value,sessions.value,dragged,id);if(next!==organization.value)commitOrganization(next);}
      catch(error){organizationError.value=error instanceof Error?error.message:'Could not move recording.';}
    };
    const currentPath=computed(()=>folderPath(organization.value,currentFolder.value));
    const folderDisplayName=(f:SessionFolder)=>allFolders.value?folderLabel(organization.value,f.id):f.name;
    const visibleFolders=computed(()=>allFolders.value?[...organization.value.folders].sort((a,b)=>folderDisplayName(a).localeCompare(folderDisplayName(b))):childFolders(organization.value,currentFolder.value));
    const navigateFolder=(id:string)=>{currentFolder.value=id;allFolders.value=false;};
    const parentFolder=computed(()=>currentPath.value.at(-1)?.parentId||'');
    const goParent=()=>navigateFolder(parentFolder.value);
    const showAllSessions=()=>{allFolders.value=true;};
    const sessionLocation=(s:Session)=>{const id=sessionFolder(organization.value,s);return id?folderLabel(organization.value,id):'';};
    const filtersOpen=ref(false),sessionFilters=reactive(emptySessionFilters());
    const clearFilters=()=>Object.assign(sessionFilters,emptySessionFilters());
    const activeFilterCount=computed(()=>filterCount(sessionFilters));
    const contentChoices=CONTENT_CHOICES.map(x=>({...x}));
    const partyChoices=computed(()=>[...new Set(sessions.value.filter(isPastSession).map(partyCount).filter((n):n is number=>n!==null))].sort((a,b)=>a-b).map(n=>({value:String(n),title:n===1?'1 (Solo)':n+' players'})).concat({value:'unknown',title:'Unknown count'}));
    const scheduleChoices=computed(()=>[{value:'scheduled',title:'Any enabled schedule'},...batchScheduleChoices(sessionNamePreferences.value).filter(c=>c.value!==''),{value:'unscheduled',title:'Outside enabled schedules'},{value:'unknown',title:'Unknown recording time'}]);
    watch(scheduleChoices,choices=>{sessionFilters.schedule=sessionFilters.schedule.filter(id=>choices.some(c=>c.value===id));});
    const filteredSessions=computed(()=>browseSessions(sessions.value,organization.value,currentFolder.value,allFolders.value,searchQuery.value||'',sessionFilters,sessionNamePreferences.value,includeSubfolders.value));
    const folderCounts=computed(()=>{
      const counts=new Map<string,number>();
      for(const s of sessions.value.filter(isPastSession))for(const f of folderPath(organization.value,sessionFolder(organization.value,s)))counts.set(f.id,(counts.get(f.id)||0)+1);
      return counts;
    });
    const allFolderDestinations=computed(()=>[{value:'',title:'Sessions (root)'},...organization.value.folders.map(f=>({value:f.id,title:folderLabel(organization.value,f.id)})).sort((a,b)=>a.title.localeCompare(b.title))]);
    const folderDialog=reactive({visible:false,id:'',name:'',parentId:'',error:''});
    const folderDestinations=computed(()=>allFolderDestinations.value.filter(c=>!folderDialog.id||!withinFolder(organization.value,c.value,folderDialog.id)));
    const openNewFolder=(parentId?:string)=>Object.assign(folderDialog,{visible:true,id:'',name:'',parentId:parentId??(allFolders.value?'':currentFolder.value),error:''});
    const openEditFolder=(f:SessionFolder)=>Object.assign(folderDialog,{visible:true,id:f.id,name:f.name,parentId:f.parentId,error:''});
    const saveFolder=()=>{
      try{
        const id=folderDialog.id||uuidv4();
        commitOrganization(folderDialog.id?editFolder(organization.value,id,folderDialog.name,folderDialog.parentId):createFolder(organization.value,id,folderDialog.parentId,folderDialog.name));
        folderDialog.visible=false;
        if(!folderDialog.id)navigateFolder(id);
      }catch(e){folderDialog.error=e instanceof Error?e.message:'Could not save folder.';}
    };
    const removeFolderDialog=reactive({visible:false,folder:null as SessionFolder|null,error:''});
    const openRemoveFolder=(f:SessionFolder)=>Object.assign(removeFolderDialog,{visible:true,folder:f,error:''});
    const confirmRemoveFolder=()=>{
      if(!removeFolderDialog.folder)return;
      const f=removeFolderDialog.folder;
      try {commitOrganization(removeFolder(organization.value,f.id));if(currentFolder.value===f.id)navigateFolder(f.parentId);removeFolderDialog.visible=false;}
      catch(e){removeFolderDialog.error=e instanceof Error?e.message:'Could not remove folder.';}
    };
    const moveDialog=reactive({visible:false,ids:[] as string[],folderId:'',error:''});
    const moveChoices=computed(()=>sessions.value.filter(isPastSession).map(s=>({value:s.id,title:s.name+' · '+new Date(s.startTime*1000).toLocaleString()+(sessionLocation(s)?' · '+sessionLocation(s):'')})));
    const openMoveSessions=(s?:Session)=>Object.assign(moveDialog,{visible:true,ids:s?[s.id]:[],folderId:s?sessionFolder(organization.value,s):allFolders.value?'':currentFolder.value,error:''});
    const selectVisibleForMove=()=>{moveDialog.ids=filteredSessions.value.map(s=>s.id);};
    const confirmMoveSessions=()=>{
      const wanted=new Set(moveDialog.ids),rows=sessions.value.filter(s=>wanted.has(s.id)&&isPastSession(s));
      if(rows.length!==wanted.size){moveDialog.error='Some selected sessions are no longer in the catalog. Refresh and select again.';return;}
      try {commitOrganization(moveSessions(organization.value,rows,moveDialog.folderId));moveDialog.visible=false;}
      catch(e){moveDialog.error=e instanceof Error?e.message:'Could not move sessions.';}
    };
    // Renames of legacy filename-only recordings can change the catalog ID.
    const maintainRenamedFolder=(before:Session,after:Session)=>{
      try {const next=renameMembership(organization.value,before,after);if(next!==organization.value)commitOrganization(next);}
      catch(e){organizationError.value='Session renamed, but its folder membership could not be updated: '+(e instanceof Error?e.message:String(e));}
    };
    const forgetDeletedFolder=(id:string)=>{
      const row=sessions.value.find(s=>s.id===id);
      if(!row||!sessionFolder(organization.value,row))return;
      if(row.summary?.recordingId && sessions.value.some(s=>s.id!==id&&s.summary?.recordingId===row.summary?.recordingId))return;
      try {commitOrganization(moveSessions(organization.value,[row],''));}
      catch(e){organizationError.value='Recording deleted, but its former folder membership could not be cleared.';}
    };

    const freshOptions = () => ({split:false, privacy:false, included:[] as string[], privateAll:false, privateNames:[] as string[]});
    const exportDialog = reactive({visible:false, running:false, ...freshOptions(), targetOnly:false, session:null as Session | null});
    const openExport = (session:Session) => {exportDialog.session=session;Object.assign(exportDialog,freshOptions());exportDialog.targetOnly=Boolean(selectedTargetId.value);exportDialog.visible=true;};
    const saveExport = async (share = false, link = false) => {
      if (exportDialog.running) return;
      exportDialog.running = true;
      try {if(!exportDialog.session || activeSessionId.value !== exportDialog.session.id)throw new Error('Select and load the saved session first.');
        const session = exportDialog.session;
        const target = exportDialog.targetOnly ? selectedTargetId.value : '';
        if(link && exportDialog.privacy)throw new Error('Private reports cannot be hosted; embedded evidence may identify players.');
        const fullSummary = (share || link) ? await getSessionSummary(session.id,true) : await getSessionSummary(session.id);
        const nameMap:Record<number,string>={};for(const [id,value] of Object.entries(skillNameMap.value))nameMap[Number(id)]=value.name;
        const {scope,privateIds}=resolveReportSelection(fullSummary,exportDialog.split,exportDialog.included,exportDialog.privacy,exportDialog.privateAll,exportDialog.privateNames);
        if (share || link) {
          const filename=reportDownloadName([getReportNaming(fullSummary,target,session.startTime)],'html');
          const html=buildPortableReportHTML(fullSummary,session.name,scope,nameMap,target,privateIds);
          const preview=sessionShareSummary([sessionShareEvidence(fullSummary,scope,privateIds,target,exportDialog.privacy&&exportDialog.privateAll,exportDialog.privacy?exportDialog.privateNames:[])]);
          if(link)openReportLink(filename,html,preview);else await shareReportFile(filename,html,preview);
        } else exportPortableReport(fullSummary, session.name, scope, nameMap, target, session.startTime, privateIds);
        exportDialog.visible=false;
      }catch(e){alert(e instanceof Error?e.message:'Unable to export report.');}finally{exportDialog.running=false;}
    };
    const batchDialog = reactive({ visible:false, ids:[] as string[], running:false, progress:'', ...freshOptions() });
    // A fresh metadata-only inventory per dialog. Never scan full combat data
    // for selection, and do not silently claim a stale drawer is complete.
    const batchInventory = ref<Session[]>([]);
    const batchLoading = ref(false), batchInventoryCurrent = ref(false), batchInventoryMessage = ref('');
    const batchFilter = reactive<BatchSelectionFilter>({kind:'dates',from:'',through:'',group:'',occurrence:''});
    let batchInventoryRequest = 0;
    let batchNaming: ScheduledBatchNaming | undefined;
    const batchFolderScope=ref(folderScope());
    const batchScopedInventory=computed(()=>folderScopedSessions(batchInventory.value,organization.value,batchFolderScope.value));
    const batchGroups = computed(() => batchScheduleChoices(sessionNamePreferences.value));
    const batchResult = computed(() => {
      try { return { ...selectBatchSessions(batchScopedInventory.value,sessionNamePreferences.value,batchFilter), error:'' }; }
      catch(error) { return {ids:[] as string[],occurrences:[],error:error instanceof Error?error.message:'Invalid dates.'}; }
    });
    const batchMatch = computed(()=>batchResult.value);
    const batchFilterError = computed(()=>batchResult.value.error);
    const batchOccurrences = computed(()=>[{value:'',title:'All matching run windows'},...batchResult.value.occurrences.map(o=>({value:o.value,title:`${o.title} (${o.count})`}))]);
    watch(()=>[batchFilter.kind,batchFilter.from,batchFilter.through,batchFilter.group,batchFolderScope.value.folderId,batchFolderScope.value.all,batchFolderScope.value.recursive],()=>{batchFilter.occurrence='';},{flush:'sync'});
    watch(batchGroups, groups=>{if(!groups.some(g=>g.value===batchFilter.group))batchFilter.group='';});
    watch(batchOccurrences, choices=>{if(!choices.some(c=>c.value===batchFilter.occurrence))batchFilter.occurrence='';});
    const refreshBatchInventory = async () => {
      if(batchDialog.running)return;
      const request=++batchInventoryRequest;
      batchLoading.value=true;batchInventoryCurrent.value=false;batchInventoryMessage.value='Refreshing saved session metadata…';
      try {
        const result=await getSessionCatalog();
        if(request!==batchInventoryRequest || !batchDialog.visible)return;
        if(result.state==='stale') {
          // The existing local list can be newer than a stale catalog snapshot.
          if(!batchInventory.value.length)batchInventory.value=result.sessions || [];
          batchInventoryMessage.value=(result.message || 'Session list is stale.')+' Refresh before using automatic selection.';
          return;
        }
        batchInventory.value=result.sessions || [];
        batchInventoryCurrent.value=true;batchInventoryMessage.value=result.message || '';
        const available=new Set(batchInventory.value.map(s=>s.id));
        const retained=batchDialog.ids.filter(id=>available.has(id));
        if(retained.length!==batchDialog.ids.length)batchDialog.ids=retained;
      } catch(error) {
        if(request===batchInventoryRequest && batchDialog.visible)batchInventoryMessage.value='Could not refresh sessions. Retry before using automatic selection.';
      } finally {if(request===batchInventoryRequest)batchLoading.value=false;}
    };
    const applyBatchSelection = () => {
      if(batchDialog.running || batchLoading.value || !batchInventoryCurrent.value || !batchMatch.value.ids.length)return;
      const ids=batchMatch.value.ids;
      batchNaming=captureBatchNaming(sessionNamePreferences.value,batchFilter);
      if(ids.length!==batchDialog.ids.length || ids.some(id=>!batchDialog.ids.includes(id)))batchDialog.ids=[...ids];
    };
    const openBatchExport = () => {
      batchNaming=undefined;batchDialog.ids=[];batchDialog.progress='';batchFolderScope.value=folderScope(currentFolder.value,allFolders.value,includeSubfolders.value);Object.assign(batchDialog,freshOptions());
      batchInventory.value=sessions.value.slice();batchDialog.visible=true;void refreshBatchInventory();
    };
    type DialogKind = 'single' | 'batch';
    type SelectionKind = 'split' | 'privacy';
    const playerSelection=reactive({visible:false,loading:false,error:'',dialog:'single' as DialogKind,kind:'split' as SelectionKind,all:false,choices:[] as string[],selected:[] as string[]});
    let selectionRequest=0;
    const dialogFor=(kind:DialogKind)=>kind==='single'?exportDialog:batchDialog;
    // A changed batch selection must be re-confirmed rather than silently
    // applying old choices to newly added sessions.
    watch(()=>batchDialog.ids.slice(),()=>{Object.assign(batchDialog,freshOptions());});
    const openPlayerSelection=async (dialog:DialogKind,kind:SelectionKind)=>{
      const config=dialogFor(dialog), request=++selectionRequest;
      Object.assign(playerSelection,{visible:true,loading:true,error:'',dialog,kind,all:kind==='privacy'&&(config.privacy?config.privateAll:true),choices:[],selected:[...(kind==='split'?config.included:config.privateNames)]});
      try {
        const choices=new Map<string,string>();
        const add=(summary:Awaited<ReturnType<typeof getSessionSummary>>)=>{
          for(const p of eligibleReportPlayers(summary))if(!choices.has(playerNameKey(p.name)))choices.set(playerNameKey(p.name),p.name);
        };
        const ids=dialog==='single'?(exportDialog.session?[exportDialog.session.id]:[]):[...new Set(batchDialog.ids)];
        for(const id of ids){
          const summary=await getSessionSummary(id);
          if(request!==selectionRequest||!playerSelection.visible)return;
          add(summary);
        }
        if(request!==selectionRequest||!playerSelection.visible)return;
        const included=new Set(config.included.map(playerNameKey));
        playerSelection.choices=[...choices.values()].filter(name=>kind==='split'||!config.split||included.has(playerNameKey(name))).sort((a,b)=>a.localeCompare(b));
        const selected=new Set(playerSelection.selected.map(playerNameKey));
        playerSelection.selected=playerSelection.choices.filter(name=>selected.has(playerNameKey(name)));
        if(!playerSelection.choices.length)playerSelection.error='No eligible players found.';
      }catch(error){if(request===selectionRequest)playerSelection.error=error instanceof Error?error.message:'Unable to load saved players.';}
      finally{if(request===selectionRequest)playerSelection.loading=false;}
    };
    const toggleReportOption=(dialog:DialogKind,kind:SelectionKind,value:boolean|null)=>{
      if(value)void openPlayerSelection(dialog,kind);
      else dialogFor(dialog)[kind]=false;
    };
    const confirmPlayerSelection=()=>{
      if(playerSelection.loading||playerSelection.error)return;
      const config=dialogFor(playerSelection.dialog);
      if(playerSelection.kind==='split'){
        if(!playerSelection.selected.length)return;
        config.included=[...playerSelection.selected];config.split=true;
        // Keep previously chosen private names; only included players are
        // masked. Switching back to whole party restores those selections.
      }else{
        if(!playerSelection.all&&!playerSelection.selected.length)return;
        config.privateAll=playerSelection.all;config.privateNames=[...playerSelection.selected];config.privacy=true;
      }
      playerSelection.visible=false;
    };
    const saveBatchExport = async (share = false, link = false) => {
      if (batchDialog.running || batchLoading.value || !batchDialog.ids.length) return;
      batchDialog.running=true; batchDialog.progress='';
      const skipped: string[]=[]; const reports: (BundleReport & {sourceId:string; naming:ReportNaming})[]=[];
      const scheduledNaming=batchNaming;
      const shareEvidence: SessionShareEvidence[]=[];
      const ids=[...new Set(batchDialog.ids)], {split,privacy,privateAll}=batchDialog, included=[...batchDialog.included], privateNames=[...batchDialog.privateNames];
      const nameMap:Record<number,string>={};
      for(const [id,value] of Object.entries(skillNameMap.value)) nameMap[Number(id)]=value.name;
      try {
        if(link&&privacy)throw new Error('Private reports cannot be hosted; embedded evidence may identify players.');
        for(const id of ids) {
          const session=batchInventory.value.find(s=>s.id===id);
          if(!session) {skipped.push(id+': missing session');continue;}
          batchDialog.progress=`Generating ${reports.length + skipped.length + 1} of ${ids.length}: ${session.name}`;
          try {
            const summary=(share||link)?await getSessionSummary(id,true):await getSessionSummary(id);
            const {scope,privateIds}=resolveReportSelection(summary,split,included,privacy,privateAll,privateNames);
            const evidence=(share||link)?sessionShareEvidence(summary,scope,privateIds,'',privacy&&privateAll,privacy?privateNames:[]):undefined;
            reports.push({...prepareBundleReport(summary,session.name,id,scope,nameMap,privateIds,privacy),sourceId:id,naming:getReportNaming(summary,'',session.startTime)});
            if(evidence)shareEvidence.push(evidence);
          }catch(error){skipped.push(`${session.name}: ${error instanceof Error?error.message:'cannot read saved session'}`);}
        }
        if(!reports.length)throw new Error('No reports generated. '+skipped.join('; '));
        batchDialog.progress='Packaging and validating bundle…';
        const {blob}=await makeSessionBundle(reports);
        const filename=batchReportDownloadName(reports.map(r=>({id:r.sourceId,naming:r.naming})),scheduledNaming);
        if(link)openBatchReportLink(filename,blob,sessionShareSummary(shareEvidence,!!scheduledNaming),reports.length);
        else if(share)openDiscordShare({blob,filename:privacy?reportDownloadName(reports.map(r=>r.naming),'zip'):filename,summary:sessionShareSummary(shareEvidence,!!scheduledNaming)});
        else {const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download=filename;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
        batchDialog.visible=false;
        if(skipped.length)alert(`${reports.length} reports prepared; ${skipped.length} skipped:\n${skipped.join('\n')}`);
      } catch(error) {alert(error instanceof Error?error.message:'Batch export failed');}
      finally{batchDialog.running=false;batchDialog.progress='';}
    };
    const batchDelete = reactive({visible:false, ids:[] as string[], running:false, progress:''});
    const deleteFolderScope=ref(folderScope());
    const openBatchDelete = () => {batchDelete.ids=[];batchDelete.progress='';deleteFolderScope.value=folderScope(currentFolder.value,allFolders.value,includeSubfolders.value);batchDelete.visible=true;};
    const showFile = async (session:Session) => {
      try {await revealSessionFile(session.id);} catch(e) {alert(e instanceof Error?e.message:'Unable to locate saved file.');}
    };
    const confirmBatchDelete = async () => {
      if(batchDelete.running || !batchDelete.ids.length) return;
      batchDelete.running=true;
      const failed:string[]=[];
      const selected=[...batchDelete.ids];
      for(let i=0;i<selected.length;i++){
        const id=selected[i];batchDelete.progress=`Deleting ${i+1}/${selected.length}`;
        try {await deleteSession(id);forgetDeletedFolder(id);if(activeSessionId.value===id)activeSessionId.value='live';}
        catch(e){failed.push(id+': '+(e instanceof Error?e.message:String(e)));}
      }
      await fetchSessions();
      batchDelete.running=false;batchDelete.visible=false;
      if(failed.length)alert(`${selected.length-failed.length} deleted; ${failed.length} failed:\n${failed.join('\n')}`);
    };
    const renameDialog = reactive({
      visible: false,
      session: null as Session | null,
      newName: "",
    });

    // ADDED STATE FOR DELETE DIALOG
    const deleteDialog = reactive({
      visible: false,
      session: null as Session | null,
    });


    // --- RESIZE LOGIC ---
    const splitRatio = ref(0.6); // Default 60% for sessions
    const isResizing = ref(false);
    const mainContainerRef = ref<HTMLElement | null>(null);
    const headerRef = ref<HTMLElement | null>(null);
    
    // Track initial values for smooth dragging (delta-based)
    let dragStartY = 0;
    let dragStartRatio = 0;

    const startResize = (e: MouseEvent) => {
      isResizing.value = true;
      dragStartY = e.clientY;
      dragStartRatio = splitRatio.value;
      
      window.addEventListener('mousemove', onResize);
      window.addEventListener('mouseup', stopResize);
      document.body.style.cursor = 'ns-resize';
      document.body.style.userSelect = 'none';
    };

    const stopResize = () => {
      isResizing.value = false;
      window.removeEventListener('mousemove', onResize);
      window.removeEventListener('mouseup', stopResize);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      localStorage.setItem('session_panel_split', splitRatio.value.toString());
    };

    const onResize = (e: MouseEvent) => {
      if (!isResizing.value || !mainContainerRef.value || !headerRef.value) return;
      
      const containerRect = mainContainerRef.value.getBoundingClientRect();
      const headerRect = headerRef.value.getBoundingClientRect();
      
      // Calculate available height for the two panels (Total - Header)
      const availableHeight = containerRect.height - headerRect.height;
      if (availableHeight <= 0) return;

      // Calculate how much pixel distance we moved
      const deltaY = e.clientY - dragStartY;
      
      // Convert pixel delta to ratio delta
      const deltaRatio = deltaY / availableHeight;
      
      // Apply to initial ratio
      let newRatio = dragStartRatio + deltaRatio;
      
      // Clamp values
      if (newRatio < 0.2) newRatio = 0.2;
      if (newRatio > 0.8) newRatio = 0.8;
      
      splitRatio.value = newRatio;
    };

    onMounted(() => {
        const saved = localStorage.getItem('session_panel_split');
        if (saved) {
            const val = parseFloat(saved);
            if (!isNaN(val) && val >= 0.1 && val <= 0.9) {
                splitRatio.value = val;
            }
        }
    });
    // --------------------

    const catalogLoading = ref(false);
    const catalogMessage = ref("");
    let catalogRequest = 0;
    let catalogRetry: ReturnType<typeof setTimeout> | undefined;
    let catalogDisposed = false;
    const fetchSessions = async () => {
      const request = ++catalogRequest;
      clearTimeout(catalogRetry);
      catalogLoading.value = true;
      const initial = sessions.value;
      try {
        const result = await getSessionCatalog();
        if (catalogDisposed || request !== catalogRequest) return;
        // A save may have inserted a new row while the request was in flight.
        // Do not overwrite newer local state or an existing list with a stale snapshot.
        if (sessions.value === initial && (result.state !== "stale" || !sessions.value.length)) {
          sessions.value = result.sessions || [];
        }
        catalogMessage.value = result.message || "";
        if (result.state === "stale" || result.state === "deferred") {
          catalogRetry = setTimeout(fetchSessions, 10000);
        }
      } catch (e) {
        if (catalogDisposed || request !== catalogRequest) return;
        console.error("Failed to fetch sessions:", e);
        catalogMessage.value = "Could not refresh sessions. Use the refresh button to retry.";
      } finally {
        if (request === catalogRequest) catalogLoading.value = false;
      }
    };

    const selectSession = (id: string | "live") => {
      activeSessionId.value = id;
    };

    const openRenameDialog = (session: Session) => {
      renameDialog.session = session;
      renameDialog.newName = session.name;
      renameDialog.visible = true;
    };

    // ADDED FUNCTION TO OPEN DELETE DIALOG
    const openDeleteDialog = (session: Session) => {
      deleteDialog.session = session;
      deleteDialog.visible = true;
    };

    const saveRename = async () => {
      if (!renameDialog.session || !renameDialog.newName.trim()) return;
      try {
        const before=renameDialog.session;
        const renamed=await renameSession(before.id,renameDialog.newName.trim());
        maintainRenamedFolder(before,renamed);
        if(activeSessionId.value===before.id && renamed.id!==before.id)activeSessionId.value=renamed.id;
        await fetchSessions(); // Refresh the list
      } catch (e) {
        console.error("Failed to rename session:", e);
        alert("Could not rename session.");
      } finally {
        renameDialog.visible = false;
      }
    };

    // ADDED FUNCTION TO HANDLE CONFIRMED DELETION
    const confirmDelete = async () => {
      if (!deleteDialog.session) return;
      try {
        await deleteSession(deleteDialog.session.id);
        forgetDeletedFolder(deleteDialog.session.id);
        // If we deleted the currently viewed session, switch back to live
        if (activeSessionId.value === deleteDialog.session.id) {
          activeSessionId.value = "live";
        }
        await fetchSessions(); // Refresh the list
      } catch (e) {
        console.error("Failed to delete session:", e);
        alert("Could not delete session.");
      } finally {
        deleteDialog.visible = false;
      }
    };

    const migrateSingle = async (session: Session) => {
      try {
        await migrateSession(session.id);
        await fetchSessions();
      } catch (e) {
        console.error("Failed to migrate session:", e);
        alert("Could not migrate session.");
      }
    };

    const migrateAll = async () => {
      const toMigrate = sessions.value.filter(s => !s.summary && s.id !== 'live');
      if (toMigrate.length === 0) return;

      isMigratingAll.value = true;
      totalToMigrate.value = toMigrate.length;
      migrationProgress.value = 0;

      try {
        for (const session of toMigrate) {
          try {
            await migrateSession(session.id);
            migrationProgress.value++;
            // Refresh sessions list to show progress visually if needed, 
            // but fetching the whole list might be heavy. 
            // For now, we'll just update the local count.
          } catch (err) {
            console.error(`Failed to migrate session ${session.id}:`, err);
          }
        }
        await fetchSessions(); // Final refresh
      } catch (e) {
        console.error("Failed to migrate all sessions:", e);
        alert("Could not complete migration of all sessions.");
      } finally {
        isMigratingAll.value = false;
        totalToMigrate.value = 0;
        migrationProgress.value = 0;
      }
    };

    const formatSessionTime = (session: Session) => {
      const startTime = session.startTime * 1000;
      const now = Date.now();
      const diffSeconds = Math.floor((now - startTime) / 1000);
      const diff = Math.max(0, diffSeconds);
      
      const diffMinutes = Math.floor(diff / 60);
      const diffHours = Math.floor(diffMinutes / 60);
      const diffDays = Math.floor(diffHours / 24);
      const diffMonths = Math.floor(diffDays / 30);

      if (diffMinutes <= 60) {
        return `${diffMinutes}min ago`;
      } else if (diffHours <= 24) {
        return `${diffHours}h ago`;
      } else if (diffDays < 30) {
        return `${diffDays}d ago`;
      } else {
        return `${diffMonths} month ago`;
      }
    };

    const getExactSessionTime = (session: Session) => {
      const date = new Date(session.startTime * 1000);
      return date.toLocaleString();
    };

    onMounted(fetchSessions);

    appEvent.value.addEventListener("refresh-sessions", fetchSessions);
    onUnmounted(() => {
      ++batchInventoryRequest;
      catalogDisposed = true; ++catalogRequest; clearTimeout(catalogRetry);
      appEvent.value.removeEventListener("refresh-sessions", fetchSessions);
    });


    const formatDuration = (seconds: number) => {
      if (!seconds) return "0s";
      const m = Math.floor(seconds / 60);
      const s = Math.floor(seconds % 60);
      if (m > 0) return `${m}m ${s}s`;
      return `${s}s`;
    };

    const formatDamage = (dmg: number) => {
      if (!dmg) return "0";
      if (dmg >= 1000000) return (dmg / 1000000).toFixed(1) + "M";
      if (dmg >= 1000) return (dmg / 1000).toFixed(1) + "K";
      return dmg.toFixed(0);
    };

    const getUniqueEnemies = (enemies: any[]) => {
      if (!enemies) return [];
      const seen = new Set<string>();
      const unique: any[] = [];
      for (const e of enemies) {
        if (!seen.has(e.name)) {
          seen.add(e.name);
          unique.push(e);
        }
      }
      return unique;
    };

    return {
      sessions, catalogLoading, catalogMessage, fetchSessions,
      pendingSessionSave,
      selectedTargetId,
      exportDialog, openExport, saveExport, batchDialog, batchFolderScope, batchInventory, batchFilter, batchGroups, batchOccurrences, batchMatch, batchFilterError, batchLoading, batchInventoryCurrent, batchInventoryMessage, refreshBatchInventory, applyBatchSelection, openBatchExport, saveBatchExport, playerSelection, openPlayerSelection, toggleReportOption, confirmPlayerSelection,
      searchQuery,
      batchDelete, deleteFolderScope, openBatchDelete, confirmBatchDelete, showFile,
      filteredSessions, organization, currentFolder, allFolders, includeSubfolders, foldersCollapsed, toggleFolders, currentPath, parentFolder, visibleFolders, folderDisplayName, navigateFolder, goParent, showAllSessions,
      dragSessionId, dragHover, startSessionDrag, endSessionDrag, dragOverFolder, leaveFolder, dropOnFolder,
      folderCounts, sessionLocation, organizationBlocked, organizationError, filtersOpen, sessionFilters, clearFilters, activeFilterCount, contentChoices, partyChoices, scheduleChoices,
      folderDialog, folderDestinations, allFolderDestinations, openNewFolder, openEditFolder, saveFolder, removeFolderDialog, openRemoveFolder, confirmRemoveFolder,
      moveDialog, moveChoices, openMoveSessions, selectVisibleForMove, confirmMoveSessions,
      activeSessionId,
      isNavDrawerOpen,
      selectSession,
      renameDialog,
      openRenameDialog,
      saveRename,
      // EXPOSE NEW ITEMS TO TEMPLATE
      deleteDialog,
      openDeleteDialog,
      confirmDelete,
      formatSessionTime,
      getExactSessionTime,
      formatDuration,
      formatDamage,
      getUniqueEnemies,
      migrateSingle,
      migrateAll,
      isMigratingAll,
      migrationProgress,
      totalToMigrate
    };
  },
});
</script>
<style scoped>
.folder-breadcrumb { min-height: 26px; }
.folder-crumb { color: inherit; text-align: left; max-width: 135px; }
.folder-crumb:hover { text-decoration: underline; }
.session-folder-list { max-height: 136px; overflow-y: auto; }
.folder-row { border-radius: 6px; }
.folder-row:hover { background: rgba(var(--v-theme-on-surface), .07); }
.folder-open { min-width: 0; text-align: left; padding: 6px 3px; }
.folder-open .text-truncate { min-width: 0; }

.folder-section-toggle { display:flex; align-items:center; gap:5px; width:100%; padding:4px 2px; text-align:left; font-size:12px; color:inherit; }
.folder-section-toggle:hover { background:rgba(var(--v-theme-on-surface),.06); }
.folder-recursive { flex:0 0 auto; }
.folder-recursive :deep(.v-label) {font-size:11px}
.folder-recursive :deep(.v-selection-control) {min-height:28px}
.session-drop-active { outline:2px solid rgb(var(--v-theme-primary)); outline-offset:-2px; background:rgba(var(--v-theme-primary),.2)!important; }
.modern-drawer {
  background: rgba(23, 27, 36, 0.75) !important;
  backdrop-filter: blur(16px);
  border: 1px solid rgba(129, 138, 248, 0.15) !important;
  margin: 12px !important;
  height: calc(100% - 24px) !important;
  border-radius: 12px !important;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4);
}

.session-item .session-actions {
  opacity: 0;
  transition: opacity 0.2s ease-in-out;
}

.session-item:hover .session-actions {
  opacity: 1;
}

.session-item :deep(.v-list-item__content),
.session-item :deep(.v-list-item__prepend),
.session-item :deep(.v-list-item__append) {
  align-self: flex-start !important;
  margin-top: 0 !important;
}

.session-item.can-migrate {
  background: rgba(30, 58, 138, 0.15) !important;
  border-left: 3px solid #60a5fa !important;
}

.session-item.can-migrate:hover {
  background: rgba(30, 58, 138, 0.25) !important;
}

</style>
