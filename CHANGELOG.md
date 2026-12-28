# Midir — Changelog

A concise record of **what changed and why**. Features are grouped by purpose rather than by individual hotfix. Source references appear as numbered notes at the end. For current packet layouts, skill-observation rules, and HTML data contracts, see [Skill and Export Reference](docs/SKILL-AND-EXPORT-REFERENCE.md).

## Damage Taken target scoping (64.l)

- The live and saved-session Damage Taken tab follows the selected combat target or encounter group. Player damage totals, HP/mana amounts, contribution percentages, bars and expanded attack rows update together; selecting all targets restores session totals.
- Live incoming damage groups by exact attacker instance and skill, matching saved replay, including repeated enemies with the same name. Composite keys preserve 64-bit IDs without JS numeric rounding.
- Portable reports intersect selected-source views with any explicit export target scope. Exact enemy-instance views include all recorded hits from that instance, including those outside the outgoing engagement clock; all-source attempt views remain time-windowed. No packet or evidence-schema changes.

## Incoming damage in portable reports (64.k)

- Switch between Damage Dealt and Damage Taken in standalone HTML and session-bundle reports; the latter has HP/mana totals, recipient-colored hit scatter, chart filters, zoom, and player-level attacker/skill breakdowns.
- Rebuild incoming events from saved raw damage records for both packet eras; retain exact string IDs, observed skill ID, HP/mana damage, timestamp precision, and critical/delayed flags. Include incoming-only participants; never infer hits from aggregate statistics.
- Encounter selection scopes incoming events by source instance and attempt time (all-source windows include adds). Existing dealt views, packet recognition, and Companion v1 schema remain unchanged. Re-export original recordings to add the new evidence.

## Saved session folders and filters (64.j)

- Add Resonant Litany (59009) to the shared Harmonic Saint Arcana evidence registry. Existing verified-actor and skill-use rules stay intact; no healing/overshield or packet interpretation changes.
- Organize saved sessions into persistent, nested local folders. Create, rename, move folders, move individual or multiple sessions, navigate with a parent button and clickable path, or flatten the catalog with All sessions. Removing a folder promotes its contents instead of deleting recordings.
- Filter the session drawer alongside search by content family, recorded party count, enabled schedule or unscheduled/unknown metadata. Combine categories; search/filter within the current folder and its descendants. Catalog-only race evidence preserves Crom Abyss versus Normal/Basic and identifies confirmed Primeval Winter and Gate 4; uncertain records remain unrecognized rather than guessed.
- Folder metadata is stored separately in the local profile and prefers stable recording IDs; no file relocation, database migration, replay scan, or export format change.

## Crom Abyss encounter enemies and Folamh retries (64.i)

- Group one Barrier and Giga Glas with the first Folamh attempt, and subsequent Folamh retries within the same Abyss run. New Barrier/Glas evidence or competing difficulty evidence establishes a separate run; room-only attempts still work.
- Move Abyssal Barrier, Giga Glas and Folamh’s Apparitions out of minor-enemy groups into the appropriate attempt. Preserve individual boss-only and enemy-only selections.
- Add per-instance damage, engagement DPS and contribution share cards below the standalone report, with a second selectable exact-hit scatter and per-player skill breakdown. No new boss encounter list entries; boss-only DPS remains isolated.
- Validated grouping against the December 24 recording (one run, three Folamh attempts, seven intermediate entities). No packet or Companion schema changes.

## Portable report player damage bars (64.h)

- Player-name headers in standalone HTML and session ZIP reports fill proportionally to the highest total-damage player in the current view, matching the Damage Dealt full-row meter. The fill retains the existing Arcana colors and mixed gradients, and minimizing or reordering player panels does not rescale it. Zero damage leaves the header unfilled.
- Recalculates for each encounter/target and player scope; no changes to recorded damage, packet handling, or evidence schemas. Re-export existing recordings to update their standalone viewers.

## Crom Abyss room-only attempts (64.g)

- Recognize the unique Abyssal Barrier (193814) or confirmed Folamh (193810) as local difficulty evidence. Group associated room enemies and shared Disciples into numbered Abyss folders even without boss damage; preserve normal/basic Crom classification outside the anchored context. Separate inactivity-delimited attempts.
- Reuse the same target membership for the live/saved target picker and selected HTML/ZIP exports. Portable reports expose exact run scopes without inventing boss HP, a defeat, or a clear. Existing raw events, packet interpretation and Companion v1 evidence schemas are unchanged.

## Saved skill evidence (64.f)

- Restore support-only participants before attaching observations. Use verified combat-attacker skills for full-session Arcana classification. Export numeric effect type codes so the existing typed skill lookup resolves correctly. Re-export directly from saved NDJSON. [^76]

## Live combat and historical recordings (64.e)

- Live combat-action damage, healing hints and skill observations now use `0x7936` exclusively. Opening or exporting older recordings preserves their saved damage and `0x7926` observations. Regression fixtures exercise Blast, Veil, Blow, Flare and Redoubled Offensive alongside ordinary post-patch damage. [^76]

## December 17 combat packet compatibility (64.d)

- Decode legacy `0x7926` and new `0x7936` combat packs (clear or encrypted damage), with typed length, selector and nested-action validation. Route both through existing live damage, saved events and healing hints; no change to session database or damage schema. Retain the outer opcode in actor-verified skill observations and resolve both formats in portable HTML/ZIP exports. Diagnostics display both opcode counts; malformed modern packs are rejected without legacy fallback. Live validation remains pending. [^76]

## Packet diagnostics (64.c)

- Optional two-minute, 32 MiB local packet trace for missing damage after protocol changes. Records reassembled input, decoded and unknown opcodes, frame and nested combat parser outcomes, hit candidates, event gate and drop telemetry. Independent of normal session saving; disabled by default. See [Packet diagnostics](docs/PACKET-DIAGNOSTICS.md).
- Correct malformed combat-field error indices and incomplete short-frame validation and byte accounting to avoid diagnostic-time panics; bound initial message allocation for corrupt element counts. No new damage format is assumed.

## Build and dependency maintenance

- **Shared lossless icon atlas:** Reuse six verified Companion atlas pages for 1,089 exact skill, condition and redirected images. Serve native PNGs with original dimensions and RGBA pixels; retain unmatched and changed loose assets. Reduce extracted source files without introducing sprite clipping or external report dependencies. [^70]

- **Leaderboard export typing:** Import the existing `AssignedHit` type into the comparison exporter to restore strict frontend compilation without changing burst indexing, exported data, or report behavior. [^33]
- **Code and documentation cleanup:** Reuse the same evidence resolver for in-app target Arcana and boss-only exports; centralize pet category/event labels, standardize formatting, and add frontend behavior tests to CI. Organize technical references, maintenance guides and imported documentation under `docs/`, keeping the root README and rolling changelog concise, with a regression check for layout and relative links. Update technical contracts without changing recorded events, capture settings, or damage totals. [^28]
- **Frontend typing:** Keep optional paired-boss Race IDs typed consistently in the merged encounter definitions. [^19]
- **Build safeguards:** Run Node-version checks and automated Go/frontend validation to catch regressions. [^12]

- **CI Go regression fixtures:** Align soft-clear tests with session-scoped Arcana reset, and validate multi-Saint overshield attribution using allowlisted casts while explicitly rejecting ordinary healing-only skills. No production attribution behavior changed. [^23]

- **Capture-mode safety:** CLI capture now honors the saved Npcap promiscuous-mode opt-in instead of forcing it on; absent preferences default off, and offline playback stays non-promiscuous. UI capture, restart, and autodetection retain their existing setting propagation. Added startup regression coverage. [^22]

- **Frontend dependency maintenance:** Raise Vue and Vite to patched compatible release ranges; require patched transitive dependency families identified by the npm audit, and approve only the reviewed `esbuild` installation script version. Build scripts synchronize the frontend lockfile during installation. Replace two ineffective dynamic imports with static imports, keeping loading state and condition-combination behavior unchanged. [^21]

## Session library

- **Persistent session catalog:** Maintain compact session metadata in independent SQLite storage, reuse unchanged headers, synchronize saves/renames/deletes/migrations and defer expensive drawer reconciliation during combat. Preserve direct-file fallback and full replay from NDJSON. [^69]
- **Database organization:** Store player, leaderboard and session databases in separate subdirectories; relocate legacy databases explicitly while stopped, with integrity, WAL and conflict checks. [^69]

## Combat analysis and player progress

- **Boss-only Arcana burst records:** Restrict manually updated personal-best leaderboards and comparison scatter to positively recognized boss targets, including linked boss forms within one window. Assign earlier shared-skill boss damage from Arcana evidence anywhere in its recognized encounter; allow different Arcanas in later encounters. Invalidate previously indexed all-target records without changing saved sessions or live capture. [^32]

- **Persistent leaderboards:** Store per-recording winners in a dedicated SQLite database with indexed ranking/history queries, incremental transactions, verified browser-index migration, atomic rebuilds, isolated historical workspaces and explicit corruption recovery. Block indexing while encounter data is retained, retain browsing and cancellation, and revalidate exact winning windows, source signatures and revisions before exports. Queue mismatches for an explicit targeted rescan; never silently substitute a winner. [^35] [^34] [^62] [^63] [^64] [^65] [^66] [^67]
- **Personal performance comparisons:** Export up to five distinct best recordings per duration when a single character is selected, using rank-labelled entries in the existing comparison viewer. Preserve original recording and character identities. [^68]
- **Multi-duration rankings:** Independently rank 10-, 30- and 60-second boss damage; default to 30 seconds and allow sorting by any duration. Display ranking damage as rounded whole numbers with contrast-adjusted Arcana text colors on the dark table, without altering stored scores or original meter/chart colors. [^74] Mixed alone permits different winning Arcana across durations. Export independent windows with duration tabs, provenance and context; invalidate outdated scoring indexes. [^61]
- **Time Shift boards:** Separate ordinary and TS Burstboard rankings by overlap with the derived Time Shift classification intervals. Preserve observed use and status evidence for Companion; distinguish recorded active duration from classification. [^49]
- **Passive exclusion:** Exclude Redoubled Offensive, Flare, Blast and Veil before selecting winning windows. Retain excluded hits with grey/red exclusion markers and player/skill-colored centers; ordinary damage and evidence remain intact. [^48] [^51]
- **Historical rankings:** Search inclusive local recording-start date ranges with open bounds, recompute missing/changed recordings, and rank the complete eligible scope independently of all-time results. Export range-labelled HTML or long-form ranking CSV; filenames use Arcana initials, character count, board and local export date. [^45] [^61] [^64]
- **Comparison navigation:** Open on a single row of compact player previews, pulse unselected cards and automatically select the top two after two untouched cycles. Preserve selection order, colors and Charts/Compare navigation across durations; show overlaid charts and full selected-player details. Display unsigned damage gaps in the leading player's color. Show recording start dates, common-scale scatter overlays and independent skill/hit highlights. [^37] [^51] [^56] [^63]
- **Descriptive skill analysis:** Compare meaningful hit counts, damage, strength, order and shared sequences in either direction; leave activation/cooldown advice to Companion. Use a prominent skill icon/key, responsive labels, aligned and highest-damage ten-second tabs, and individual or view-all findings with local occurrence timelines. [^48] [^49] [^56] [^59]
- **Mixed comparisons and category controls:** Show selective cross-skill hit timing/frequency and damage similarities rather than detailed rotation differences. Keep all eleven categories in one responsive row with full names, initials or icons. [^57] [^58]
- **Combat context:** Show relevant recorded active durations in a compact expandable icon rail. Merge overlapping aliases and grouped effects, use checkmarks for full coverage and dashes for absence, and condense pet, Brionac and Fateweaver rows where coverage permits. Preserve individual partial/missing effects and omit Focus from findings. [^51] [^52] [^54] [^55]
- **Music strength:** Interpret recorded BFO/Vivace primary and bonus-damage percentages, March Song player speed and grouped Enduring Melody protective stats (provisional labels/units). Distinguish explicit zero from unknown; retain original metadata and duration-weighted known strength. [^53] [^54]
- **Song of Tuan evidence:** Preserve condition 1124 in ordinary/scoped/bulk reports and recording-player history in leaderboard comparisons and CSV for Companion achievements. [^60]

- **Damage Dealt dual DPS:** Show primary DPS with a subdued boss-only value in parentheses for selected run/encounter groups containing both recognized boss entities and other targets, in List and Cards. Single-target or boss-only selections retain their existing display. Player ordering, bar widths, damage totals, and DPS calculations are unchanged. [^30]

- **Encounter-scoped death flags:** Damage Dealt now displays saved death flags only within the selected target or grouped encounter’s observed time bounds; the complete-session view retains every flag. Missing time evidence does not borrow unrelated session deaths. The Damage Graph is unchanged. [^26]

- **Pet Race ID context:** Preserve verified pet Race IDs and race names on pet-attributed hit evidence. Scatter and portable HTML event labels identify the pet type when known, falling back to **Pets**; overall pet damage stays combined under skill `9999`. No buff/debuff conclusions are inferred from damage. [^25]

- **Pet damage labeling:** Display synthetic category `9999` as **Pet / Summon Effects** in aggregate skill tables and Companion metadata; individual scatter events retain the verified pet name or generic **Pets** fallback. Attribution and recorded IDs are unchanged. [^24]

- **Arcana appearance consistency:** Respect customized Appearance Settings colors in multi-Arcana gradients and encounter views. Use each recognized skill’s Arcana color for its damage bar, while shared skills inherit the player’s scoped solid color or mixed gradient in the application and HTML report; keep damage lengths unchanged. [^20]

- **Damage analysis:** Added interactive damage scatter, boss HP timelines, per-player skill breakdowns, and collapsible, reorderable player panels to make damage patterns easier to compare. [^1]
- **Ghost Runner:** Added a reference pace based on the median of nonzero 15-second damage buckets, shown on the graph and optionally as comparison fills in Damage Dealt. It represents a typical productive stretch, not an ideal rotation. [^1]
- **Death markers:** Added timeline markers and approximate damage/skill context around deaths. Values reconstructed from saved samples are estimates, not exact death-time snapshots. [^1]
- **Personal Best Progress:** Added per-skill comparisons against previous sessions for the same player and target, with a 5–200-session lookback and an optional read-only history folder. Comparisons are not an overall DPS ranking. [^1] [^13]
- **Healing Done:** Added healing summaries, largest-heal display, and defensive-effect estimates, including recognized Harmonic Saint caster handling and Veil of Life condition `999`. Suspicious values are screened; caster, skill, and shield attribution can remain uncertain. [^2]

- **Encounter-scoped Arcana:** Detect distinct Arcanas used during a session from observed skill evidence; resolve each selectable encounter independently. Full-session multi-Arcana views no longer retain the first Arcana label, and uncertain scopes stay unassigned rather than borrowing a different encounter’s identity. [^20]

- **Multi-Arcana presentation:** Load the backend Arcana registry through Vite raw JSON with explicit TypeScript types. Display all observed icons and smooth, customized-color gradients in full-session bars and portable reports, including three or more Arcanas in first-observed order when known. Individual encounters use their scoped icon/solid color; optional character-name coloring is preserved. Gradients do not represent damage or playtime proportions. [^20]

## Recording and saved sessions

- **Automatic session saving:** Optional persistent host-side encounter end, individual clear, final-gate/standalone clear, or timed safe-boundary saving. Configurable 0–120-second delay; new combat defers pending saves. Reuse the existing atomic writer and naming scheduler snapshot; coordinate manual saves and clear requests with one rollover and queued-event flush. [^73]

- **Session naming and Group Run Scheduler:** Prefill editable names from recognized dungeon families, verified clear outcomes and encounter-scoped participant counts; use positive damage dealt/taken or healing/shield received, with at most a two-minute grace for encounter-linked combat. Exclude unrelated pre/post-fight activity and skill-only users. Use Settings → Appearance → Session Naming for date/time, optional run numbers, weekday labels, templates and prioritized recurring group schedules, including overnight windows and daily/weekly/rolling/group-period counts. Preserve legacy preferences and independent export naming. [^42] [^41] [^39]
- **Minimalist Mode:** Add a persistent default-off setting under Settings → Capture that suspends live graph rendering during combat, reduces repeated live hit-history transmission, and bypasses dedicated healing and shield attribution. Retain full saved damage evidence, skill observations, encounter analysis and export contracts; mark incomplete healing explicitly. Exclude healing from reconstructed damage clocks and DPS graphs. Keep scatter plots saved-session-only. [^40]

- **Visible session saving:** Show a temporary **Saving Session…** entry and indeterminate progress indicator immediately after submission. Publish the completed session directly from the save response rather than scanning the entire history before and after saving. Keep the full NDJSON summary intact; send only compact sidebar metadata and preserve atomic temporary-file publication. [^27]

- **More reliable recordings:** Improved buffered NDJSON writes, capture boundaries, session counters, large-record reading (up to 32 MiB per line), and temporary-file publication to reduce incomplete saved sessions. [^3]
- **Session management:** Added opening a recording in the file manager, batch deletion with confirmation, and batch HTML export without leaking target selection between sessions. [^3]
- **Skill and hit evidence:** Recorded explicit local uses and remote observations with millisecond timestamps, plus damage-hit timing and target IDs where available. Older session records remain readable; multi-hit packets and effect cues do **not** automatically represent completed casts. [^4]
- **Pre-combat skill buffer:** Added an optional 0–30-second window (off by default) that carries up to 512 recent skill-use events into a new combat encounter, capturing preparation without continuously recording inactive combat. [^14]
- **Pet and puppet damage:** Attributed recognized pets and puppets to their owners so their damage contributes to the appropriate player totals; pet damage uses a dedicated skill category. [^15]
- **Enemy attack separation:** Named recognized boss attacks and exact-entity-matched minor-enemy sources (including numerically named Glenn Gwyllgi), with corroborated Race ID fallbacks; kept enemy attacks outside player DPS and Companion damage records. [^16]
- **Removed temporary diagnostics:** Retired the experimental healing diagnostic recorder and its UI. Historical diagnostic recordings remain independent files. [^2]

## Portable HTML export and Companion data

- **Temporary share links:** Optional independently deployed Cloudflare Worker/private R2 service, with browser-only dashboard setup, code copying, random upload-key generation, optional CLI package and management beside Discord Sharing. Explicit uploads, an automatically loaded searchable active-link list with original filenames for new local uploads, copying/reopening without re-upload, timed expiry, revocation, compact Open Graph clear/participant previews and original HTML downloads from a slim hosted viewer header. Private session uploads blocked because display masking is not anonymization. No scoring or evidence changes. [^75]
- **Gate 1 giant field:** Reuse the Gate 3 halo presentation for the observed 70% and 25% giant waves; zero-HP-confirmed targets receive contributor tags and popovers within their own attempt. Keep all-target damage and existing Gate 3 behavior intact. [^75]
- **Discord sharing:** Send ZIP-only session, batch, comparison and historical ranking exports through saved webhooks. Optional confirmed-clear and participant summaries honor split and private session selections, with no chart or damage values. Configure and test destinations locally, send from trusted LAN browsers, preserve local downloads on failure and never embed webhook credentials in reports. [^72]

- **Batch export quick selection:** Select saved recordings by inclusive local date range or current Group Run Scheduler rules, including individual overnight run windows. Preview the match count, replace the selection and refine manually in a newest-first list with subtle local-date dividers, with schedule-aware ZIP filenames using group labels and exported run dates, without changing report evidence. [^71]

- **Per-player Time Shift overlay:** Show an optional checkbox only when the current encounter contains recorded Time Shift evidence for that player. Shade the recorded active interval in their scoped Arcana color, show use timestamps separately, and retain the existing Time Shift evidence and scoring contracts. Respect chart filters, encounter bounds and Private names. [^50]
- **Player music timelines:** Add an optional music timeline above the expanded player skill breakdown in standalone HTML reports. Align recorded Battlefield Overture, Vivace, March Song and Enduring Melody intervals with the scatter chart, dynamically allocating lanes for simultaneous songs and retaining replacement values. Split active music intervals when new metadata is observed during live aggregation or NDJSON reconstruction. Preserve existing Companion v1 condition fields, private display names, and single/bulk export compatibility. [^47]
- **Split Report and Private exports:** Select multiple players or mask selected/all player display names independently in individual and batch HTML exports. Resolve batch selections by character name per recording, preserve underlying Companion evidence and recording IDs, and describe explicit multi-player scopes in bundle metadata. [^46]
- **Portable report touch inspection and Pall overlay:** Keep scatter tooltips visible after touch release, including side-by-side and overlaid burst comparisons. Add an optional Pall of Ruination band overlay above the expanded Harmonic Saint skill breakdown using existing saved target condition 803 intervals. Merge overlapping observations, respect encounter and target scope, and do not infer durations or individual caster ownership. No changes to combat evidence or Companion schema. [^44]
- **Companion-compatible session bundles:** Add a versioned root manifest to bulk HTML ZIPs. Consolidate to one universal standalone HTML bundle with lossless DEFLATE compression and STORE fallback, retaining the complete interactive reports for direct Companion ZIP import or independent viewing. Persist new recording IDs, derive stable historical IDs from original event streams, and include scope, schema versions, timestamps and optional SHA-256 hashes for offline deduplication and revision checks. Preserve existing report viewers and evidence contracts; harden session header migration and archive collision/size handling. [^43]
- **Portable report skill inspection:** Add average individual hit between top-five and lowest hover values. Clicking or tapping a skill overlays its exact recorded hits on the scatter chart; selecting a top/lowest hit highlights the single indexed event and focuses its timestamp. Keep encounter and target filtering, underlying damage totals and Companion evidence unchanged. [^36]

- **Report filenames and halo labels:** Name single HTML downloads and batch ZIPs by the earliest included recording date and recognized encounter family, with generic fallbacks for mixed or unidentified encounters. Restore stacked contributor names and percentages on top-positioned Gate 3 halo tags without changing hover details or evidence. [^38]

- **Touch-friendly export and compact halo field:** Add two-finger chart zoom, touch pan and tap-to-inspect for recorded scatter points. Replace native single-line skill-stat hover text with dark report-styled popovers that support mouse, keyboard, and tap. Compress Gate 3's 80/60/40 fields into markers with small adjacent contributor summaries and contextual details; remove redundant guidance and the center label. Shrink wasted SVG space on narrow screens without changing the embedded evidence. [^31]

- **Exporter interaction and Gate 3 halo field:** Persist manually arranged player order across encounter selections (initially descending DPS), allow player reports to be fully minimized and individually restored, and add total-hit/highest-five/lowest-hit hover details from recorded evidence. Encounter All targets shows primary DPS with a subdued boss-only DPS value; boss-only selections retain their existing DPS. Gate 3 adds a collapsible three-phase halo field beneath player reports with zero-HP-confirmed halos, spawn-batch round colors, individual contribution leaderboards, and marker-local tooltips. Exclude positively identified off-phase Shards from Gate 3's all-target view without altering raw Companion evidence. [^29]

- **Self-contained reports:** Added portable HTML reports with damage scatter, boss HP search, Arcana-colored player panels, drag and keyboard reordering, and embedded Companion-compatible data. The separate JSON download control was retired; its data remains in the HTML. [^5]
- **Target-aware reporting:** Added boss-only and all-target scopes using recorded entity IDs, with separate damage and HP calculations. Gate 1 exports preserve both Vertrag forms’ raw HP histories as well as the continuous logical timeline. Missing historical target details cannot be reconstructed. [^5] [^6]
- **Skill evidence export:** Added distinct streams for explicit skill uses, damage hits, and typed skill observations (`0x6988`, `0x7926`, `0x9093`, `0x9095`), allowing the Companion to correlate evidence without inventing cast counts. [^4]
- **Clearer report controls:** Replaced duplicate encounter entries with an encounter selector and a separate target-scope selector; labeled outcomes **Cleared** or **Attempted**; removed the visible Skill Use Timeline and redundant boss chart checkboxes while retaining the underlying data. [^5]
- **Encounter compatibility:** Embedded logical boss encounters, phase HP, death/revival evidence, entity provenance, per-encounter Arcana evidence, mixed-color/multi-icon Arcana summaries, and conservative clear evidence without removing older Companion fields. [^5] [^20]

## Dungeon encounters and target grouping

- **Bri Leith — Gate 1:** Associated Vertrag's two forms (`7600` → `7601`) within each attempt, displaying a continuous 100%→50%→0 HP progression. Select all recorded targets within a Gate 1 attempt, both Vertrag forms together, or either form individually. Ancient Giants and other mechanics stay outside boss-only HP and scoring. [^6]
- **Bri Leith — Gate 3:** Grouped Shards of Solace using observed HP families and timing near boss thresholds, keeping ambiguous entities outside named wave groups. [^7]
- **Glenn Bearna:** Separated Unfinished Reverie (`7585`, 100%→10%) from the shared 100%→0% boss encounter comprising Reverie (`7586`, 100%→60%) and The Winter Tyrant (`7587`, 60%→0%). Kept all-boss and individual views. Cailleach (`7575`, 100%→90%) and her entrance barriers belong to the opening encounter; Icicle Sprites belong with minor enemies. [^8]
- **Crom Bas:** Grouped Irusan (`193364`) with the recorded Glas variant—Completed (`193358`) or Giga (`193359`). Merch Diafol and all colored Disciples are selectable mechanics, excluded from boss HP. [^9]
- **High-tier dungeon grouping:** Kept Crom Bas Abyss Folamh (`193810`) and Bri Leith Gate 4 Midir the Lost (`7615`) as boss-only, attempt-bounded selections. Grouped known associated enemies by name and approximate run segment under provisional Minor Enemies folders, without asserting HP phases or mechanics. Additional possible boss forms remain unassigned. [^7] [^19]
- **Unified dungeon runs:** Combined each Crom Bas or Glenn Bearna run's bosses, opening encounters (where present), and minor enemies into a numbered run folder while retaining individual selections. Run assignment follows recorded entities and timing rather than assuming every similarly named enemy belongs to one attempt. Shared-race Phantasm Wraiths no longer create false Crom Bas combat segments. [^10]
- **Fahmes Ruin:** Organized independently enterable stages into selectable stage and sequential level views. Each level aggregates its recorded enemies, including overlapping waves, without imposing an invented boss or stage-clear packet. Complete 150-enemy stages retain all five level selections even when delayed spawns defeat the initial timing heuristic. [^18]
- **Alby Shineseeker:** Organized enemies into five waves, from rats and bats through Cichol's Followers, with individual-wave and complete-run views. The final-wave status reflects the defeat of recorded Followers, not a separate dungeon-clear packet. [^11]
- **Rabbie Phantasm:** Grouped each recorded run with selectable Queen boss and minor-enemy sections. The four named Succubi appearing with the Queen form one boss-mechanics selection, separate from boss-only damage and HP; earlier colored Succubi remain minor enemies. Confirmed Normal and Temptation's Path Queens are recognized separately; other Queen race IDs require supporting dungeon context and remain unverified. Queen-only runs omit the named-Succubi mechanics group; Fiends and Wraiths summoned in the Normal Queen room remain selectable under Boss-room Enemies. [^17]

## Source references

[^1]: Combat UI, graph, and player comparisons: [`DamageMeterView.vue`](front/src/components/DamageMeterView.vue), [`DamageGraph.vue`](front/src/components/DamageGraph.vue), [`applyDamageBySkill.vue`](front/src/components/applyDamageBySkill.vue). Earlier development notes also document Ghost Runner, death markers, and Personal Best Progress.

[^2]: Healing and defensive-effect handling: [`healingPacket.go`](packet/healingPacket.go), [`aggregator.go`](cmd/dilmeterapi/aggregator.go), [`applyHealingBySkill.vue`](front/src/components/applyHealingBySkill.vue).

[^3]: Saved sessions: [`sessionManager.go`](cmd/dilmeterapi/sessionManager.go), [`httpHandlerSession.go`](cmd/dilmeterapi/httpHandlerSession.go), [`SessionPanel.vue`](front/src/components/SessionPanel.vue).

[^4]: Skill recording, timestamps, and observations: [`eventPublisher.go`](cmd/dilmeterapi/eventPublisher.go), [`event.go`](cmd/dilmeterapi/event.go), [`portableReport.ts`](front/src/utils/portableReport.ts).

[^5]: HTML reporting and Companion metadata: [`portableReport.ts`](front/src/utils/portableReport.ts), [`companionExport.ts`](front/src/utils/companionExport.ts).

[^6]: Gate 1: [`gate1Encounter.ts`](front/src/utils/gate1Encounter.ts), [`targetGrouping.ts`](front/src/utils/targetGrouping.ts).

[^7]: Earlier encounter recognition: [`reportEncounters.ts`](front/src/utils/reportEncounters.ts), [`targetGrouping.ts`](front/src/utils/targetGrouping.ts).

[^8]: Glenn Bearna: [`glennEncounter.ts`](front/src/utils/glennEncounter.ts), [`glennOpening.ts`](front/src/utils/glennOpening.ts), [`glennMinorEnemies.ts`](front/src/utils/glennMinorEnemies.ts).

[^9]: Crom Bas: [`cromEncounter.ts`](front/src/utils/cromEncounter.ts), [`mechanicGroups.ts`](front/src/utils/mechanicGroups.ts).

[^10]: Run association: [`dungeonRunFolders.ts`](front/src/utils/dungeonRunFolders.ts), [`instanceMinorGrouping.ts`](front/src/utils/instanceMinorGrouping.ts), [`targetGrouping.ts`](front/src/utils/targetGrouping.ts).

[^11]: Alby Shineseeker: [`albyShineseeker.ts`](front/src/utils/albyShineseeker.ts).

[^12]: Build automation: [`.github/workflows/build-validation.yml`](.github/workflows/build-validation.yml), [`scripts/check-node-security.cjs`](scripts/check-node-security.cjs).

[^13]: Personal Best history controls: [`SettingsView.vue`](front/src/components/SettingsView.vue), [`store.ts`](front/src/store.ts), [`httpHandlerSession.go`](cmd/dilmeterapi/httpHandlerSession.go).

[^14]: Pre-combat buffer and configuration: [`eventPublisher.go`](cmd/dilmeterapi/eventPublisher.go), [`api_setup.go`](cmd/dilmeterapi/api_setup.go), [`SettingsView.vue`](front/src/components/SettingsView.vue).

[^15]: Pet and puppet attribution: [`aggregator.go`](cmd/dilmeterapi/aggregator.go), [`aggregator_test.go`](cmd/dilmeterapi/aggregator_test.go).

[^16]: Enemy attack separation: [`DamageScatterChart.vue`](front/src/components/DamageScatterChart.vue), [`enemyScatter.ts`](front/src/utils/enemyScatter.ts), [`companionExport.ts`](front/src/utils/companionExport.ts).

[^17]: Rabbie Phantasm run grouping: [`phantasmEncounter.ts`](front/src/utils/phantasmEncounter.ts), [`targetGrouping.ts`](front/src/utils/targetGrouping.ts), [`DamageMeterView.vue`](front/src/components/DamageMeterView.vue).

[^18]: Fahmes Ruin stage and level reconstruction: [`fahmesRuin.ts`](front/src/utils/fahmesRuin.ts), [`targetGrouping.ts`](front/src/utils/targetGrouping.ts), [`DamageMeterView.vue`](front/src/components/DamageMeterView.vue).

[^19]: Conservative Abyss and Gate 4 grouping: [`targetGrouping.ts`](front/src/utils/targetGrouping.ts), [`DamageMeterView.vue`](front/src/components/DamageMeterView.vue), [`reportEncounters.ts`](front/src/utils/reportEncounters.ts), [`highTierMinorGrouping.ts`](front/src/utils/highTierMinorGrouping.ts), and bundled [`races.json`](cmd/dilmeterapi/static_data/races.json).

[^20]: Encounter Arcana resolution: [`arcanaEncounter.ts`](front/src/utils/arcanaEncounter.ts), [`applyDamageBySkill.vue`](front/src/components/applyDamageBySkill.vue), [`DamageGraph.vue`](front/src/components/DamageGraph.vue), [`portableReport.ts`](front/src/utils/portableReport.ts), [`companionExport.ts`](front/src/utils/companionExport.ts), and [`talents.json`](cmd/dilmeterapi/static_data/talents.json).

[^21]: Frontend build configuration: [`front/package.json`](front/package.json), [`front/src/apicall.ts`](front/src/apicall.ts), [`front/src/App.vue`](front/src/App.vue), [`build.bat`](build.bat), and [`build.sh`](build.sh).

[^22]: Npcap capture-mode preference: [`cmd/dilmeterapi/main.go`](cmd/dilmeterapi/main.go), [`cmd/dilmeterapi/api_setup.go`](cmd/dilmeterapi/api_setup.go), [`cmd/dilmeterapi/capture_promiscuous_test.go`](cmd/dilmeterapi/capture_promiscuous_test.go), and [`packet/gamePacketReader.go`](packet/gamePacketReader.go).

[^23]: Go test expectations: [`aggregator_test.go`](cmd/dilmeterapi/aggregator_test.go), [`overshield_attribution_test.go`](cmd/dilmeterapi/overshield_attribution_test.go); implementation in [`aggregator.go`](cmd/dilmeterapi/aggregator.go).

[^24]: Pet category display: [`App.vue`](front/src/App.vue), [`DamageScatterChart.vue`](front/src/components/DamageScatterChart.vue), [`applyDamageBySkill.vue`](front/src/components/applyDamageBySkill.vue), [`applyHealingBySkill.vue`](front/src/components/applyHealingBySkill.vue), [`DamageTakenBySource.vue`](front/src/components/DamageTakenBySource.vue), [`portableReport.ts`](front/src/utils/portableReport.ts), [`companionExport.ts`](front/src/utils/companionExport.ts).

[^25]: Pet Race ID source evidence: [`aggregator.go`](cmd/dilmeterapi/aggregator.go), [`httpHandlerSession.go`](cmd/dilmeterapi/httpHandlerSession.go), [`summary.go`](cmd/dilmeterapi/summary.go), [`scatterTargets.ts`](front/src/utils/scatterTargets.ts), [`DamageScatterChart.vue`](front/src/components/DamageScatterChart.vue), [`portableReport.ts`](front/src/utils/portableReport.ts), and bundled [`races.json`](cmd/dilmeterapi/static_data/races.json).

[^26]: Damage Dealt death-flag selection: [`applyDamageBySkill.vue`](front/src/components/applyDamageBySkill.vue), [`deathScope.ts`](front/src/utils/deathScope.ts), [`targetGrouping.ts`](front/src/utils/targetGrouping.ts), and [`death-scope.test.cjs`](front/tests/death-scope.test.cjs).

[^27]: Live-session saving and pending UI: [`sessionManager.go`](cmd/dilmeterapi/sessionManager.go), [`session_save_result_test.go`](cmd/dilmeterapi/session_save_result_test.go), [`httpHandlerSession.go`](cmd/dilmeterapi/httpHandlerSession.go), [`apicall.ts`](front/src/apicall.ts), [`App.vue`](front/src/App.vue), [`SessionPanel.vue`](front/src/components/SessionPanel.vue), and [`store.ts`](front/src/store.ts).

[^28]: Maintenance-only refactor and regression coverage: [`arcanaEncounter.ts`](front/src/utils/arcanaEncounter.ts), [`petLabels.ts`](front/src/utils/petLabels.ts), [`front/tests/arcana-scopes.test.cjs`](front/tests/arcana-scopes.test.cjs), [`front/tests/pet-labels.test.cjs`](front/tests/pet-labels.test.cjs), [`front/package.json`](front/package.json), [`.github/workflows/build-validation.yml`](.github/workflows/build-validation.yml), [`scripts/check-documentation.cjs`](scripts/check-documentation.cjs), and [`README.md`](README.md).

[^29]: Portable exporter controls and hover statistics: [`portableReport.ts`](front/src/utils/portableReport.ts); Gate 3 zero-HP halos and spawn-batch grouping: [`gate3HaloReport.ts`](front/src/utils/gate3HaloReport.ts), [`mechanicGroups.ts`](front/src/utils/mechanicGroups.ts); exporter scope regression: [`exporter-scopes.test.cjs`](front/tests/exporter-scopes.test.cjs).

[^30]: Damage Dealt dual DPS display: [`bossDpsDisplay.ts`](front/src/utils/bossDpsDisplay.ts), [`applyDamageBySkill.vue`](front/src/components/applyDamageBySkill.vue), and [`boss-dps-display.test.cjs`](front/tests/boss-dps-display.test.cjs); existing encounter recognition in [`reportEncounters.ts`](front/src/utils/reportEncounters.ts).

[^31]: Portable HTML touch and compact halo presentation: [`portableReport.ts`](front/src/utils/portableReport.ts), [`exporter-scopes.test.cjs`](front/tests/exporter-scopes.test.cjs).

[^32]: Boss-only burst indexing and encounter-wide Arcana attribution: [`burstLeaderboard.ts`](front/src/utils/burstLeaderboard.ts), [`reportEncounters.ts`](front/src/utils/reportEncounters.ts), [`burstComparisonExport.ts`](front/src/utils/burstComparisonExport.ts), [`PersonalBestsView.vue`](front/src/components/PersonalBestsView.vue), [`burst-leaderboard.test.cjs`](front/tests/burst-leaderboard.test.cjs), [`burst-comparison.test.cjs`](front/tests/burst-comparison.test.cjs).

[^33]: Leaderboard comparison TypeScript import: [`burstComparisonExport.ts`](front/src/utils/burstComparisonExport.ts), with the shared type defined in [`burstLeaderboard.ts`](front/src/utils/burstLeaderboard.ts).

[^34]: Leaderboard cache and source matching: [`sessionManager.go`](cmd/dilmeterapi/sessionManager.go), [`burstLeaderboard.ts`](front/src/utils/burstLeaderboard.ts), [`burstComparisonExport.ts`](front/src/utils/burstComparisonExport.ts), [`PersonalBestsView.vue`](front/src/components/PersonalBestsView.vue), and their regression tests.

[^35]: Shared leaderboard-window selection and export verification: [`burstLeaderboard.ts`](front/src/utils/burstLeaderboard.ts), [`burstComparisonExport.ts`](front/src/utils/burstComparisonExport.ts), [`PersonalBestsView.vue`](front/src/components/PersonalBestsView.vue), [`burst-comparison.test.cjs`](front/tests/burst-comparison.test.cjs).

[^36]: Portable report skill inspection: [`portableReport.ts`](front/src/utils/portableReport.ts), [`exporter-scopes.test.cjs`](front/tests/exporter-scopes.test.cjs).

[^37]: Session-export highlighting, 30-second burst overlay, and recording dates: [`portableReport.ts`](front/src/utils/portableReport.ts), [`burstComparisonExport.ts`](front/src/utils/burstComparisonExport.ts), [`burstLeaderboard.ts`](front/src/utils/burstLeaderboard.ts), [`PersonalBestsView.vue`](front/src/components/PersonalBestsView.vue), [`exporter-scopes.test.cjs`](front/tests/exporter-scopes.test.cjs), and [`burst-comparison.test.cjs`](front/tests/burst-comparison.test.cjs).

[^38]: Portable report download naming and halo presentation: [`reportExportNaming.ts`](front/src/utils/reportExportNaming.ts), [`SessionPanel.vue`](front/src/components/SessionPanel.vue), [`portableReport.ts`](front/src/utils/portableReport.ts), [`report-export-naming.test.cjs`](front/tests/report-export-naming.test.cjs), and [`exporter-scopes.test.cjs`](front/tests/exporter-scopes.test.cjs).

[^39]: Live session naming: [`sessionSaveNaming.ts`](front/src/utils/sessionSaveNaming.ts), [`App.vue`](front/src/App.vue), [`session-save-naming.test.cjs`](front/tests/session-save-naming.test.cjs), the existing [`reportEncounters.ts`](front/src/utils/reportEncounters.ts) clear classifier, and [`namingActivity.go`](cmd/dilmeterapi/namingActivity.go) with [`namingActivity_test.go`](cmd/dilmeterapi/namingActivity_test.go).

[^40]: Minimalist Mode: [`minimalist.go`](cmd/dilmeterapi/minimalist.go), [`aggregator.go`](cmd/dilmeterapi/aggregator.go), [`eventPublisher.go`](cmd/dilmeterapi/eventPublisher.go), [`sessionManager.go`](cmd/dilmeterapi/sessionManager.go), [`httpHandlerState.go`](cmd/dilmeterapi/httpHandlerState.go), [`httpHandlerSession.go`](cmd/dilmeterapi/httpHandlerSession.go), [`SettingsView.vue`](front/src/components/SettingsView.vue), [`DamageMeterView.vue`](front/src/components/DamageMeterView.vue), [`DamageGraph.vue`](front/src/components/DamageGraph.vue), [`minimalistMode.ts`](front/src/utils/minimalistMode.ts), [`minimalist_test.go`](cmd/dilmeterapi/minimalist_test.go), [`minimalist_integration_test.go`](cmd/dilmeterapi/minimalist_integration_test.go), and [`minimalist-mode.test.cjs`](front/tests/minimalist-mode.test.cjs).

[^41]: Session name formatting and preferences: [`sessionNameFormat.ts`](front/src/utils/sessionNameFormat.ts), [`store.ts`](front/src/store.ts), [`SettingsView.vue`](front/src/components/SettingsView.vue), [`App.vue`](front/src/App.vue), [`session-save-naming.test.cjs`](front/tests/session-save-naming.test.cjs).

[^42]: Group Run Scheduler: [`sessionNameFormat.ts`](front/src/utils/sessionNameFormat.ts), [`RunCountSettings.vue`](front/src/components/RunCountSettings.vue), [`SettingsView.vue`](front/src/components/SettingsView.vue), [`App.vue`](front/src/App.vue), and [`session-save-naming.test.cjs`](front/tests/session-save-naming.test.cjs).

[^43]: Session bundles: [`sessionBundle.ts`](front/src/utils/sessionBundle.ts), [`batchZip.ts`](front/src/utils/batchZip.ts), [`portableReport.ts`](front/src/utils/portableReport.ts), [`recordingIdentity.go`](cmd/dilmeterapi/recordingIdentity.go), [`sessionHeader.go`](cmd/dilmeterapi/sessionHeader.go), [`sessionManager.go`](cmd/dilmeterapi/sessionManager.go), [`session-bundle.test.cjs`](front/tests/session-bundle.test.cjs), and [bundle specification](docs/SESSION-BUNDLE-SPEC.md).

[^44]: Portable report touch and Pall overlay: [`portableReport.ts`](front/src/utils/portableReport.ts), [`burstComparisonExport.ts`](front/src/utils/burstComparisonExport.ts), [`session-bundle.test.cjs`](front/tests/session-bundle.test.cjs), and [`report-touch-browser.py`](front/tests/report-touch-browser.py).

[^45]: Historical date-range leaderboards: [`burstDateRange.ts`](front/src/utils/burstDateRange.ts), [`PersonalBestsView.vue`](front/src/components/PersonalBestsView.vue), [`burstComparisonExport.ts`](front/src/utils/burstComparisonExport.ts), [`burst-leaderboard.test.cjs`](front/tests/burst-leaderboard.test.cjs), and [`burst-comparison.test.cjs`](front/tests/burst-comparison.test.cjs).

[^46]: Split Report and Private: [`SessionPanel.vue`](front/src/components/SessionPanel.vue), [`reportPlayers.ts`](front/src/utils/reportPlayers.ts), [`portableReport.ts`](front/src/utils/portableReport.ts), [`companionExport.ts`](front/src/utils/companionExport.ts), [`sessionBundle.ts`](front/src/utils/sessionBundle.ts), [`session-bundle.test.cjs`](front/tests/session-bundle.test.cjs), and [bundle specification](docs/SESSION-BUNDLE-SPEC.md).

[^47]: Music timelines and replacement evidence: [`musicConditions.go`](cmd/dilmeterapi/musicConditions.go), [`aggregator.go`](cmd/dilmeterapi/aggregator.go), [`httpHandlerSession.go`](cmd/dilmeterapi/httpHandlerSession.go), [`portableReport.ts`](front/src/utils/portableReport.ts), [`musicConditions_test.go`](cmd/dilmeterapi/musicConditions_test.go), [`musicConditions_integration_test.go`](cmd/dilmeterapi/musicConditions_integration_test.go), and [`report-music-browser.py`](front/tests/report-music-browser.py).

[^48]: Leaderboard scoring and comparison analytics: [`burstLeaderboard.ts`](front/src/utils/burstLeaderboard.ts), [`burstDateRange.ts`](front/src/utils/burstDateRange.ts), [`burstAnalysis.ts`](front/src/utils/burstAnalysis.ts), [`burstComparisonExport.ts`](front/src/utils/burstComparisonExport.ts), [`burst-leaderboard.test.cjs`](front/tests/burst-leaderboard.test.cjs), [`burst-comparison.test.cjs`](front/tests/burst-comparison.test.cjs), and [`report-burst-analysis-browser.py`](front/tests/report-burst-analysis-browser.py).

[^49]: Time Shift and hit-based analytics: [`timeShiftEvidence.ts`](front/src/utils/timeShiftEvidence.ts), [`burstLeaderboard.ts`](front/src/utils/burstLeaderboard.ts), [`burstAnalysis.ts`](front/src/utils/burstAnalysis.ts), [`burstContext.ts`](front/src/utils/burstContext.ts), [`burstConditions.ts`](front/src/utils/burstConditions.ts), [`burstComparisonExport.ts`](front/src/utils/burstComparisonExport.ts), [`portableReport.ts`](front/src/utils/portableReport.ts), and the leaderboard, comparison and session-bundle regression suites.

[^50]: Time Shift report overlay: [`portableReport.ts`](front/src/utils/portableReport.ts), [`session-bundle.test.cjs`](front/tests/session-bundle.test.cjs), and [`report-time-shift-browser.py`](front/tests/report-time-shift-browser.py).

[^51]: Leaderboard viewer and passive scoring: [`burstLeaderboard.ts`](front/src/utils/burstLeaderboard.ts), [`burstContext.ts`](front/src/utils/burstContext.ts), [`burstConditions.ts`](front/src/utils/burstConditions.ts), [`burstAnalysis.ts`](front/src/utils/burstAnalysis.ts), [`burstComparisonExport.ts`](front/src/utils/burstComparisonExport.ts), and the leaderboard, comparison and browser regression suites.

[^52]: Focused comparison context: [`burstConditions.ts`](front/src/utils/burstConditions.ts), [`burstContext.ts`](front/src/utils/burstContext.ts), [`burstAnalysis.ts`](front/src/utils/burstAnalysis.ts), [`burstComparisonExport.ts`](front/src/utils/burstComparisonExport.ts), and comparison/browser regression suites.

[^53]: Music strength decoder and presentation: [`musicStrength.ts`](front/src/utils/musicStrength.ts), [`TargetConditionView.vue`](front/src/components/TargetConditionView.vue), [`portableReport.ts`](front/src/utils/portableReport.ts), [`burstContext.ts`](front/src/utils/burstContext.ts), [`burstAnalysis.ts`](front/src/utils/burstAnalysis.ts), [`burstComparisonExport.ts`](front/src/utils/burstComparisonExport.ts), and music/comparison/bundle regression suites.

[^54]: Context rail and bonus damage: [`burstContextIcons.ts`](front/src/utils/burstContextIcons.ts), [`burstComparisonExport.ts`](front/src/utils/burstComparisonExport.ts), [`musicStrength.ts`](front/src/utils/musicStrength.ts), and comparison/music/bundle regression suites.

[^55]: Fateweaver grouping: [`burstAnalysis.ts`](front/src/utils/burstAnalysis.ts), [`burstComparisonExport.ts`](front/src/utils/burstComparisonExport.ts), [`burstContextIcons.ts`](front/src/utils/burstContextIcons.ts), and comparison/browser regression suites.

[^56]: Selection order, damage gaps and aligned hit patterns: [`burstSegments.ts`](front/src/utils/burstSegments.ts), [`burstAnalysis.ts`](front/src/utils/burstAnalysis.ts), [`burst-comparison.test.cjs`](front/tests/burst-comparison.test.cjs), [`burstComparisonExport.ts`](front/src/utils/burstComparisonExport.ts), [`report-burst-analysis-browser.py`](front/tests/report-burst-analysis-browser.py).

[^57]: Mixed categories and comparisons: [`PersonalBestsView.vue`](front/src/components/PersonalBestsView.vue), [`burstLeaderboard.ts`](front/src/utils/burstLeaderboard.ts), [`burstDateRange.ts`](front/src/utils/burstDateRange.ts), [`burstMixedAnalysis.ts`](front/src/utils/burstMixedAnalysis.ts), [`burstAnalysis.ts`](front/src/utils/burstAnalysis.ts), [`burstComparisonExport.ts`](front/src/utils/burstComparisonExport.ts), and mixed regression suites.

[^58]: [`PersonalBestsView.vue`](front/src/components/PersonalBestsView.vue), [`burst-leaderboard.test.cjs`](front/tests/burst-leaderboard.test.cjs), and [`arcana-selector-browser.py`](front/tests/arcana-selector-browser.py).

[^59]: [`burstComparisonExport.ts`](front/src/utils/burstComparisonExport.ts), [`burstAnalysis.ts`](front/src/utils/burstAnalysis.ts), [`burstSegments.ts`](front/src/utils/burstSegments.ts), [`PersonalBestsView.vue`](front/src/components/PersonalBestsView.vue), [`burst-comparison.test.cjs`](front/tests/burst-comparison.test.cjs), and [`report-burst-analysis-browser.py`](front/tests/report-burst-analysis-browser.py).

[^60]: [`songOfTuanEvidence.ts`](front/src/utils/songOfTuanEvidence.ts), [`companionExport.ts`](front/src/utils/companionExport.ts), [`burstComparisonExport.ts`](front/src/utils/burstComparisonExport.ts), [`burstDateRange.ts`](front/src/utils/burstDateRange.ts), [`PersonalBestsView.vue`](front/src/components/PersonalBestsView.vue), [`session-bundle.test.cjs`](front/tests/session-bundle.test.cjs), [`burst-comparison.test.cjs`](front/tests/burst-comparison.test.cjs), and [`burst-leaderboard.test.cjs`](front/tests/burst-leaderboard.test.cjs).

[^61]: [`burstLeaderboard.ts`](front/src/utils/burstLeaderboard.ts), [`PersonalBestsView.vue`](front/src/components/PersonalBestsView.vue), [`burstComparisonExport.ts`](front/src/utils/burstComparisonExport.ts), [`burstDateRange.ts`](front/src/utils/burstDateRange.ts), [`burstContext.ts`](front/src/utils/burstContext.ts), [`burstSegments.ts`](front/src/utils/burstSegments.ts), [`burstAnalysis.ts`](front/src/utils/burstAnalysis.ts), [`burstMixedAnalysis.ts`](front/src/utils/burstMixedAnalysis.ts), [`burst-leaderboard.test.cjs`](front/tests/burst-leaderboard.test.cjs), [`burst-comparison.test.cjs`](front/tests/burst-comparison.test.cjs), and [`report-burst-duration-browser.py`](front/tests/report-burst-duration-browser.py).

[^62]: [`DATABASE-REFERENCE.md`](docs/DATABASE-REFERENCE.md#persistent-leaderboard), [`internal/leaderboarddb/`](internal/leaderboarddb/).

[^63]: [`DATABASE-REFERENCE.md`](docs/DATABASE-REFERENCE.md#persistent-leaderboard), [`internal/leaderboardapi/`](internal/leaderboardapi/), [`internal/leaderboarddb/catalog.go`](internal/leaderboarddb/catalog.go), [`leaderboard_stage2.go`](cmd/dilmeterapi/leaderboard_stage2.go), [`burstComparisonExport.ts`](front/src/utils/burstComparisonExport.ts), and [`report-burst-selection-pulse-browser.py`](front/tests/report-burst-selection-pulse-browser.py).

[^64]: [`DATABASE-REFERENCE.md`](docs/DATABASE-REFERENCE.md#persistent-leaderboard), [`workspace.go`](internal/leaderboarddb/workspace.go), [`workspace_test.go`](internal/leaderboardapi/workspace_test.go), [`workspace_sqlite_test.go`](internal/leaderboarddb/workspace_sqlite_test.go), [`burstDatabaseMigration.ts`](front/src/utils/burstDatabaseMigration.ts).

[^65]: [`DATABASE-REFERENCE.md`](docs/DATABASE-REFERENCE.md#persistent-leaderboard), [`recovery.go`](internal/leaderboarddb/recovery.go), [`lease.go`](internal/leaderboarddb/lease.go), [`lifecycle.go`](internal/leaderboardapi/lifecycle.go), [`access.go`](internal/leaderboardapi/access.go), [`leaderboard_stage2.go`](cmd/dilmeterapi/leaderboard_stage2.go), and associated recovery tests.

[^66]: [`DATABASE-REFERENCE.md`](docs/DATABASE-REFERENCE.md#persistent-leaderboard), [`burstDatabaseClient.ts`](front/src/utils/burstDatabaseClient.ts), [`burst-leaderboard.test.cjs`](front/tests/burst-leaderboard.test.cjs), [`api.go`](internal/leaderboardapi/api.go), and [`client_contract_test.go`](internal/leaderboardapi/client_contract_test.go).

[^67]: [`DATABASE-REFERENCE.md`](docs/DATABASE-REFERENCE.md#persistent-leaderboard), [`leaderboard_stage2.go`](cmd/dilmeterapi/leaderboard_stage2.go), [`main.go`](cmd/dilmeterapi/main.go), [`PersonalBestsView.vue`](front/src/components/PersonalBestsView.vue), [`burstDatabaseClient.ts`](front/src/utils/burstDatabaseClient.ts), [`leaderboard_runtime_test.go`](cmd/dilmeterapi/leaderboard_runtime_test.go), and [`leaderboard-runtime.test.cjs`](front/tests/leaderboard-runtime.test.cjs).

[^68]: [`DATABASE-REFERENCE.md`](docs/DATABASE-REFERENCE.md#persistent-leaderboard), [`PersonalBestsView.vue`](front/src/components/PersonalBestsView.vue), [`burstDatabaseClient.ts`](front/src/utils/burstDatabaseClient.ts), [`burstComparisonExport.ts`](front/src/utils/burstComparisonExport.ts), [`burst-leaderboard.test.cjs`](front/tests/burst-leaderboard.test.cjs), [`burst-comparison.test.cjs`](front/tests/burst-comparison.test.cjs), [`leaderboard-runtime.test.cjs`](front/tests/leaderboard-runtime.test.cjs), and [`report-burst-personal-browser.py`](front/tests/report-burst-personal-browser.py).

[^69]: [`DATABASE-REFERENCE.md`](docs/DATABASE-REFERENCE.md#session-library-and-database-layout), [`internal/sessionsdb/`](internal/sessionsdb/), [`internal/databaselayout/`](internal/databaselayout/), [`session_library.go`](cmd/dilmeterapi/session_library.go), [`sessionManager.go`](cmd/dilmeterapi/sessionManager.go), [`SessionPanel.vue`](front/src/components/SessionPanel.vue), [`session_library_runtime_test.go`](cmd/dilmeterapi/session_library_runtime_test.go).

[^70]: [`ICON-ATLAS.md`](docs/ICON-ATLAS.md), [`internal/iconatlas/`](internal/iconatlas/), [`game_images.go`](cmd/dilmeterapi/game_images.go), [`game_images_test.go`](cmd/dilmeterapi/game_images_test.go), [`tools/icon-atlas/`](tools/icon-atlas/), and [`burst-comparison.test.cjs`](front/tests/burst-comparison.test.cjs).

[^71]: [`SessionPanel.vue`](front/src/components/SessionPanel.vue), [`batchSessionSelection.ts`](front/src/utils/batchSessionSelection.ts), [`localDateRange.ts`](front/src/utils/localDateRange.ts), [`sessionNameFormat.ts`](front/src/utils/sessionNameFormat.ts), [`reportExportNaming.ts`](front/src/utils/reportExportNaming.ts), [`report-export-naming.test.cjs`](front/tests/report-export-naming.test.cjs), and [`batch-session-selection.test.cjs`](front/tests/batch-session-selection.test.cjs).

[^72]: [`DiscordSettings.vue`](front/src/components/DiscordSettings.vue), [`DiscordShareDialog.vue`](front/src/components/DiscordShareDialog.vue), [`discordShare.ts`](front/src/utils/discordShare.ts), [`discordSummary.ts`](front/src/utils/discordSummary.ts), [`share.go`](internal/discordshare/share.go), [`share_test.go`](internal/discordshare/share_test.go), and [`discord-sharing.test.cjs`](front/tests/discord-sharing.test.cjs).

[^73]: [`autosave.go`](cmd/dilmeterapi/autosave.go), [`internal/autosave/`](internal/autosave/), [`AutoSaveSettings.vue`](front/src/components/AutoSaveSettings.vue), [`App.vue`](front/src/App.vue), and [`httpHandlerSession.go`](cmd/dilmeterapi/httpHandlerSession.go).

[^74]: [`leaderboardTextColor.ts`](front/src/utils/leaderboardTextColor.ts), [`PersonalBestsView.vue`](front/src/components/PersonalBestsView.vue), and [`leaderboard-runtime.test.cjs`](front/tests/leaderboard-runtime.test.cjs).

[^75]: [`REPORT-SHARING-SETUP.md`](docs/REPORT-SHARING-SETUP.md), [`tools/report-sharing/`](tools/report-sharing/), [`internal/reportshare/`](internal/reportshare/), [`ReportShareSettings.vue`](front/src/components/ReportShareSettings.vue), [`ReportShareDialog.vue`](front/src/components/ReportShareDialog.vue), [`reportShare.ts`](front/src/utils/reportShare.ts), [`portableReport.ts`](front/src/utils/portableReport.ts), and [`exporter-scopes.test.cjs`](front/tests/exporter-scopes.test.cjs).

[^76]: [Upstream Root50199/Midir combat decoder fix](https://github.com/Root50199/Midir/commit/7d5a8e73e9c848f520939d9f4485980a2451cff6) (MIT, original license retained), [parser regression](packet/combatCompatibility_test.go), [live/saved regression](cmd/dilmeterapi/combat_compatibility_test.go), [Companion handoff](docs/COMPANION-HANDOFF.md).
