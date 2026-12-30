# Skill Recording & Portable Export — Developer Reference (Midir-64.q)

**Purpose:** Current data contract and best-supported packet interpretations for the Companion. This document describes **what the source does now**, rather than every experiment that led here. Superseded hypotheses are omitted, and unverified dungeon/packet interpretations are marked explicitly. Build success alone does not validate inferred gameplay mechanics.

**Session library:** Saved-session listing transfers compact metadata using a separate derived catalog. The full saved-summary/log endpoints remain authoritative for damage, condition, observation and export evidence. Do not use catalog summaries for replay or scoring. See [Session database](DATABASE-REFERENCE.md#session-library-and-database-layout).

**Current release identifiers:** ordinary session/bundle exporter `64.q`, leaderboard scoring v7, database and existing evidence schemas v1. A release-number change alone is not a scoring or schema migration.

## 1. Pipeline and source map

1. **Observe packets:** `cmd/dilmeterapi/eventPublisher.go` captures combat-gated player skill uses and bounded remote evidence. `cmd/dilmeterapi/event.go` defines saved NDJSON event IDs and fields.
2. **Reconstruct sessions:** `cmd/dilmeterapi/httpHandlerSession.go` reads saved events into player skill-use, observation, damage, and encounter data (`summary.go`).
3. **Export HTML or session bundle:** `front/src/utils/portableReport.ts` writes one JSON payload into `<script type="application/json" id="data">`; `companionExport.ts` retains the embedded Companion v1 structure. No separate JSON download is required for HTML. Midir 49.a produces one manifested ZIP of complete standalone HTML reports, using lossless DEFLATE or STORE. Companion should preserve the full extracted HTML for its existing report viewer.
4. **Interpret offline:** The Companion should correlate packet evidence, hits, target identities, and phases **without treating every row as a completed cast**.

## 2. Packet identifiers and how to read them

| Opcode | Observed meaning | Saved representation | Interpretation limit |
|---|---|---|---|
| `0x6988` | Explicit **Skill Use** packet for an identified player | `EventId: 8` with `Id`, `SkillId`, `At`, `AtMs`, optional `TargetId` | A message is evidence of use, **not universally one completed cast**. |
| `0x698c` | **Skill Start** contributes to combat timing | No dedicated saved skill-start event | Do not infer a use event from its absence in NDJSON. |
| `0x7926` (legacy), `0x7936` (new) | Combat Action subpacket can contain attacker entity ID, skill ID, action type | `EventId: 11`, `actorVerified: true` when attacker is a known player | One skill-bearing subpacket can describe one action stage or hit, not one cast. |
| `0x9093` | General **Effect** messages, including visual/audio/status cues and sometimes typed skill IDs | `EventId: 11` with `fields`, `fieldTypes`, `subtype`; `actorVerified: false` | Message addressed to a player does **not** establish that player cast the effect. Effects can repeat. |
| `0x9095` | Delayed/scheduled effect messages | Same observation stream; `actorVerified: false` | A scheduled or repeated effect is not an activation count. |
| `0xa028` | Status-condition observations in earlier diagnostics | Not introduced as a new Midir-45 skill-observation stream | Correlation with buffs/debuffs is **not** a proven cast or caster identifier. |

**What is actually recorded:** New recordings collect `0x7936` combat actions. Actor-verified observations require a known player as the parsed **attacker** and a nonzero skill ID. `0x9093`/`0x9095` capture messages addressed to known players during active combat; the recipient may be distinct from the caster. The effect collector stores at most **12 typed fields**, truncates strings to **160 characters**, and omits binary payload bytes. World-object-directed effects can therefore be absent. `eventPublisher.go` intentionally does not deduplicate or guess skill matches live.

### December 17 combat action format

The wire decoder selects the layout by the **outer** opcode; modern packs use
nested opcode `0x7924` and verify the nested length. The modern hit options are
followed by a Byte selector: 0 = Float damage, Float wound, Int mana damage;
1 = Int length 32 plus a 32-byte AES-256-CBC block. The decoded first 12 bytes
are little-endian Float32 damage, Float32 wound and Uint32 mana; the remaining
20 bytes must be zero. Each block starts its own CBC chain. The decoder consumes
the modern knockback/optional position and multi-hit fields before the effect
metadata and primary attacker ID. Unknown selectors, wrong types, invalid
encrypted values, and malformed nested actions reject the whole modern pack,
not a fabricated or legacy-fallback hit. Historical parsing is retained.

Live combat and new recordings accept only `0x7936` combat actions. Opening historical NDJSON restores its recorded damage and skill observations, including `0x7926`. The original **outer**
opcode stays in observed skill records; normalized damage/hit event shapes
remain unchanged. The encryption, wire fields and raw bytes are not exported.
The existing explicit-use opcode `0x6988` and passive/effect opcodes
`0x9093` / `0x9095` are unchanged. Implementation adapted from [the upstream
MIT-licensed fix](https://github.com/Root50199/Midir/commit/7d5a8e73e9c848f520939d9f4485980a2451cff6).
The reported cutover was December 17, 2026, 11:00 a.m. EST (16:00 UTC); use it only for selecting test recordings, never to replace opcode validation.
The December 18 real recording and re-export results are in the [verification notes](SESSION-BUNDLE-VERIFICATION.md).

### Typed skill-ID candidates recognized by the current exporter

`portableReport.ts` extracts an ID **only if** the field is at the supported index, has the expected protocol type, and exists in the current skill-name table. Array indexes below are **zero-based**; the first field is often the effect subtype.

| Packet / subtype | Candidate skill-ID location | Required type code |
|---|---|---|
| `0x9093`, `304` or `145` | `fields[2]` | `2` (Short) |
| `0x9093`, `419` | `fields[1]` | `3` (Int) |
| `0x9093`, `833`, `660`, or `661` | `fields[1]` | `2` (Short) |
| `0x9095` with `fields[1] == 419` | `fields[2]` | `3` (Int) |
| `0x7926` (legacy), `0x7936` (new) | Parsed `skillId` | From Combat Action parser, not generic effect fields |

Relevant type codes: Byte `1`, Short `2`, Int `3`, Long `4`. `fieldTypes` preserves the original types; do not search all numerical fields for something that merely resembles a skill ID. A nonzero `candidateSkillId` establishes **possible skill identity**, not correct caster or cast count. For effect records, `skillId` may remain zero even when `candidateSkillId` resolves. Current `fieldTypes` is a numeric byte-code array; some earlier exports encoded the byte array as a base64 string. Decode such historical arrays to unsigned byte codes before typed lookup; do not treat characters as type values. Re-export original NDJSON to recover support-only observations omitted by earlier exporters.

### Named signatures from controlled diagnostic work

These are **correlations** and should be tested against neighboring packet events before generating Companion actions:

- `0x9093` subtype `14`: strings such as `healing_firstaid` and `party_healing` were associated with First Aid / Party Healing; an effect may occur even with no HP restored.
- Subtype `304`: recognized music-skill identifiers during Battlefield Overture, Vivace, Enduring Melody, and March Song testing.
- Subtype `419`: skill-bearing cues for Shield of Trust / Celestial Spike in investigated samples.
- Subtype `833`: skill-bearing cues for Bash, Spinning Uppercut, and Charge; format is reused and requires type checking.
- Subtype `145`: observed Wind Blast cue (`shot`); subtype `400` carried a placement cue (`cook_pot_outline`) near Hydra Transmutation.
- Subtypes `335` / `838`: paired Gravity Well-associated effect activity; **not** a unique cast signature.
- Subtypes `776` / `777` / `778` / `779`: associated in prior tests with Blessing of Protection, Voice of Vitality, Pall of Ruination, and Hand of Restoration respectively. Subtype `836` was observed near Astral Reave.
- `0x9095`: delayed effect sequences were seen around Encore; multiple rows do not imply multiple Encore activations.

This list preserves the **most useful tested identifiers**, not a full catalog or a guarantee of unique one-to-one mappings. If a subtype lacks a typed recognized skill ID, keep its raw fields and uncertainty rather than manufacturing a confirmed skill-use event.

## 3. Saved event and export contract

| Field / stream | Meaning |
|---|---|
| Saved `EventId: 8` | Explicit player skill use. `At` is Unix **seconds**; `AtMs` is Unix **milliseconds**; `TargetId` is a hint when available. |
| Saved `EventId: 11` | Skill observation from Combat Action or Effect. This is independent of explicit uses. |
| Saved damage `EventId: 3` | Damage record retains historical seconds and optional precise `AtMs`. Older records may lack it. |
| `skillUseSchemaVersion: 1`; `skillUseEvents` | Explicit observed-use stream. `skillUseEvidence` warns these are `0x6988` observations, not confirmed cast counts. |
| `damageHitSchemaVersion: 1`; `damageHitEvents` | Positive hit stream: `playerId`, `skillId`, `atMs`, `relativeMs`, `targetId`, `damage`, `critical`, `delayed`. |
| `skillObservationSchemaVersion: 1`; `skillObservations` | Evidence: `playerId`, `playerName`, `atMs`, `relativeMs`, `opcode`, `skillId`, `skillName`, `candidateSkillId`, `subtype`, `actionType`, `actorVerified`, `fields`, `fieldTypes`. |
| `encounterSchemaVersion: 1`; `encounters` | Canonical encounters kept alongside legacy representations, **not separate additional fights**. |
| `companion.version: 1` | Existing Companion-compatible structure retained. |

**Time:** `atMs` is absolute Unix milliseconds; `relativeMs` is relative to the report summary's first-damage time and can be **negative** for pre-pull events. **Entity IDs** are strings in exported streams to avoid 64-bit JavaScript rounding. Each stream appears **once**, at top level, not once per report view. Saved-session `players[].skillActivations` (explicit uses) must not be confused with damage-group `players[].skillUses`.

**Pre-combat buffering:** explicit `0x6988` uses can be buffered for **0–30 seconds** (at most **512 entries**) and replayed into an active combat recording. It is **not** a pre-combat buffer for all remote effect observations.

**Completion:** `completion: "observed-zero-hp"` remains the machine-readable successful-clear value; UI says **Cleared**. Other concluded encounters display **Attempted** if no zero boss HP was captured. Attempted **does not prove a wipe**.

### Incoming damage evidence

Saved-session replay retains individual incoming events under each recipient's damage-taken statistics; exports add these top-level fields to the original HTML application/json data block. Optional manifest `dataSchemas.damageTaken: 1` describes the stream.

| Field | Meaning |
|---|---|
| `damageTakenSchemaVersion` | Integer 1. |
| `damageTakenEvidence` | `recorded` or `unavailable`. Missing/unavailable is not zero damage; recorded with an empty array means no matching observed events. |
| `damageTakenPlayers[]` | Selected recipients, with string `id`, `name`, `color`, `arcanaIdentities`. |
| `damageTakenEvents[]` | Recipient `playerId` and source `attackerId` (string IDs), `attackerName`, `skillId`, `skillName`, `eventIndex` (within the recipient replay event list), `atMs` (absolute Unix ms), `relativeMs` (same origin as outgoing evidence), `timestampPrecision` (`millisecond` when recorded, `second` when restored from legacy At), `damage` (HP), `manaDamage`, `critical`, `delayed`, and optional `petRaceId`, `petName`. A zero or missing skill ID means unknown. |

The event stream is receiver-scoped: all recorded times and sources for the selected recipients, including incoming-only participants. A selected target/encounter changes display scope, not the embedded raw stream. Exact source-instance selection spans the recording, intersected with any explicit export target IDs, including hits before/after outgoing engagement. All-source attempt views use recorded encounter bounds (inclusive session-relative seconds). The renderer combines HP/mana for total damage and separates them in the breakdown. No reconstruction from aggregate totals or inferred incoming attacks.

Capture excludes fully zero-damage combat packets; minimalist mode suppresses healing, not nonnegative damage observations. Do not infer successful blocks, parries, invulnerability, complete attack counts or Virtue gains from these events. Conditions retain their existing precision; correlate only using observed evidence. Historical second-only records do not establish millisecond timing. Re-export intact saved recordings to add this evidence; previously exported HTML is unchanged.

## 4. Recording and session lifecycle

### Saved-session publication and list feedback

The live-session Save action places a temporary, non-clickable
**Saving Session…** row in the session list before requesting the backend
save. The backend writes the full NDJSON using temporary-file publication and
only returns compact session-list metadata after completion. The UI inserts
the completed session directly instead of refreshing the full history before
and after the save; the live view is not cleared until the save is confirmed.
The pending indicator is **indeterminate**, not an invented percent complete.
See `sessionManager.go`, `session_save_result_test.go`, `httpHandlerSession.go`,
`App.vue`, and `SessionPanel.vue`.

**Live session name suggestions:** The Save Session dialog prefills an editable name using the same recognized encounter families as report naming. Full observed groups default to `Glenn`, `Phantasm`, or `Bri` (with all three standard gate clears recorded); below eight (Glenn/Bri) or four (normal Crom/Phantasm), append the unique observed participant count (`Glenn 6p`, `Bri 4p`, `Phantasm 3p`, `Crom Clear 3p`). Count distinct real player IDs with positive damage dealt to a recognized encounter target, or positive damage dealt/taken or healing/overshield received within the union of recorded recognized target combat intervals. Allow up to 120 seconds before/after an individual target interval only for combat directly linked to that recognized target; do not bridge long gaps. Skill activations, healing/shield provision alone, anonymous/synthetic rows, nearby entities and recording-wide totals without scoped evidence do not qualify. The on-demand live save-name summary (`GET /api/state/summary?naming=1`) adds deduplicated absolute Unix-second incoming/support/delayed-damage observations with optional exact opponent ID; ordinary summary responses and portable exports omit this field. New saved recording headers retain optional naming observations for sharing; saved-session `?naming=1` reconstructs received damage and negative-damage healing from recorded events, merges stored shield evidence, and identifies verified recipient-only actors without changing report rows. Older shield-only observations missing from the raw events cannot be recovered. The normal exact outgoing hit stream and positive recognized-target totals remain available. Minimalist Mode can omit healing/shield observations as before. This is observed participation, not an authoritative roster. Normal Crom uses `Clear` only when all recognized boss attempts have verified terminal Glas zero HP; `Fail` is an editable shorthand for consistently unfinished attempts with observed positive boss HP, not proof of a wipe. Mixed outcomes or missing HP use `Crom` without an outcome. Two or more distinct recognized dungeon families suggest `Variety Np` when the union of encounter-scoped unique observed participants is one through eight (including eight); otherwise suggest `Variety`. This does not establish a simultaneous party size, and roster changes can inflate the count. Do not rank families by duration or attempt count. Repeated runs of one recognized family retain dungeon-specific naming; unidentified sessions retain the timestamp fallback and Abyss remains separately named. Bri gates are a single family for both naming paths. For Bri-only save suggestions, collect distinct gates with existing observed-zero-HP clear results (Gate 1 requires the linked replacement form). All of Gates 1–3 cleared, with no Gate 4 clear, suggest `Bri`; otherwise list only cleared gate numbers in ascending order (`Gate 1 & 2 4p`, `Gate 2 & 3 6p`, `Gate 4 4p`), including Gate 4 explicitly if cleared. With no verified gate clear, use `Bri Attempt`; this is not proof of failure. Repeated attempts do not remove an earlier recorded clear, and an unrecorded gate is not inferred from a later one. Counts use the union of recognized encounter participants; full observed eight-player groups omit the suffix for Bri-only names. Report download naming is unchanged. The historical selection is never used to name a live save. The naming-only activity observations do not change damage/healing accounting, ordinary reconstruction, atomic save behavior, existing files, or Companion evidence.

**Session naming and Group Run Scheduler:** Settings → Appearance → Session Naming retains the `midir_session_naming_v1` local-storage key. Normalize missing preferences to date/time on, general run count off, daily counting, no schedules; preserve 47.b templates, weekday labels and all-days override as fallback. `sessionNameFormat.ts` defines local recording-start-based presentation rules. Date/time tokens describe the actual recording start (`MM/DD/YY`, `h:mma/p`); missing start falls back to current local time. `GroupSchedule` stores enabled, literal label, selected start weekdays, local start/end clocks, template and independent `CountRule`. Match enabled valid rules in list order with half-open windows `[start,end)`, including previous-day starts for overnight windows. Equal clocks mean 24 hours; use local calendar construction for day/week boundaries, including daylight-saving transitions (native Date semantics). Invalid or disabled rules do not match. First match overrides fallback template and default switches; priorities are editable by moving rows. Templates accept `{encounter}`, `{label}`, `{weekday}`, `{run}`, `{date}`, `{time}`; the weekday token is the actual recording weekday, and group labels are not guild-membership evidence. Date/time and run switches apply to default names only. Preview examples use sample starts and run 1, with group previews evaluated in isolation.

**Run numbering:** Fetch saved-session metadata only when the active template contains `{run}` or the default run switch is enabled; failed metadata requests omit the number with a warning. Count unique non-live saved IDs with valid starts, plus one. Daily and weekly counts use full local calendar periods, with a configurable weekly reset day and time (default Thursday 07:00). Rolling counts include starts from the previous configurable 1–168 elapsed hours through the current start. Scheduled-window counts reset for each start-day occurrence; outside a matching schedule the general scheduled mode falls back to daily. Within a matched group, filter historical metadata through the same current priority rules and count only the same group; weekly or rolling group periods can span multiple occurrences. No saved group membership, persistent sequence counter, or cross-client uniqueness guarantee is implied. Deletions can reuse numbers and changing schedules can change historical membership for subsequent numbering. Legacy 47.b fallback templates use the general counting rule (daily by default). All suggestions are manually editable; no changes to saved filenames, combat data, encounter recognition, exporters or Companion evidence.

### Minimalist Mode

Settings → Capture → Minimalist Mode enables the persistent, default-off `minimalist-mode.json` preference (`GET`/`PUT /api/state/minimalist`). Mode changes do not restart or alter capture. The normal one-second live meter cadence remains. Live chart rendering is unmounted when a damage-tracked target is active and there has been combat activity within 15 seconds; death/disappearance or inactivity releases it. New combat activity pauses again. This is a UI heuristic, not encounter completion evidence. Chart-only controls may reset when the graph remounts. The scatter chart is saved-session-only in both modes; the live backend does not currently produce the reconstructed saved-session DPS graph.

During suspension, only the periodic live `FightSummary` is marked `liveCompact` and its per-player `damageEvents` contains the first timestamped hit per skill (stable ties), for session Arcana ordering. Exact hits, skill-use groups, explicit activations, target damage, conditions, HP, death evidence and raw skill observations are retained by the original recording paths. Full live REST summaries and save/reconstruction paths do not project the hits; single and batch HTML exports read saved recordings, and exact-hit exporters/indexing reject compact live summaries. `minimalistMode`, `liveChartPaused`, and `liveCompact` are transient optional flags, not saved-session evidence. Saved review is unaffected by the current preference. No change to saved evidence schemas.

Confirmed dedicated healing packets and healing-only negative damage records are skipped while enabled; mixed signed events with mana damage retain their original raw evidence. Shield attribution is bypassed, not the raw condition stream. The session header has optional `healingIncomplete: true`, sticky for any recording during which the mode was enabled; it survives save/reload, migration, and toggling off. Existing partial healing is not deleted, but the Healing Done view is unavailable and HTML reports show an explicit warning. A new normal recording resets the flag; absent flags on legacy files retain prior behavior. Observed participant counts can miss heal-only participants. Saved damage clocks and rolling/cumulative DPS graphs exclude negative healing events in both modes, including older recordings; this corrects previously healing-dependent timeline values without editing recorded positive damage. Do not interpret the absence of healing as zero healing performed.

### Saved session organization

The saved-session drawer reads only catalog metadata. `sessionOrganization.ts` uses local-profile key `midir-session-organization-v1` with version 1, nested folder IDs, parent IDs, and session membership keyed by recording identity where available, with a filename fallback rekeyed on application rename. No physical file moves or catalog replay. Delete-folder promotes direct children and memberships to the parent, with name-conflict and cycle guards; a failed local-storage write leaves the prior state visible. Search/filters are direct-folder by default; Include subfolders expands descendants, and All sessions ignores membership. Folder-section collapse is a separate local preference. HTML drag-and-drop moves only session membership using the same validated, atomic local-storage write as the Move dialog. Root, parent and breadcrumb drop targets promote sessions, and All sessions displays every folder by full path. Batch Export and Batch Delete share a folder-scoped picker that retains explicit selections across navigation; review selected shows paths and dates. Date/schedule shortcuts replace the batch export selection within that picker scope. No folder metadata is serialized in HTML, ZIP, or hosted links.

The content filter uses exact observed catalog races, without attempt boundaries or clear claims. Abyss requires Barrier, Giga Glas or Folamh evidence (shared disciples alone retain the existing normal/basic fallback); Primeval Winter requires confirmed `7585–7587` boss evidence, Gate 4 uses its own boss/mechanic races. Mixed recordings can match several content filters. Shared Wraith and Glenn-Fahmes race evidence alone is insufficient to disambiguate. Party count is the recorded-player count, not an inferred roster. Schedule matching follows the current enabled naming schedule priority and local timestamp, including overnight windows. Batch export/delete have their own navigation and search scope; main drawer content filters do not silently constrain their selections.

### Automatic session saving

The optional host-side controller (`internal/autosave/`) consumes existing capture target timestamps, cached race IDs, presence/death and positive-max-HP zero evidence. Supported families: Bri G1–4 (G3 and G4 final triggers), Glenn's linked three phases, Crom Normal's Glas endpoint, Crom Abyss Folamh, Phantasm Queen, and Alby Shineseeker's final observed wave. Transitional forms do not qualify as clears; failed boss attempts end on recorded death/disappearance, not mere damage silence. Phase linkage uses a 30-second transition tolerance (Crom up to 15 minutes); Alby non-final wave kills do not qualify as a clear. Incomplete/missing evidence can delay or prevent auto-save; unidentified encounters are not clear triggers. A short recent-combat guard and newly observed recognized targets defer automatic rollover. Timed mode starts at the first recognized encounter; no exact wall-clock cut is made mid-fight. UI delay defaults to 30 seconds and is configurable from zero to 120; a two-second recent-combat guard and one-second polling can add a small delay. Raw live recordings and synthetic tests are separate from final report reconstruction; exact behavior for unsupported or incomplete phase evidence can differ.

Host settings (`autosave.json`) are default-off and persist independently of capture/Discord settings. `/api/state/autosave` GET/PUT validates mode, delay and interval; Apply snapshots the current browser's naming preferences for unattended use, including group/window priority, templates and run counts in host local time. Update by applying again after naming changes. Counts and family labels are derived from observed live encounter evidence, so partial or mixed recordings may have less detailed names than manual report reconstruction. The existing writer still publishes a single atomic NDJSON, updates the catalog and creates the next live recording. A FIFO logger barrier flushes preceding events; save/clear coordination serializes requests and reuses a completed save for an overlapping request. Frontend no longer issues a second clear after save. `session_saved` broadcasts compact metadata. Failure before publication retains the recording; if an explicit clear waited on a failed save, it must be requested again. No new schema or database migration. Packet processing pauses during the actual final write and may fall behind if a new fight begins immediately; this is not a zero-loss capture guarantee. Manual saves remain possible during combat; the browser is not required for automatic saving. The separate report bot is not part of this program.

## 5. Damage, boss HP, and mechanic selection

- **Enemy source identity:** the Damage Graph, HTML export and Companion filters distinguish boss and minor-enemy attack sources from party players. Numeric-looking source names alone are insufficient: a non-boss source must match a recorded target **entity ID**, with a non-player race and spawn/HP evidence. Example: Glenn Gwyllgi race `7544`; older logs may use a different numeric entity ID as its display name. Recognized boss Race IDs also support corroborated historical name fallbacks. Unverified IDs remain unclassified. See `enemyScatter.ts`.
- **Boss only** includes damage to the recorded boss entity IDs; **All targets** includes applicable non-boss targets within the encounter window. Never treat all-target damage as boss damage. Incoming enemy-origin attacks are not player damage and must not enter Companion achievements.
- A logical encounter may stitch more than one physical boss phase into a normalized HP track. Preserve raw per-entity and per-phase HP histories as well as combined view data. Missing precise timestamps, recipient IDs, or phases cannot be rebuilt from the display.
- **Gate 1 (Vertrag):** `7600 → 7601` forms one attempt; select all attempt targets (`group_gate1_all_<first entity ID>`), both boss forms (existing `group_<first entity ID>`), or either form. The all-target selection uses recorded spawn times within the attempt, bounded by the next Bri boss; unpaired replacement entities are not attached. Menu totals and downstream scoped queries use the same entity IDs. The 100→50→0 presentation is a normalized boss-HP interpretation. Giants remain outside boss-only damage. See `front/src/utils/gate1Encounter.ts`.
- **Gate 3:** Shard groups use HP-family and timing heuristics; they are not confirmed mechanic timestamps. See `front/src/utils/reportEncounters.ts` and related utilities.
  - Portable Gate 3 halo visualization is an observational aid: group by the existing boss attempt and 80/60/40 HP-family and timing classifier, then show only halo entities with a recorded HP sample `maxHp > 0` and `currentHp <= 0`. Unconfirmed spawns remain in the original data but do not appear as defeated halo markers. The marker round/color is reconstructed from separated spawn-time clusters (currently >=7 seconds), not from a verified rotation packet; do not imply an authoritative wipe/clear event from this. Up to 15 halo spawns may be observed in the 40% phase while a successful mechanic requires five actual zero-HP observations.
  - In the Gate 3 *all-target encounter window* only, exclude Shards positively matched to the Gate 3 attempt but not assigned to the recognized 80/60/40 mechanic groups. Exclusion is per recorded target ID inside target-attributed scatter buckets; un-attributed older buckets cannot be selectively edited and are retained as recorded. Boss-only and full-session totals and the embedded raw Companion hit evidence are not rewritten.
  - Halo contribution leaderboards use recorded per-player/per-halo `damageByTarget` data; percentages use the sum of attributed player damage and are not inferred from halo HP. A halo lacking contribution evidence can still be shown when zero HP is observed.
  - Player header damage fill uses `100 × player.damage / max(view.players[].damage)`, clamped to 0–100%; if no positive damage exists, all fills are zero. It is based on total damage in the current exported view, not DPS or percent of party damage. Minimized players remain in that view's denominator; manual ordering and display masking do not change it. The existing Arcana header paint (solid or mixed gradient) is limited to the filled portion, with a dark unfilled track and independent text/controls. This is viewer-only; the original payload fields are unchanged.
  - Player ordering is initialized by descending recorded DPS and a manual order persists when selecting other encounters; minimized player reports have compact restore buttons below the visible reports. Skill high/low hit tooltips use precise `damageEvents`, while hit-count tooltips use the aggregation's recorded hit count. Missing precise hit data yields unavailable individual-hit rankings, not reconstructed values. All-target encounter headers show `all-target DPS (boss-only DPS)` on the same attempt duration; boss-only headers show only boss DPS.
- **Glenn Bearna:** Reverie `7585` is a standalone 100%→10% boss encounter. Reverie `7586` (100%→60%) and Winter Tyrant `7587` (60%→0%) share a second, continuous health track. The combined boss-damage view retains all three entity IDs; individual phases remain selectable. See `glennEncounter.ts`, `reportEncounters.ts`, `glennMinorEnemies.ts`.
- **Glenn opening:** Cailleach `7575` is a separate 100%→90% HP checkpoint, **not** a 0-HP defeat. Her entrance barriers (`7546`–`7549`) are opening mechanics; a split-party side may not be captured. Icicle Sprites (`7539`, `7583`) are ordinary minor enemies, not mechanics. See `glennOpening.ts` and `glennMinorEnemies.ts`.
- **Alby Shineseeker:** No final boss. Each run starts with Vampire Bat `195000` / Country Rat `195001`, then Skeletons `195002`–`195004`, Black Wizard/Ghost Armor `195005`–`195006`, Gargoyles `195007`–`195008`, and final Cichol’s Followers `195009`–`195011`. Run boundaries are inferred from fresh first-wave bat spawns. `final-wave-defeated` requires observed zero HP and death flags for **all recorded** final-wave Followers; this is not an authoritative dungeon-clear packet. See `albyShineseeker.ts`.
- **Crom Bas:** Irusan `193364`; final boss Completed Glas `193358` **or** Giga Glas `193359`, whichever was recorded. Merch Diafol `193355` is an Irusan mechanic. Glas Disciples (red `193438/193442`, blue `193439/193443`, white `193440/193444`, yellow `193441/193445`, plus recognized variants) share **one mechanics group**; none contributes to boss HP. Disciples appearing before Glas are not automatically Glas mechanics. See `cromEncounter.ts`, `mechanicGroups.ts`.
- **Run boundaries:** separate observed boss attempts by entity/time. NDJSON does **not** provide a guaranteed dungeon-instance ID; minor-enemy runs or gap-based *combat segments* can be inferred but must not be presented as confirmed instances. See `instanceMinorGrouping.ts`.

### Pet-origin evidence and display labels

Pet-attributed damage is still counted under synthetic skill ID `9999` and
credited to the owner for player totals. When an appearance record supplies a
pet entity's Race ID and owner, the live aggregator can preserve `petRaceId`
and `petName` on the recorded hit. Saved-session reconstruction may recover
those fields where the original entity appearance and attacker evidence exist.
Scatter target-hit groups keep the pet identity separate even when multiple
pets contribute to a one-second bucket. See `aggregator.go`,
`httpHandlerSession.go`, `summary.go`, and `scatterTargets.ts`.

The skill breakdown uses the combined label **Pet / Summon Effects**. A
recognizable individual scatter hit may show its recorded pet race name;
otherwise the event label is **Pets**. This is descriptive context, not
proof of a pet summon, an applied debuff, or a stack/refresh count. The
Companion receives available pet identity evidence without a new status-effect
inference. The display-only label definitions are in `petLabels.ts`.

### Owned entity identity and condition sources

Saved replay preserves recorded identity evidence from entity appearance events (EventId 1) and identity-only combat-entry cache snapshots (EventId 12). The latter use the appearance record's ID/name/race/owner/entity-type fields but carry no HP or conditions and do not constitute a new summon. At combat entry the logger records current observed owned entities and explicit pet type 2 (including those without a known owner), within the existing combat-recording gate. Snapshots are lower priority than ordinary combat events and can be omitted under queue pressure. Normal appearances during combat and existing rollover snapshots remain available. Old NDJSON needs no migration or new packet decoder: re-export to recover its recorded appearances. Missing or dropped source appearances cannot be reconstructed from name or race.

Both individual HTML and batch ZIP embed the following additive object fields in `companion` (version remains 1):

- `ownedEntitiesSchemaVersion: 1`; `ownedEntityEvidence: "recorded" | "unavailable"`. Recorded indicates the replay searched saved events, not that every pet was captured; an empty array is no observed identity evidence.
- `ownedEntities[]`: `entityId` (exact decimal string), `name` (recorded custom entity name), `raceId` (number or null), `raceName` (registry label or null), `ownerId`, `ownerName`, `secondaryOwnerId`, `secondaryOwnerName` (string or null), `entityType` (recorded code, 2 for pets), `ownershipAmbiguous` (boolean), `firstObservedAt` and `lastObservedAt` (seconds relative to the same session origin, possibly negative), `evidence: "recorded-entity-identity"`. Names are supplemental; unknown names remain null. First/last observation times are not summon, despawn or continuous presence intervals. Repeated matching observations coalesce, distinct identities stay separate. Same entity ID with conflicting owner/race/type evidence is explicitly ambiguous.
- `damageHitEvents[]` retains the original owner-attributed `playerId` and existing pet-race breakdown; when raw pet identity is available, add `petEntityId`, `petOwnerId` (null when conflicting), `petEntityName` (custom name). Existing `petRaceId` and `petName` retain race ID and race label; unknown race names are not guessed. Incoming exact damage records carry the same optional fields. Do not count these as additional hits.
- Condition interval `attackerId` is still the original source ID, not a rewritten owner ID. Go adds exact string `attackerEntityId` beside the legacy numeric field in its interval JSON for the frontend. The exporter uses this exact decimal ID; unsafe legacy JS numbers without a precise string become null rather than a fabricated ID.

Join the condition's `attackerId` to `ownedEntities[].entityId`, then use an unambiguous observed owner ID matching the appropriate player identity. Keep primary and secondary owners separate; secondary ownership is not proof of a player caster. The array is session-wide context even in selected-target/player reports because an excluded player or pet can apply a condition to a selected target. It includes non-damaging pets and despawned pets, not merely damage contributors. Multiple pets of the same race/name never collapse across entity IDs; unknown or conflicting ownership remains unassigned. Do not infer a debuff application or buff duration from a hit, appearance, or identity. Previously suppressed refreshes or missing condition events cannot be recovered by this identity addition. Raw events, grouped damage totals, and existing condition uptime reconstruction are not changed for historical logs. New identity snapshots can recover ownership previously missing from new recordings.

### Player HP and Veil of Life observations

Player health is independent of outgoing/incoming damage and boss HP. Saved
replay reads ordinary entity appearances (EventId 1), HP updates (10),
condition enables/disables (4/5), disappearances (2), and new cached player
combat-entry baselines (13) before collapsing the condition interval history.
New capture retains changed player HP/max HP values from public stat updates
(28/30/31), without the enemy HP threshold or throttle; unchanged tuples are
discarded. Enemy sampling and the existing damage and live healing meters
remain unchanged. Cached baselines are bounded by the existing combat gate
and available queue capacity; they describe the latest observed cached state,
not an independently timed server snapshot. Ordinary maximum HP remains
BaseHP + AdditionalHP; stat 31 is not overshield.

HTML and bundled HTML add `companion.playerHealthSchemaVersion: 1` and a
`health` object on each selected `companion.players[]` row. Join by the
existing exact string `entityId`. No change to Companion v1, report identity,
damage calculations, or existing encounter schemas. The optional manifest
`dataSchemas.playerHealth: 1` identifies this additive evidence.

- `hpEvidence` and `overshieldEvidence`: `recorded` or `unavailable`, independently. Recorded means at least one valid observation (not complete coverage).
- `hp[]`: `time` (seconds relative to encounter/session origin, may be negative), `timePrecision` (`second` or `millisecond`), `currentHp`, `maxHp` (numbers or null), `source` (`appearance`, `stat-update`, `combat-baseline`, `disappear`). Negative HP is preserved, as is explicit zero. Invalid or absent pairs are null, not 0.
- `overshield[]`: same `time` / `timePrecision`, `active` (boolean or null), `capacity` (SBBV, nonnegative number or null), `damageReduction` (SBBDDR, fraction 0–1 or null), `attackerId` (exact decimal source ID or null), `source` (`appearance`, `combat-baseline`, `condition-enable`, `condition-disable`, `disappear`). A recorded removal or condition-list absence yields inactive/zero; unavailable state yields null. A known active shield may have unknown capacity or reduction. A cached baseline uses tracked condition state, not an inferred new shield cast. No shield amount is added to ordinary maximum HP.

Use the newest observed state at or before a replay position, preserving
array order for timestamp ties. Do not apply damage a second time to an
observed HP value, infer a shield consumption amount from damage, carry known
values through an explicit unavailable/disappear point, or infer the exact
post-hit state from a last-known observation. Percentage is calculated by the
consumer from valid HP / Max HP, with display clamping separate from the raw
value. The same selected players' session-wide observations remain available in
selected-target reports for encounter-window projection; no unselected player
health is added. Private display masking has the same limitations as earlier
reports. Older logs can be re-exported without migration; missing stat packets,
previously throttled updates, missing appearance/condition records, and
deduplicated identical-condition refreshes cannot be recreated. Legacy
timestamps use seconds. New HP, appearance, disappearance and condition
records carry millisecond timing where observed; the existing condition
debounce may align a rapid replacement's disable and enable. Same-time
replacement records are ordered evidence, not proof of a period with no shield.
The existing Minimalist Mode healing completeness flag is unchanged; this
state evidence is not a measure of shield generation or healing totals.

### Encounter-scoped Arcana evidence

- The legacy `PlayerStats.talentName` and the saved-session summary Arcana are player/session-level hints. A player may use multiple Arcanas between distinct encounters in one recording; these hints must not be treated as authoritative encounter classifications.
- Frontend target selections resolve Arcana from recorded per-target skill breakdowns and explicit skill observations with the selected target ID. Whole-session views enumerate every detected Arcana; if multiple are present, display a neutral mixed classification. Unsupported selections remain unknown.
- Portable HTML report `views[].players[]` now includes `arcana` and `arcanaEvidence`, with view-specific colors. Boss-only views use exact recorded recipient entities. All-target encounter windows use timestamped damage hits and explicitly recorded skill activations, not the full-session talent name. Without timestamp evidence, a window cannot assume an Arcana.
- Companion v1 keeps its existing player `arcana` field (a single identity or null) and adds optional `arcanaEvidence`; `encounters[].playerArcanas[]` supplies the per-player identity for a recognized encounter's boss entities. A mixed or unsupported scope yields null for its single Arcana field. These are identities derived from observed skills, not verified activation counts. The Arcana registry comes from the backend's bundled `talents.json`.
- Encounter boundaries reconstructed from target entities remain inferential; when multiple Arcana families are seen in the same selected scope, report a mixed classification instead of silently selecting the first or last.

- Mixed-Arcana display: full-session player bars and exported report headers use smooth, evenly spaced gradients for two or more observed Arcanas. Timestamped hit/use records establish first-observed ordering where available; older summary-only sessions retain recorded skill ordering. Gradients are not estimates of Arcana damage, time, or activation share. Scoped encounters retain their independently resolved identity and solid color.

The Go and frontend Arcana registries share `static_data/talents.json`. Resonant Litany is `59009` (from `skills.json`); it is now Harmonic Saint evidence for recorded hits, explicit uses, and verified actor-attributed action observations under the existing full-session evidence rules. Healing and overshield rules are unchanged. Existing exported HTML and compact saved header labels are not rewritten; reopen/re-export or regenerate old summaries when appropriate. Manual leaderboard rescans can refresh cached attribution; scoring and DB schema versions are unchanged.

### Incoming damage selection and display

The app uses the selected target/group's exact member IDs to filter incoming attacker/skill aggregate keys, recomputing totals independently of the outgoing damage denominator. Live and saved replay use decimal entity ID plus skill ID keys (not rounded numeric IDs or attacker names). Portable exact-instance views apply the same identity scope and intersect explicit export selections; all-source attempt views retain time-window filtering. No raw capture or evidence schema changes.

### Dungeon wave / Queen recognition

Fahmes Ruin uses recorded `121xxx`–`126xxx` stage-local race families for stages 1–6. Five sequential level spawn groups are inferred per recorded stage. For a complete 150-enemy stage, five chronological groups of 30 prevent delayed enemies from collapsing or suppressing the level selector; partial captures retain timing-based segmentation. This is a stage-specific heuristic supported by the combined recording, not an authoritative level-transition packet. Waves inside a level may overlap, so wave-specific timing is not asserted without packet evidence. Each stage can be entered independently. Normal Phantasm Queen `191681` and Temptation's Path Queen `195012` are confirmed. `191699`, `191724`, `191803`, `193551`, `193709`, and `193723` are unverified candidates and require contextual dungeon evidence; possible outfit replacements are additional raw entities of one logical Queen, not independent clears.

#### Cross-dungeon race ownership and Phantasm boss-room summons

In combined sessions, Phantasm Wraiths (`191684`) share a race with Crom Bas minor enemies. The Phantasm run detector owns its recorded Wraith entity IDs before Crom minor combat-segment reconstruction; the Crom folder, UI group, and target-selection resolver consistently exclude those entities. Fahmes Stage 5 remains identified from its own `125xxx` races, not from the coincidental Wraith race.

Normal Phantasm spawns Succubus Fiends (`191698`) and Wraiths (`191684`) after the Queen (`191681`) appears. A bounded post-Queen window (at most 300 seconds, ending sooner at a following Queen or Fahmes stage) includes known boss-room Fiend/Wraith races (`191683`, `191684`, `191698`) under a separate **Boss-room Enemies** selection. Earlier mobs remain **Minor Enemies**. Both selections contribute to the unique run-wide total without changing the Queen-only boss damage/HP. This is a chronological inference; the original export does not encode authoritative room boundaries. The older Temptation's Path four named Succubi remain a separate mechanics selection.

#### Recognized boss-originated scatter sources

The portable HTML report keeps enemy outgoing attacks separate from party damage. Boss-source labels resolve from exact encounter entity IDs first, then recorded target entity IDs with verified boss Race IDs. For historical sources with a numeric display label but no retained entity match, the numeric value may be interpreted as a boss Race ID **only if that race is independently observed in the same session**. The fallback labels the boss race, not an invented encounter attempt. Candidate Succubus Queen outfit/event IDs are excluded from standalone recognition unless the Phantasm encounter detector independently accepts them. Numeric entity IDs alone are never evidence of enemy ownership. These rules do not rewrite raw damage packets, the players cache, or Companion source IDs.

#### Crom Bas Abyss and Bri Leith Gate 4

`races.json` identifies Midir the Lost (`7615`) and Folamh (`193810`) as recognized bosses. Both retain separate boss-only selections; Gate 4 Shards of Solace (`7616`–`7620`, `7622`) retain provisional minor grouping. Do not assert unverified phase mechanics or synthetic clears.

Abyss run recognition in `abyssEncounter.ts` requires observed Abyssal Barrier (`193814`), Giga Glas (`193809`) or Folamh (`193810`) evidence. Shared room candidates (`193800`–`193808`, `193811`–`193817`) are not unconditional difficulty IDs. With competing normal/basic evidence, contextual ownership compares distance to recorded engagement intervals; ambiguity/ties favor normal/basic. Shared Disciples alone retain the existing normal/basic fallback. Only recorded target evidence participates; unengaged appearance-only barriers not in TargetStats are not inferred.

Inactivity gaps greater than 15 minutes initially partition combat using engagement end times; a boss-only Folamh retry can join the previous anchored run across a break unless competing difficulty evidence or a new pre-boss anchor intervenes. Repeated barriers, a new Glas after existing Glas or Folamh, or competing difficulty evidence start new groups. Midpoint assignment of pre-barrier rooms is approximate rather than based on an instance token. Boss-free groups remain selectable without inventing boss HP, defeat or clear.

Barrier, Giga Glas and Folamh's Apparitions (`193811`–`193813`) are intermediate enemies, not minor mobs or boss HP evidence. Barrier and Glas belong once to the first Folamh attempt; Apparitions belong to the most recently started Folamh (first if earlier). Individual enemy, attempt and run scopes share exact recorded entity membership. Unverified race `193818` remains unassigned.

#### Intermediate enemy report evidence

Optional `views[].abyssEnemies` is presentation data, not a new evidence schema. It carries individual string target IDs, instance labels, session-relative engagement start/duration in seconds, `total` damage and `contributions[]` (player ID, name, color, damage, DPS and skill totals) per instance; scatter resolves exact hit events by target ID from `damageHitEvents`. No exact hits means the scatter explicitly says unavailable. The boss-only views retain Folamh-only damage; run totals include all associated enemies. Barrier and Glas are assigned once to the first attempt; apparition instances are associated to the most recently started Folamh. New pre-boss anchors and competing difficulty evidence split runs. Run boundaries are inferred without an instance token. Race 193818 remains unverified.

## 6. Standalone reports and bundles

The report currently displays **Damage Scatter & Boss HP**. It has one encounter selector and a separate Boss only / All targets option, player-only chart filters, and **Cleared / Attempted** labels. The old Skill Use Timeline UI and enemy-origin chart checkboxes were removed; their raw analytical evidence was not intentionally deleted.

**Portable report interactions:** On touch screens, a two-finger pinch changes the chart time window, a one-finger drag pans it, and a tap inspects the closest visible scatter marker. Skill DPS, highest-hit, and hits/min values use dark report-styled detail popovers on hover, keyboard focus or tap; the same popover presents per-halo contribution details. Highest-hit popovers list up to five exact hits, the average of available in-scope individual hits, then the lowest. Selecting a skill highlights every available exact damage-hit event from that player/skill in the currently selected target scope; selecting a top/lowest hit adds a second marker at its exact millisecond timestamp and focuses the scatter window. Each hit carries an optional original per-player `eventIndex` in the report JSON for stable selection, including equal damage values. When individual-hit evidence is absent, skill selection can still outline associated aggregated scatter buckets, but does not invent exact hit values, rankings or timestamps. Gate 3 displays compact halo markers with adjacent top contributors, no center label, and inferred rotation colors. Gate 1 reuses the halo panel for observed 70% and 25% giant waves, with zero-HP-confirmed targets, scoped contributor totals and detail popovers. Wave assignment is the established spawn-order inference, not verified location or phase timing. No giant damage is excluded from the ordinary all-target view. These interactions do not alter recorded damage, boss HP, attribution, saved NDJSON or the separate Companion v1 payload.

**Pall of Ruination overlay:** The expanded skill panel of each player with encounter-scoped Harmonic Saint evidence includes Show/Hide Pall of Ruination. The chart shades the union of the existing `companion.targets[].conditions` intervals for condition ID **803**, identified by `static_data/conditions.json`. The embedded interval times are seconds relative to session start; intersect them with the active view, exclude the same excluded targets as the view, limit boss-only views to the boss entity IDs and selected-target exports to the exported target IDs, then convert to view-relative seconds. Overlapping/touching intervals merge; invalid, zero-length or missing intervals are not substituted. The overlay means Pall was recorded on at least one in-scope target, not necessarily every target or an individual Saint's cast. Saved interval ends may be clipped by recording/target-window boundaries; no fixed ten-second duration, inferred relic duration, or ownership is added. The chart starts with the overlay off; changing view resets it. All Saint controls in the same view toggle the shared overlay. No condition data means the control is disabled, not proof of zero casts. Touch scatter inspection pins a viewport-clamped tooltip until the next tap, gesture, view redraw, outside interaction or Escape; burst chart touch-release events no longer immediately dismiss their hit detail. Original Companion evidence and bundle schema are unchanged (exporter version increments). Existing exported HTML must be regenerated to receive updated viewer code.

**Download naming:** Standard single HTML reports and batch ZIPs use `MM DD YY Encounter Family` in the same local time zone as the saved-session list. The earliest successfully exported recording supplies the date; a batch of Bri Leith gates uses `Bri Leith` once. Distinct recognized families, or a mix of recognized and unidentified reports, use `Mixed Encounters`; wholly unidentified exports use `Combat Report` / `Combat Reports`. Missing timestamps fall back to saved-session metadata, then omit the date. Classification reuses existing encounter/run recognizers, respects single-report target selection, and never uses editable session titles as evidence. The ZIP member names, embedded titles, Companion payload and Personal Bests exports are unchanged. Top halo tags use a dedicated CSS class rather than the report totals grid, preserving stacked name/share rows and their existing detail popovers.

**Batch selection:** Use `batchSessionSelection.ts` with the compact saved-session catalog and the shared local date-range resolver also used by historical rankings. Calendar ranges are inclusive by recording start with optional open bounds. Scheduled ranges apply to the matched window start day, not the actual recording day; use the first valid enabled current naming rule, with the existing overnight and equal-clock semantics. Select all matching windows or a specific group/start pair, excluding live and invalid timestamps and deduplicating saved IDs. No title parsing or historical group membership is assumed. Refresh metadata on dialog open; a stale catalog disables quick selection until refreshed. Applying matches replaces the selection; the manual picker sorts by descending recording start, with subtle local-calendar date dividers following visible search results (not schedule anchor dates). Unknown timestamps remain selectable in a separate group. The autocomplete slot exposes an unknown-typed value; validate it as a string recording ID before computing a date divider. Manual edits and existing Split/Private reconfirmation remain available. Applying scheduled selection snapshots the active filter and naming preferences; ordinary date selection or reopening the dialog clears that context. The outer ZIP name uses the first and last successful scheduled window start dates, recognized encounter family, and configured group labels (distinct labels joined with ` + `). Revalidate successful reports against the snapshot using their loaded recording start (saved metadata fallback). Manual edits within scope retain scheduled naming; any successfully exported out-of-scope recording restores ordinary naming. No run number is inferred for a batch. Unsafe filename characters are replaced; empty or overlong label sections fall back to `Scheduled Runs`. Internal report paths, payload and schema are unchanged.

**Split Report and Private:** Use `reportPlayers.ts` for eligible players and canonical scope. Multi-player exports add sorted unique `playerIds` to scope, with null `playerId`; Companion v1 session metadata uses `scope: selected` plus `playerIds`. Private display metadata contains selected `privatePlayerIds` and masks rendered names by encounter Arcana while preserving original names in JSON; no evidence or recording identity change. Both options work independently for single and batch exports; batch selection resolves character names to recording-local IDs. See the bundle specification for importer compatibility.

**Session bundle interoperability:** Bulk export produces one universal ZIP of complete standalone HTML and root `manifest.json`; native raw DEFLATE (method 8) is used when available and smaller, otherwise STORE (method 0). The original 49 data-only option is retired; the v1 manifest schema retains its payload enum for backward compatibility. Manifest v1 is independent of Companion and the existing v1 evidence streams. The exact uncompressed HTML is retained for independent and embedded viewing. Saved recordings have additive stable `recordingId` metadata: random once at new save, or a deterministic normalized original-event SHA-256 for historical recordings. Identity is independent of filenames, export times and scope; scope and payload hash distinguish variants/revisions. Export metadata is additive and does not modify existing Companion fields. SHA-256 hashes are optional when Web Crypto is unavailable; ZIP CRC remains present. No export writes to historical recordings. Explicit migration preserves event bytes and identity. See [bundle specification](SESSION-BUNDLE-SPEC.md) for exact paths, hashing, identity normalization, consumer validation, and legacy limitations; see [verification](SESSION-BUNDLE-VERIFICATION.md) for actual tests and pending integrated checks.

**Ordinary HTML Time Shift overlay.** The existing `timeShift` stream
is used without schema changes. In an expanded player panel, Show Time Shift
is rendered only when a recorded status interval intersects the selected view
or a use/zero-length status observation occurs within it. Use the report's
`companion.session.startUnixSeconds` and view-relative start/duration to clip
absolute evidence to the encounter. A precise activation within one second of
an interval start can refine that start; the interval end remains the recorded
condition end. Merge overlapping display bands, use the player's scoped Arcana
color, and display recorded use points as dashed markers. A use without status
duration is a marker only: never substitute the derived 40-second classification
interval. Recorded condition ends may reflect existing reconstruction bounds
when a removal event was missing. Labels respect Private masking. Multiple
players can be toggled independently; switching encounter/scope clears the
selection, and hidden/filtered players do not display bands. The overlay is
pointer-transparent and does not intercept scatter inspection. Historical saved
sessions can be re-exported if skill 58005 or condition 487 evidence was recorded;
existing exported HTML requires regeneration.

### Shared icon atlas

The existing `/images/` routes serve standalone native-size PNGs for exact aliases reconstructed from the shared Companion atlas. The registry and overrides remain authoritative. The leaderboard exporter continues to embed actual fetched PNG bytes as data URLs; comparison context icons and ordinary HTML/ZIP evidence are unchanged. No exported viewer requires atlas files or a Midir installation. No evidence schema change. See [Icon atlas verification](ICON-ATLAS.md) for matching, fallback and verified removal scope.

### Discord delivery

Discord sharing wraps the existing standalone HTML or CSV bytes in a ZIP; batch sharing reuses the universal session bundle without modifying its manifest or report evidence. A single or leaderboard ZIP contains the existing named HTML (ranking ZIP contains CSV). Ordinary local exports are unchanged. No scoring, database or Companion schema bump is involved. Scheduled private shares omit user-defined schedule labels from the outer filename to avoid accidental disclosure. Participant summaries reuse the existing observed participant rules and export scope. Only confirmed recognized clears receive checkmarks; repeated gates are counted separately rather than inferring complete dungeon clears across recordings. Private names are replaced by recorded Arcana labels or Unknown Arcana; if any included recording masks a character the consolidated summary masks that character throughout. Private display masking does not anonymize embedded HTML evidence. Leaderboard exports have no Private selection and retain their existing names.

The backend stores named destinations in `discord-webhooks.json` beside its working files, writes through a temporary file, and exposes only IDs and labels. The `/api/discord/destinations` GET and `/api/discord/send` POST routes permit same-origin local/LAN clients; destination creation, removal and test are loopback-only. Validate actual peer, literal private/local host and port, custom request header, Origin and Fetch Metadata before parsing. Only HTTPS `discord.com` webhook URLs with a validated token path are accepted, redirects and proxies are disabled, and Discord errors never expose URLs. No bot or hosted viewer. The LAN is a trusted boundary, not an authenticated user system: any device that can access the Midir API locally can send to saved destinations. Do not port-forward Midir. Webhook credentials are plaintext local configuration and must not be distributed. Delivery uses multipart ZIP, `wait=true`, disabled mentions, bounded attachment/message sizes, and one concurrent request. The local ceiling is 100 MiB; Discord may impose a lower limit. No auto-send, auto-retry or automatic multi-message splitting. Download the prepared ZIP even after failure; select fewer sessions for oversized batches. The browser progress indicator tracks transfer to the local backend and then awaits Discord confirmation, not precise upstream transfer progress.

### Temporary report links

See [setup and privacy](REPORT-SHARING-SETUP.md). The optional Go proxy stores local service configuration and best-effort filename metadata in `share-links.json.history.json`, never shares the upload secret with browsers, and allows host management and opt-in trusted LAN uploads. The host settings fetch the authoritative active list on entry and refresh, filter expired entries, and support search, copy, open and revoke. Local filename metadata enriches only the corresponding service and ID; older/bot-created links still appear from the Worker without it. No new public listing or deduplication. The standalone Worker exposes authenticated management and random-ID, expiring read-only landing/view/download routes; the downloaded HTML and iframe body are the original exported bytes. The landing page alone supplies the header, escaped Open Graph summary and expiry. Report iframes use a sandbox and a restrictive content security policy, with inline JavaScript/styles and embedded data images enabled but no same-origin privileges. Standard single HTML and session-bundle ZIP uploads are supported; CSV is not hosted. Local/Discord formats and Companion payload are unchanged. Private session exports are blocked from hosting because display masking retains identities.

#### Batch share links

Batch export uses the same manifest and ZIP bytes for local download, Discord attachment and hosted multi-report collection. Service v2 validates the ZIP structure and manifest, stores one private object, and serves selected HTML entries with the existing report sandbox policy. See [Report Sharing Setup](REPORT-SHARING-SETUP.md#batch-share-links).

## 7. Player music buff intervals

The existing NDJSON condition enable event (ID 4), condition disable (ID 5) and entity appearance snapshots supply song state. The publisher already retains changed normalized metadata; volatile `SBT` is excluded by existing normalization. The music-only `recordMusicApplication` closes a previous interval at a changed metadata observation and begins the replacement at that timestamp. Unchanged metadata refreshes retain a contiguous interval; same-second replacements use the latest observed value, because condition event timestamps have second precision. No other song is removed by inference. Explicit observed disable events and existing combat-window clipping define the interval ends. Missing disable packets may leave a condition represented up to the window end; no fixed song duration is assumed. The recorded DisableAt field is not used to predict expiry in this reconstruction. Raw events, identity, damage, skill-use evidence and other condition semantics remain intact.

| ID | Song | Interpreted numeric metadata |
|---|---|---|
| 680 | Battlefield Overture | `MCMBAMAX` maximum attack; `MCMBBD` bonus damage |
| 192 | Vivace | `LSMA` magic attack; `MFCP` casting speed; `MCMLSSBBD` bonus damage |
| 193 | March Song | `SPDPC` player movement multiplier; `(value − 1) × 100` |
| 681 | Enduring Melody | `MCMPD` defense, `MCMPP` protection, `MCMPMD` magic defense, `MCMPMP` magic protection (provisional labels/units) |

The existing `companion.players[].conditions` fields (`conditionId`, session-relative `start`/`end`, `metadata`, `attackerId`, `evidence`) are unchanged. The shared decoder in `musicStrength.ts` preserves BFO/Vivace numeric percentages, converts March Song movement multipliers to percentage increases, and displays Enduring Melody protective fields as recorded numeric values without a percent suffix. Missing values are unknown; do not treat as zero. The viewer clips intervals to the current encounter and zoom viewport, allocates tracks from actual simultaneous overlap, and displays one selected player's timeline at a time. Three simultaneous songs are supported; additional observed overlaps are not truncated. The control is inside the expanded player breakdown; the chart uses the same horizontal coordinates as the damage scatter. Private reports use masked display labels in the timeline and its tooltips. Older NDJSON logs can be re-exported to recover recorded replacements; previously exported HTML and missing event evidence cannot be repaired retroactively.

### Interpretation and presentation

Two supplied historical recordings contained `SPDPC` and `SPDPET` on condition 193; observed player multipliers 1.6188 and 1.735 convert to 61.88% and 73.5%, consistent with the user-confirmed in-game buff ranges. No direct tooltip screenshot was supplied. Only `SPDPC` is interpreted for display. Condition 681 contained `MCMPD`, `MCMPP`, `MCMPMD`, `MCMPMP` alongside regeneration fields. The protective labels follow the apparent metadata identifiers; exact stat units and tooltip correspondence remain provisional. Do not attach a percent suffix or infer a damage formula. Pet movement and stamina/mana regeneration are omitted from interpreted metrics, not removed from recorded metadata or Companion evidence.

The live condition view retains its highest-uptime metadata selection; the ordinary HTML timeline shows individual recorded interval strengths; burst context uses duration-weighted known values clipped to the selected window, excluding ambiguous overlapping or missing metadata. Enduring Melody retains four independent numeric metrics in comparison JSON but renders one row with Def / Prot and MDef / MProt pairs. Missing fields show `?`, absent song `—`. The existing 5 percentage-point significance threshold applies only to percentage metrics; Enduring Melody presence differences may be material, but no numeric threshold is established for the provisional protective fields.

BFO `MCMBBD` and Vivace `MCMLSSBBD` are direct percentage fields verified in supplied session metadata: for example BFO 77.008141 / 7.700814 and 92.259567 / 0; Vivace 76.397865 / 7.639786 and 91.162399 / 0. Do not derive bonus damage from song strength, bard identity, Arcana or boolean flags. Explicit zero is known; missing or conflicting metadata is not zero. All interpreted strength metrics share the existing dashboard, timeline and window-weighted known-coverage decoder. No capture changes.

## 8. Personal Bests — scoring and storage

Opening Personal Bests reads stored rankings and lightweight status; it does not scan or score saved recordings. Explicit Update indexes new/changed recordings, Rebuild stages a replacement transaction, and historical searches use isolated workspaces. The dedicated SQLite index stores per-recording winners and exact source signatures; NDJSON remains authoritative. See [Leaderboard database](DATABASE-REFERENCE.md#persistent-leaderboard) for migration, API, live guard and recovery.

The burst algorithm uses positive, timestamped `players[].damageEvents` and a
rolling 10,000, 30,000 or 60,000 ms window. **Only hits with an exact target entity ID belonging
to a positively recognized boss encounter count.** Damage to adds, mechanics,
other enemies or unrecognized targets does not contribute. Linked boss forms
within a recognized encounter can contribute to the same scoring window;
there is no separate entity-by-entity ranking requirement. A bossless run,
such as Alby Shineseeker, produces no eligible boss burst.

A player cannot change Arcana during a single recognized encounter. Arcana-
specific damage-hit skill IDs and explicit skill activations observed **anywhere
within that encounter's time bounds** establish its Arcana, including for earlier
shared-skill or pet damage to the boss. A different encounter in the same
recording may establish another Arcana. Conflicting or missing Arcana evidence
for a boss encounter is not guessed; in multi-boss report encounters with
conflicting evidence, independently evidenced boss intervals can still qualify.
Timing and boss membership use the existing `findReportEncounters` recognition,
not a new Race-ID-only heuristic. A ranked burst measures **damage, not uses
or casts**. Older recordings with insufficient target attribution or Arcana
and hit evidence may contribute no eligible burst.

**Leaderboard-only passive exclusion:** Redoubled Offensive (58009),
Blast (58100), Flare (58101), and Veil (58104) are excluded before selecting
each eligible duration window and counting scored damage/hits, on both boards. An
excluded-only window cannot create a record. Retain actual in-window boss hits
in comparison HTML and `burst-data` as `excluded: true`, using a grey body, red
ring/slash and normal player-color center in the overlay and previews (normal
skill color in detailed individual charts). Excluded skills are omitted from
analytical comparisons, not ordinary session reports, capture, or Companion
combat evidence. Do not normalize scores for short encounters or downtime.

**Time Shift.** The bundled registries identify skill 58005 and
player condition 487. The existing precise observed activation stream supplies
use timestamps; the condition stream supplies recorded intervals. For every
recorded use at t, reserve the full half-open interval [t, t+40000 ms), even
when the recorded condition ends earlier. A candidate [start, start+durationMs)
with ANY overlap belongs exclusively to `with-time-shift` (**TS Burstboard**).
Otherwise it belongs to `without-time-shift` (**Leaderboard**). A window
starting 35 seconds after use qualifies for TS Burstboard; a window starting
exactly 40 seconds after use does not, absent other overlapping TS evidence.
A window ending exactly at the start of the TS interval also does not overlap.
Use the full nominal candidate duration for classification, even if the
recognized encounter ends sooner. Score only the eligible boss hits in that
candidate, with all existing boss/Arcana grouping and passive rules.

For older recordings with condition-only evidence, use the recorded active
interval, capped at 40 seconds from its start; a zero-duration condition is
a one-ms classification point. A condition starting within one second of an
explicit use is treated as the same evidence (condition timestamps retain
second precision) and cannot extend the exact 40-second use span. Merge
overlapping/touching classification spans. No recorded use/condition defaults
to Leaderboard. These are evidence-based classification rules, not a guarantee
of complete capture; out-of-combat uses or absent packets may be missing.
Neither remaining charges nor actual cooldown resets have a verified mapping.

Index/scoring version **7** invalidates older scoring indexes. **Update Leaderboards**
reindexes saved sessions; do not numerically migrate old scores. Retain the best
eligible hit-anchored window per recording/player/Arcana/category/duration and rank each
board separately. Historical date searches use the same independent categories
without changing the primary index. Export one category at a time, with the
board identified in HTML and CSV. Both categories may contain different windows
from the same recording; no particular window is scored in both.

**Time Shift export contract.** In ordinary `data` payloads, additive
`timeShiftSchemaVersion: 1` and `timeShift` array entries contain `playerId`
(string, recording-local), `usesAtMs` (sorted unique absolute Unix ms),
`conditionIntervals` (recorded [start,end] absolute ms pairs), and
`classificationIntervals` (merged derived half-open absolute ms pairs).
Include each selected player, including empty arrays. Preserve original
`skillUseEvents`, `skillObservations`, conditions and combat payloads. Manifest
`dataSchemas.timeShift` is optional version 1. Scope and privacy behavior are
unchanged. Comparison-only `burst-data` adds `timeShiftSchemaVersion: 1`,
`timeShiftCategory`, `timeShiftLabel`, `scoringVersion: 7` and each player's
`timeShiftCategory` and `timeShift` object. That object is limited to evidence
relevant to the winning window, retaining untrimmed timestamps including
pre-window uses. Do not interpret it as full recording evidence. Companion
should distinguish recorded evidence from classification envelopes, and must
not infer actual charges or resets from the latter.

### Duration indexing and comparison payload

`BURST_DURATIONS` is `[10000, 30000, 60000]` in ms. `computeSessionBursts` resolves assigned boss hits/encounter Arcana and recorded Time Shift evidence once per player, then sweeps each eligible duration independently. Each index record has exact `startMs` and nominal `endMs`; their difference is the duration. Per-recording winner keys include normalized character, Arcana, category and duration. Same half-open, eligible-hit-anchored selection/ties as the earlier fixed-duration scorer; do not sum across encounters or normalize short encounters. Cache/index scoring version 7 intentionally invalidates older caches and requires a manual Update Leaderboards. No live work is introduced. Version 7 changes the available durations, not the existing 30-second score rule.

`rankBurstRecords(index, arcana, category, durationMs)` defaults to 30,000. For **individual Arcana**, every duration must use that Arcana. For **Mixed only**, choose across Arcana independently at each duration. One row per normalized character on the application table, ordered by the active sort duration (30s initially); absent records are dashes and sort after records with eligible scores. Session and recording-date columns describe the active sort duration. All-time and historical boards remain independent; a 10s record can be ordinary while its overlapping 30s/60s candidate belongs to TS Burstboard. A missing winner in a category is not replaced with a winner from the other category.

Comparison-only HTML `burst-data`: root `players`, `analysis` and `windowSeconds:30` remain the 30s view; `durationSchemaVersion:1`, `roster:[{key,name}]` (normalized name key and display name), and `durationWindows` with keys `"10"` and `"60"` each hold `{players, analysis, windowSeconds}`. Each included `ComparisonPlayer` declares `windowSeconds`, actual `arcanaName`, exact source `sessionId`, `sessionStartMs`, `startMs`, independent rank, damage/hits, exact relative events, context and Time Shift evidence. Any page can have fewer players or no players when eligibility is absent; missing is not zero and no synthetic record is emitted. All windows share the root board/date range. `songOfTuan` preserves that winner's recording-player history with stable recording ID where available, independently of window length. Do not assume the three wins share one recording or Arcana; do not count three windows as three completed runs. Old single-duration reports remain readable by their existing viewers. Ordinary `data` and universal session bundles have independent evidence contracts.

All three durations are included when explicitly exporting selected players, with one saved-summary read per unique winning recording and verification of every winner plus source file signatures. Changed sources require explicit update/review; range exports do not mutate primary index. Viewer duration switches reset zoom, selected skill/hit and other duration-local state; player selection order, player colors and Charts/Compare view persist, including selections temporarily unavailable. Context durations and full-coverage checkmarks use the nominal active duration; actual observed intervals remain encounter-clipped. In a 10s report the highest-damage 10s view is the whole burst. Longer views search 10s segments throughout the selected duration and offer the exact highest-damage subwindow; a 60s report includes full 0–60s timelines. Mixed keeps concise similarity analysis across the entire selected duration. No inferred skill uses/casts, charges or cooldown advice.

Historical ranking CSV now uses long form: `Rank, Character, Arcana, Window Seconds, Damage, DPS, Observed Hits, Session, Recording Start (ISO), Burst Start (ISO), From (inclusive), Through (inclusive), Time Zone, Time Shift Category, Song of Tuan Evidence (JSON)`. Each duration is independently ranked; only eligible records are emitted, with the actual winning Arcana, source and evidence per row. Read/verify all source summaries before download. Prior CSV headers `30s Damage`/`30s DPS` were fixed-30s and do not apply to v7 long-form files.

### Historical searches

An explicit **Search / Update Range** builds a disposable SQLite workspace. Either
local calendar bound may be blank; both dates are inclusive, implemented as
[start-of-first-day, start-of-day-after-last-day) to support daylight-saving
changes. Scope is the saved-session listing's original start timestamp (including
its existing historical filename fallback), not file modification time, save time,
or burst time. A recording crossing midnight belongs to its starting day; no
within-recording burst clipping or patch-version detection is attempted. Sessions
with missing/invalid dates or live/non-NDJSON IDs are excluded. The search uses
ordinary saved-session storage, not an alternate history folder.

All qualifying per-session/per-character/per-Arcana winners are considered before
ranking, so an out-of-range all-time best cannot hide an earlier lower score.
Reuse only matching current file signatures from the current primary index; re-read uncached or
changed sessions serially. Missing/deleted recordings cannot leak into the new
index. The range scan never changes the primary index, session files, or live paths; it uses the same current scoring version as the primary leaderboard.
The date inputs are drafts until an explicit search. Errors leave previous
results available, and partial scans are labelled incomplete and cannot export
until successfully refreshed. Back to All-time discards the temporary index;
changing Arcana uses the same historical workspace. Explicit player selections
are retained across date searches where those players have eligible records.

Range comparison HTML uses the existing exact-hit verification and embeds an
optional `dateRange: {from, through, timeZone}` in `burst-data` (blank strings
mean open bounds; local calendar dates use YYYY-MM-DD). The subtitle and embedded data identify the applied period. Leaderboard HTML and CSV download names use `ArcanaInitials PlayerCount Leader|TSBurst M D YY` with a local export date (e.g. `AS 5 Leader 12 9 26.html`), `Mix` for Mixed, one character for personal comparisons regardless of history size, and distinct exported characters across durations for CSV. The historical range remains in the report or CSV contents. Before comparison export, check the current list of
in-range file signatures; changed sources require a range search rather than
updating the primary index. A burst mismatch invalidates range export until an
explicit fresh read. Ordinary all-time comparison data remains unchanged.
**Export Ranking CSV** saves the current selected-Arcana snapshot with ranks,
damage, DPS, observed hits, session name, ISO timestamps and applied range/time
zone. It reads and verifies each winning saved recording before download; update the range if a source changes.
CSV string cells are quoted and formula-like inputs neutralized. This is a
leaderboard export, not a new Companion combat-data schema.

### Interactive comparison viewer

Select up to eight distinct characters (top five initially selected in the application) for a multiplayer export; selecting one offers personal performance comparisons. Read full saved summaries and verify each exact winner against the current indexed revision and file signatures; failed verification requires explicit update or range rescan, never silent substitution.

The original recording start (`sessionStartMs`, absolute Unix milliseconds), rather than indexing date or burst start, supplies date context. An unknown recording date is not guessed; the displayed date is not proof of a game patch identifier.

The report aligns each player's **own** winning window to its own
0–duration x-axis. Each card contains the verified leaderboard rank, damage, DPS,
recorded hit count and session name. Skill rows summarize damage, hit count and
separately observed explicit `skillActivations`; toggling a row filters the
plotted skill markers, not the total damage or ranking. Damage circles are
individual millisecond hits and diamonds are recorded explicit use markers;
no use is synthesized from hits, and no Companion `midir-companion` payload is
inserted into this *comparison-only* HTML. Mouse hover, keyboard focus, touch
tap, wheel zoom, pinch zoom, and a shared reset control operate within the
static exported report without remote dependencies.

The standalone viewer starts with all player previews in one row, none selected. Preview taps select/deselect; All/Clear controls are explicit. Selected-player full charts/skill rows and the shared overlay appear below. Compare uses the same selection, filters the pair list, and recalculates shared sequences using additive `analysis.sequenceEvidence` (per-player skills and recorded gap pairs in ms; not activations). Declare unique skill abbreviations with full-name key. Skill table highlights material hit-count differences, condition table replaces duplicated prose; the requested grouped context is visible and other allowlisted conditions remain in the payload but are not rendered. Retain existing payload notes for compatibility.

### First-open selection cue

Comparison-only HTML starts on Charts with no selections. One card at a time receives a player-colored border pulse, left to right, 650 ms per card. After two full cycles of an untouched initial visible Charts page, select up to the two highest-ranked eligible players for that duration (rank, not card position) in rank order, rendering overlay and full skill panels below. A manual card click/touch, All/Clear, Compare navigation or duration remount permanently cancels automatic selection for the open document. Clearing/deselecting all players on Charts resumes the pulse indefinitely without auto-selecting. Hide the cue while selected, on Compare, or while document hidden; remount aborts old timers. Reduced-motion preference uses a static sequential outline instead of glow animation. No browser storage is used; a newly loaded document starts fresh. Evidence, root schema, score version 7, source identity and session bundle version remain unchanged.

### Personal performance comparison

When one character is selected, the history API returns the best distinct source recordings in the selected Arcana/Mixed, board and historical scope for each duration, with at most five entries. See `DATABASE-REFERENCE.md` for revision, source signature, known and replay-derived recording ID deduplication and exact-window verification. The comparison-only payload adds `personalComparison:{schemaVersion:1,playerKey,playerName}`. Entries retain the real `name`, `sessionId`, timestamps, actual Arcana, combat evidence and `songOfTuan`. Additional fields: `comparisonId` (`personal-<seconds>-<rank>`, unique within this report), `selectionKey` (`rank:<rank>`, shared across durations only for UI continuity), `displayName` (`#<rank>`), and optional `recordingId`. Root `roster` describes rank slots rather than characters only in this mode. Analysis labels use ranks; underlying identity is unchanged. Duration windows are independent: the same rank may represent another recording on switching tabs. `comparisonMode:'mixed'` and the existing similarity-only behavior still apply to Mixed. Do not infer new recordings, characters or achievement credit from rank slots. Regular multiplayer comparison payloads, historical ranking CSV, ordinary session exports and bundle contract are unchanged. Scoring v7 and DB schema v1 are unchanged.

## 9. Descriptive comparison analysis

**Descriptive comparison rules.**
- Analyze damaging hits only. Explicit activation markers are still available
  in the chart/evidence, but do not participate in comparative findings or skill
  frequency. Do not estimate casts or provide cooldown/rotation prescriptions.
- Compare raw hit counts and damage, median noncritical hit strength and sample
  sizes, in either direction irrespective of rank. Count differences of at
  least two hits and 25% of the larger count, or exclusive skill choices
  accounting for >=10% of either player's own burst. Report material first-hit
  order reversals even once (shared skills with >=10% damage share on either
  side). Simultaneous hits are tied, not artificially ordered. For adjacent
  and three-distinct-skill sequences, collapse consecutive same-skill hits
  only for transition analysis, break ambiguous ties, use gaps <=3 seconds,
  and report frequency differences with the same count threshold. Median gap
  differences require >=2 samples each, >=750 ms and >=25%. Up to eight shared
  triples across all selected players are ranked by participation and count,
  not leaderboard rank. No implication that one order is optimal.
- Prioritize damaging skill-pattern differences. Secondary strength findings
  still appear for >=30% individual supported skill differences or >=20% in
  the same direction across at least two and a majority of supported shared
  skills. Without pattern differences, report >=20% strength differences.
  Comparable skills account for >=5% of either own scored burst. Prefer median
  noncritical damage with >=2 samples each, otherwise average damage per hit;
  >=3 hits each support the latter for secondary feedback. No gear recommendations
  or projected damage gains. Similar damaging mixes/frequency with substantial
  strength gaps can receive constructive feedback, not an execution grade.
- Compare explicitly allowlisted combat-relevant player and boss conditions
  (`burstConditions.ts`), not cosmetic/progression/unknown conditions. The
  allowlist is intentionally extensible, not an exhaustive damage formula.
  Absent condition history counts as zero active coverage, per product policy.
  Unknown numeric strength remains unknown, not 0%. BFO uses MCMBAMAX; Vivace
  uses LSMA/MFCP; March Song uses (SPDPC − 1) × 100 for walk speed, and Enduring Melody uses the recorded protective fields (provisional mapping). Use
  duration-weighted known music values and recorded coverage; do not treat
  conflicting overlapping values as known. Compare recorded active seconds rather than percentages of hits or
  time. Add `activeMs` to comparison-only player/target condition entries;
  preserve `percent` (player coverage or boss hit exposure) as separate evidence.
  Clip to the selected winning window and recognized encounter end; target durations
  additionally clip to the lifespan of exact boss entities receiving eligible
  hits. Union overlapping intervals across those entities, never adds. Merge
  explicit alias IDs 912/913 into 912 before counting coverage or exposure;
  do not merge unrelated equal names. A recorded interval with zero exposed
  hits can have nonzero duration. Missing history remains zero recorded coverage;
  absent/late removals and second-level condition precision remain limitations.
  Music strength differences >=5 percentage points with >=5s known coverage
  both sides and duration differences >=3s qualify as material. Recorded song
  presence differences may also be material without assigning a numeric strength.
  The comparison uses exact grouped durations; old contexts lacking
  grouped evidence cannot establish a group duration. Never convert historical
  boss hit exposure to seconds. When hit strength
  differs but recorded condition context is comparable and boss race matches,
  report a likely gear/build difference; gear itself is not verified. Different
  or unknown bosses remain a contextual distinction. No causal damage model.
- Preprocess each player's skill stats, noncritical medians and ordered hit
  patterns once; reuse them for all pairs and shared sequence summaries.
  Condition context construction and sorted exposure sweeps are separated
  from pairwise comparisons. Analysis occurs on export, not during capture.

### Grouped combat context

Comparison-only `context.groupedConditions` adds `{key, activeMs}` entries,
formed by unioning clipped intervals across the explicitly listed member IDs
and scopes in `burstConditions.ts`. It is not a new damage formula, source
attribution mechanism or ordinary session schema. The raw per-ID context
entries, target hit exposure, music evidence and original recording remain
available. Scope-specific mappings are:

- Boss: Purrling 912/913; Pet Lightning 392/504; Pet Amp 716/721;
  KartRider Balloon 594/598; Physical Debuff 182/351/1164; Magic Debuff
  1092/351/1165; Brio Protection 1093 and Magic Protection 1094 separately;
  Pall 803; enemy Aspect of Might/Fortification/Swiftness/Focus/Reversal
  511–515 separately. Generic condition names do not establish a specific caster
  or skill origin (including Fateweaver, pet variants and generic debuffs).
- Damage Amp unions player Death Mark Damage Increase 437 with target Support
  Shot 129 and generic Increased Damage Taken 1166. Death Mark 426 alone is
  not counted in this group.
- Player: Physical/Alchemic/Magic Increase 1016/1045/1046/906/1150, and player
  Aspects 511–515 separately. Cross-scope and same-scope overlaps count once
  per group. Smokescreen can contribute to both physical and magic categories;
  categories are not additive. Mappings are based on bundled condition names
  and the requested group definitions, not newly verified live packets.

Only these groups and BFO (MCMBAMAX), Vivace (LSMA, MFCP), March Song and Enduring Melody strength
are rendered in the comparison table; groups absent for both sides are omitted.
Music strength rows never show uptime or a checkmark instead of a known
percentage or protective value. A recorded song with no recognized numeric metric is shown as `?`; an absent effect is `—`. A checkmark is reserved for an exact full
nominal window duration, not rounded near-full coverage or a shorter encounter.
Partial durations are seconds. There is no redundant condition list or delta
column; material differences are highlighted in the two player columns.

The comparison context rail defaults to compact embedded representative game icons and expands to reveal effect names. On narrow displays it stacks above the main analysis. Pet debuffs (Purrling, Pet Lightning, KartRider Balloon) and both Brionac effects collapse to one row only when every member has full-window recorded coverage on both sides; otherwise individual rows retain missing or partial coverage. BFO groups attack and bonus damage; Vivace groups magic attack, casting speed and bonus damage when both primary metrics have known full-window coverage on both sides, otherwise splits into individual rows. Bonus values retain separate numeric meaning and unknown markers. Partial known numeric coverage is labelled separately from song uptime. Icons do not prove originating skill or caster. 

#### Fateweaver

Enemy and player groups are independent. Only Might (511), Fortification (512), Swiftness (513), and Reversal (515) participate in comparison. Focus (514) remains in raw/grouped context evidence but not comparative findings. A scope with recorded evidence on either side uses the bundled Fateweaver skill icon (58011) and one row if each side has either four exact full-window durations or four absent durations (including full vs absent). If a side has mixed, partial or unknown durations, display all four aspects separately. Both-absent scopes remain omitted. 

### Comparison ordering

Preview positions and player colors retain original export order. Selected-player detail cards, overlay legend, pair choices and comparison columns follow insertion order of the selection; deselect/reselect appends the player. Select all retains already selected order and appends remaining players in export order. The canonical embedded pair analysis is unchanged; reversing a displayed pair swaps its skill and condition side fields (including presence and sample counts) and negates signed condition deltas. Named descriptive findings retain their original explicit player labels. Skill and total damage gaps show absolute values, colored by the leading player with accessible lead labels and neutral ties. Selection order and damage-gap presentation do not alter scoring or ordinary evidence.

### Aligned ten-second hit patterns

`burstSegments.ts` searches independently over each player's already-selected winning window, at 500 ms start increments from 0 to durationMs − 10,000 inclusive. Each candidate is exactly 10,000 ms, half-open. One-second buckets retain all scored hit counts and damage; known positive skill IDs contribute one observation per occupied skill/bucket, so repeated hits inside that second do not inflate matching. Excluded passive hits and explicit use markers never participate. Unknown/zero skill IDs contribute to displayed scored totals but not similarity. Inside a bucket there is no inferred ordering, including ties. Weighted ordered bucket alignment maximizes shared distinct skill IDs across paired buckets within one second of each other's relative position, matching each bucket at most once. Require at least three matched observations and 40% normalized overlap (twice matched divided by combined observations); ranking multiplies overlap by min(1, matched/6) to discount sparse matches, then prefers higher matched count, smaller start-offset difference, and earlier canonical starts. Search resolution is approximate, not exhaustive at exact millisecond boundaries. Return the closest supported pair, then greedily at most two additional matches with no overlap on either player's timeline. No forced matches, no inferred casts/cooldown/gear conclusions, and no effect on ranking. Matching uses skill/time evidence, not damage, and is performed only during comparison export using per-player preprocessed buckets.

The additive `analysis.pairs[].segments` list carries `{a,b,matched}`; each side has relative `startMs`, `endMs`, `hits`, `damage`, `observations`, and ten `bins` with `skills: [{id,hits}]`, `hits`, `damage`. Pair reversal swaps both segment sides without reselecting. Timeline labels reference the player's own winning window. Additional matches use page-style controls. The raw comparison events remain authoritative; this derived summary is not Companion rotation evidence.

### Mixed boards and comparison mode

`Mixed` is a view category, not an actual Arcana or a stored index record. Select each normalized character's greatest existing eligible per-Arcana result, independently for ordinary and TS boards, using the original damage/tie rules. Missing or conflicting Arcana evidence remains ineligible, as do unrecognized bosses and excluded passives. Historical searches query the isolated workspace and Mixed CSV rows carry their actual winning Arcana. 

Mixed comparison HTML has `arcanaName: "Mixed"`, additive `comparisonMode: "mixed"`, and unchanged actual `players[].arcanaName`, exact hit streams, conditions and Time Shift fields. `analysis.pairs[].mixedMatches` records `{a,b,timing,damage}`; each side is `{id,name,damage,hits}`. Only positive, timestamped scored hits within [0,durationMs) and named skill IDs > 0 are considered. Each candidate skill must contribute at least 5% of its own player's scored total. Timing requires at least 3 hits per side spanning at least 2s, smaller/larger hit count ratio >=0.75, and mean absolute difference of five nearest-index elapsed-time quantiles <=2500ms. Damage similarity requires smaller/larger skill totals >=0.8. Greedily choose up to three one-to-one matches per criterion by similarity then smaller total damage contribution (descending), then IDs; deduplicate identical pairs. No forced match, inferred activation, skill equivalence, damage model or rotation evaluation. Mixed leaves detailed skills/notes/trends/segments empty or absent in derived analysis; full charts, individual skill rows and compact context remain. Pair display respects selection order and unsigned color-coded damage gaps. Same-Arcana category analysis is unchanged.

### Arcana selector layout

The Personal Bests selector uses one equal-width grid track per category in a single row, with container-width breakpoints at 650 and 1100 CSS px for icons, icon/initials and full names respectively. Full accessible names and titles are retained at all widths; the Mixed category has a chart icon. Selection and scoring behavior are unchanged.

### Comparison readability and local sequence evidence

The current pair has a dedicated boxed skill key with the declared shorthand, name and available local skill icon. The skill table switches from compact labels to full names when its actual analysis column reaches 720 CSS px. Notes and one-second bins retain compact labels. On explicit export, fetch only selected skill registry raster assets from the local `/images/` endpoint, with a bounded timeout and text fallback on failure. The optional `skill-icons` JSON script contains validated embedded data URIs; the standalone viewer never fetches assets. No new external dependency.

Each individual-Arcana pair adds `analysis.pairs[].peak: {a,b}`, where each side has the same `BurstSegment` shape as an aligned segment. Compute independently per player over scored positive hits inside [0,durationMs), using candidate starts at 0, exact hit timestamps clipped to durationMs − 10,000, and durationMs − 10,000. A sliding half-open [start,start+10000) window selects maximum damage, earliest candidate on exact total ties; bins reflect the exact winning interval. The closest supported alignment is initially selected, additional supported matches and highest damage are independently accessible by buttons. If alignment is unavailable, highest damage is the sole default mode, with no alignment claim. Mixed keeps its concise similarity analysis, not a detailed sequence/segment comparison.

`analysis.patternEvidence` is per-player `{firstHits: [[skillId, relativeMs]], occurrences: [[commaSeparatedSkillIds, [[fromMs,toMs],...]]]}`. First-hit order uses recorded tied timestamps without forced order; transition and triple spans use exactly the same consecutive-skill collapse, gap cutoff and tie handling as existing pattern findings. Pair `patternFindings` carries `{noteIndex,skills,kind}` referencing the canonical note and either first-hit or ordered sequence evidence. Shared sequences reuse the selected-player evidence. The viewer offers individual previous/next and centered view-all cards, with recorded counts and local timelines below the selected finding. Reversal swaps peak/segment sides and uses stable player indices for evidence. These are derived descriptive views, not activation or cooldown evidence.

## 10. Embedded evidence interpretation

### Song of Tuan recording evidence

Condition registry ID **1124** identifies Song of Tuan. Ordinary single, target-scoped, Split/Private and bulk ZIP session HTML already carry it under `companion.players[].conditions` (and `companion.targets[].conditions` for recorded target intervals), with the existing `conditionId`, session-relative seconds `start`/`end`, string-or-null `attackerId`, `metadata` and `evidence` contract. Player filtering still respects export scope; private masking is display-only. Legacy standalone Companion JSON uses the same builder.

Leaderboard HTML (`burst-data.players[].songOfTuan`) and historical ranking CSV (appended `Song of Tuan Evidence (JSON)` column) now carry the same additive object:

```json
{
  "schemaVersion": 1,
  "conditionId": 1124,
  "scope": "recording-player",
  "timeUnit": "seconds",
  "timeOrigin": "unix",
  "evidence": "saved-condition-intervals",
  "recordingId": "recording-00000000000000000000000000000001",
  "playerId": "123",
  "intervals": [{"start": 1790000000, "end": 1790000040, "attackerId": "456", "metadata": "SBT:8:123456;"}]
}
```

Illustrative synthetic values. Intervals preserve the saved player overall-condition summary bounds (absolute Unix seconds), not clipped to the winning window. All valid intervals are kept in source order, with no merging or synthesized applications. The saved summary may itself be clipped to recording bounds; it is not raw packet history. `recordingId` is null when unavailable; do not infer stable identity from a mutable filename. Empty `intervals` means no usable recorded interval, not verified absence; missing object in older exports means the additive stream was not exported. `attackerId` and metadata retain existing saved-summary semantics; neither proves who performed a skill, buff strength, or achievement completion. Do not decode or interpret `SBT` without evidence. Never award or deduplicate whole-run achievements solely from a burst comparison or ranking CSV. Join to full session evidence using recording identity and recipient ID; do not count the same history twice across board categories, scopes or export revisions.

CSV loads each unique winning recording only on explicit export, revalidates each exact winner and checks range file signatures before/after the reads. Failed reads or verification abort export rather than replacing evidence with an empty row. No primary index mutation, cache/scoring change, condition display change, session bundle schema change or capture change.

### Skill evidence interpretation rules

1. Prefer **explicit use** (`0x6988`) as use evidence, but validate repeat behavior per skill before counting casts.
2. Use numeric outer opcodes `0x7926` (31014) and `0x7936` (31030) as **actor-attributed combat-action evidence** when `actorVerified: true`, `actionType & 0x02` and a nonzero observed skill ID support it. The parsed actor is `playerId`. Use the actual Arcana allowlist (not general talent skills); mixed/full-session identity is available in `arcanaEvidence.status` and `.names` even if scalar `arcana` is null. Support-only players may have valid evidence without positive damage. Do not treat each subpacket as a distinct cast.
3. Use typed `0x9093`/`0x9095` signatures as **candidate identity / timing clues**, not proof the addressed player cast the skill. Deduplicate repeated effects using contextual evidence, not a global one-row-one-cast rule.
4. Correlate hits by player, skill, target, and time only when those fields are known. A former 30-second matching window was an **experimental visualization heuristic**, not a verified algorithm for Companion cast counts.
5. Do not backfill events missing from older NDJSON logs; an older report lacking `AtMs`, `EventId: 8`, or `EventId: 11` cannot acquire that evidence without new raw capture analysis.

## 11. Verification and outstanding limits

- **Source-based:** typed candidate slots and exported fields above were checked against `portableReport.ts`; recording gates and attribution behavior against `eventPublisher.go`. Packet interpretations are not proof of new live-game behavior.
- **Sample regression:** one historical fixture distinguished Dynavolt Smash all-target 10,513,142 from known boss damage 3,245,377. These totals are fixture-specific, not a specification.
- **Regression expectations:** Run frontend logic tests, type-check and build the frontend, run Go tests, then re-export representative new and old sessions when changing the report contracts. Browser interaction, Companion import, clear/attempt status, HP phase reconstruction, and buff/non-damaging skill attribution still require recording-backed validation.
- **Known blind spots:** recipient-versus-caster ambiguity, repeated effect messages, missing world-object-addressed effects, incomplete older timestamps/targets, inferred dungeon segments, and partial encounters.

To inspect an export, open the HTML in a browser and read `JSON.parse(document.getElementById('data').textContent)`. Treat stream counts as **observations** until their event semantics have been tested for the relevant skill.

- **Glenn HP export caveat:** Tyrant may initially report a provisional 100% spawn snapshot before the settled ~60% phase appears. The linked HP chart excludes that artificial reset. Raw per-entity HP observations remain unchanged in Companion metadata.

## 12. Documentation and release conventions

- Only `README.md` and `CHANGELOG.md` belong at the project root as Markdown documentation. Place all other project documentation and documentation-only schemas in `docs/`, with imported reference material in `docs/reference/`. Keep the project license and third-party notices alongside their licensed code. Source, runtime schemas, build scripts and test fixtures stay in their functional directories; do not create additional scattered documentation. Maintain the consolidated `DATABASE-REFERENCE.md` for database contracts.
- Before packaging every release, scan for misplaced documentation, verify relative documentation links and source/test/build references, and run `node scripts/check-documentation.cjs` from the project root (also included in `npm test`). Keep the existing README documentation index current. Do not create separate release notes or handoff duplicates in the source root.

- Maintain one concise cumulative `CHANGELOG.md`, grouped by functionality, with numbered source references at the bottom. Treat release suffixes as file organization, not release-note sections. Keep the cumulative branch feature list, merging related work into current behavior; do not append checkpoint histories, superseded experiments, routine build commentary or separate release notes. Each feature bullet must cite an existing numbered source note.
- Update the existing technical section for changed packet, scoring or export behavior. Preserve exact evidence semantics, schema/identity compatibility, maintenance commands and uncertainty. Keep verification outcomes and reproduction instructions in the relevant verification/storage/atlas document, not the README or changelog. Record what actually ran and what remains untested.
- Keep README user-facing and parser-specific contracts in this reference and the bundle specification; do not include standalone consumer-project handoffs. Imported third-party source documentation may remain under `docs/reference/` when needed to reproduce verification. Use fictional names and neutral fixtures/examples; never embed private recordings or identifiers in distributed tests or documentation without approval. Private report masking is display-only.
- Deliver cumulative archives. Synchronize the release filename, internal root, README and technical reference release identifiers, `SESSION_EXPORTER_VERSION`, its manifest test, and macOS bundle version. Keep scoring, database, manifest and evidence schema versions independent. Increment a technical version only when its contract changes.
