# Companion integration — Midir-64.l

## Incoming damage evidence (64.k)

Read the same HTML application/json payload as the existing exact outgoing and skill evidence. The ZIP manifest advertises optional `dataSchemas.damageTaken: 1`. New top-level additive fields:

- `damageTakenSchemaVersion: 1` and `damageTakenEvidence: "recorded" | "unavailable"`. Missing fields or unavailable means incoming event evidence is not available; an empty array with recorded means no matching observed events, not proof of invulnerability.
- `damageTakenPlayers[]`: selected recipient identities (`id`, `name`, `color`, `arcanaIdentities`).
- `damageTakenEvents[]`: `playerId` is recipient (string); `attackerId` is attributed source (string); `attackerName`, `skillId`, `skillName`, `eventIndex` (within recipient's replay event list), `atMs` (Unix milliseconds), `relativeMs` (same session origin as outgoing hits/skill observations), `timestampPrecision` ("millisecond" when recorded, "second" when reconstructed from legacy At), `damage` (HP), `manaDamage` (mana), `critical`, `delayed`, optional `petRaceId` and `petName`. A zero or missing skill ID is unknown. Do not coerce IDs to JS numbers.
- The event stream contains only selected recipients, all recorded times/sources; a selected encounter/target affects presentation, not the embedded raw stream. As of 64.l, concrete source selections use exact instance IDs across the recording, intersected with the export's explicit target scope if present. This retains incoming hits before/after the outgoing engagement clock. All-source attempt views use encounter bounds in session-relative seconds, inclusive recorded seconds. No schema changes.
- Never infer successful parries, blocked attacks, complete incoming attack counts or Virtue gains merely from these records. Capture excludes fully zero damage combat packets; minimalist mode suppresses healing, not nonnegative damage observations; conditions retain their existing precision. Use timestamp precision and documented condition intervals when correlating later Sacred Guardian evidence. No condition-schema changes. Existing exports need re-exporting from original recordings; old Companion readers can ignore these optional additions.

## Harmonic Saint evidence (64.j)

Include Resonant Litany, skill ID `59009`, in the Harmonic Saint skill allowlist, alongside the existing `59000–59008` IDs. This is attribution evidence under the existing verified-actor/explicit-use rules, not proof of healing or a completed cast. No new fields or schema revision. Regenerate earlier exports if they contain the evidence but lack the updated Arcana identity. The new local session folder/filter UI is presentation metadata only and is not transferred to Companion.


## Crom Abyss encounter enemies (64.i)

The standalone HTML viewer now exposes an optional additive `views[].abyssEnemies` array. Each entry contains string `id`, `label`, session-relative `start` (seconds), `duration` (seconds, minimum one), `total`, and `contributions[]` records with player ID, name, color, damage, DPS and skill totals. Exact scatter hits are resolved from existing `damageHitEvents` by target ID (not copied into a new evidence stream). Damage contribution is relative to the selected players' total against that exact entity; DPS uses its engagement interval. Existing embedded-viewer imports require no changes.

Barrier 193814 and Glas 193809 belong once to the first Folamh 193810 attempt. Apparitions 193811–193813 are attributed to their active Folamh attempt by observed engagement chronology. All retries are in one run until new pre-boss or competing difficulty evidence. No separate boss encounter records for mechanics, and no changes to `companion`, raw packet evidence, or version-1 schemas. The unverified race 193818 remains unchanged.


## Objective

Import Midir bulk ZIPs directly, eliminating the manual unzip step while preserving the exact original HTML reports for Companion's existing embedded viewer and its existing analytics. Midir 49.a produces one universal ZIP containing root `manifest.json` and standalone HTML reports. There is no JSON-only export choice. The manifest and all evidence schemas remain v1; current exporterVersion is `64.h`. No network or Midir installation is required. Companion is developed separately.

Read `SESSION-BUNDLE-SPEC.md`, `SESSION-BUNDLE-MANIFEST.schema.json` and `SKILL-AND-EXPORT-REFERENCE.md`. The universal 49.a+ specification supersedes the original 49 handoff. The schema retains `report-json` solely for historical 49 archives; support is optional and those archives cannot provide original HTML.

## Player header bars (64.h)

- Presentation-only change in the standalone HTML viewer: player-name bars are filled by the ratio of their current view damage to the highest player damage in that view. Original HTML must be preserved as before. No importer, schema, or packet interpretation changes; regenerated reports carry exporterVersion `64.h`.

## Crom Abyss run scopes (64.g)

- No schema or packet-evidence migration. The existing `exporterVersion` is now `64.g`; the 64.f skill observation contract below still applies.
- Room-only Abyss runs are inferred from a recorded Abyssal Barrier (193814) or known Folamh (193810), with contextual ownership of room enemies. Full HTML reports have per-run views; selected run/minor reports carry exact entity IDs in the existing scope fields. Barrier evidence never adds a synthetic boss to `encounters` and never establishes a clear.
- Continue consuming original target IDs and skill evidence; do not promote a barrier or a shared Disciple race to a boss. The embedded `companion.encounters` and boss-clear semantics remain unchanged.

## December 17 combat action evidence (64.f)

64.f records new combat actions from `0x7936`. Historical NDJSON can still supply `0x7926` observations when reopened and exported.

**Producer verification, December 18, 2026.** A real post-patch recording
covered all ten cataloged Arcana across players. The corrected full-party
report matched the saved recording for all 460 positive hits (including
owner-attributed marionette hits), 204 explicit uses and 1,596 player observations.
One additional recipient effect addressed a monster. The report contained
two Blow hits, 77 Flare hits and 21 Redoubled Offensive hits. Blast and Veil
were disabled for the test. This verifies saved-to-export fidelity for this
run. Companion-side import and gameplay outside this recording are separate checks.

**Compatibility details for the importer**

- A full-session multi-Arcana player can have a null scalar `arcana`. Read
  `companion.players[].arcanaEvidence.status` and `.names` for the full set.
  A support-only player can have verified action evidence with zero damage.
- In 64.f, `skillObservations[].fieldTypes` is a numeric array. Earlier real
  reports can encode it as a base64 string. For those, decode it into unsigned
  byte codes before applying the typed lookup in the skill reference. Validate
  the index, type and known skill ID. A candidate on a recipient effect
  supplies possible skill identity only. In this recording five effect rows
  gained a candidate after type decoding.
- A 64.e HTML can omit a support player's action and effects. Re-export the
  original NDJSON with 64.f to recover them. A private single-report ZIP may
  contain just an HTML file. Reuse the individual HTML importer for that shape.
  The corrected report has the same recording ID and scope. Import it as a
  revision, preserving a single recording.
- Companion QA on the corrected private sample: expect a nine-Arcana mixed
  player, a second player identified as Explosive Vanguard and a support-only
  Harmonic Saint. The EV player's four verified action observations correspond
  to two Blaze of Glory and two Relentless Thrust hits. One additional Flare
  hit belongs to that player. Do not infer four completed casts from these rows.

- Handle numeric outer opcodes `0x7926` (31014, historical) and `0x7936`
  (31030, new) as the same **actor-attributed combat-action evidence** category.
  Test the actual opcode, not the export version: mixed/legacy recordings can
  be re-exported by 64.f. The user identifies the live cutover as December 17,
  2026 at 11:00 a.m. EST (16:00 UTC); use that only for fixture selection. Do not rewrite the original opcode or treat nested
  opcode `0x7924` as an exported observation.
- In top-level `skillObservations` (schema 1), use nonzero `skillId` /
  `candidateSkillId`, `actorVerified: true`, and attacker bit
  `actionType & 0x02` for direct actor evidence; `playerId` is the parsed
  actor and `atMs` is absolute Unix milliseconds. Preserve original evidence
  and the current legacy interpretation for historical observations; don't
  promote recipient-only effects or unverified actors. Use the actual Arcana
  skill-ID allowlist for Arcana identification, never general talent skills
  (e.g. Grapple Shot) simply because an observation is actor-verified.
- Use `damageHitEvents` (schema 1) or existing normalized Companion v1 data
  as before; don't decode or decrypt packets in Companion. These exports
  contain the ordinary positive hits with the same fields, timestamps,
  critical flags, source and target IDs. Do not add the same hit from both
  streams or from alternate report views. A combat-action observation or
  damage hit is not a verified cast; retain the existing correlation,
  deduplication and uncertainty rules. `skillUseEvents` still represents
  explicit observed `0x6988` uses, with unchanged semantics.
- `exporterVersion: "64.f"` identifies the producer, not a schema migration.
  Existing manifest v1, data schemas v1, session IDs/scopes and original HTML
  import rules are unchanged. Do not reclassify historical partial sessions
  as complete merely because they were re-exported in 64.f or later.
- QA: the producer's existing session-bundle test generates
  `combat-formats.zip` when `MIDIR_BUNDLE_FIXTURES` is set. It includes
  both combat-action opcodes plus a recipient effect, exact hit/use streams,
  and a verified manifest. Import alongside older HTML/ZIP, confirm matching
  candidate identity, distinct raw opcodes, no cast inflation or damage
  double-counting, and no new Arcana identity from basic skills. Use the corrected private report for the Companion acceptance test.

## Implementation tasks

1. Extend the existing file chooser / drop handler to accept `.zip` in addition to existing individual `.html` files. Read ZIPs locally with a ZIP reader supporting STORE (0) and raw DEFLATE (8). Validate directory, unique safe relative paths, counts, sizes, CRC, and reasonable decompressed byte limits, including actual output limits. Never extract to arbitrary disk paths, follow links, or recurse into nested ZIPs. Reject encrypted or unsupported entries. A supported file can have Unicode names. No remote CDN or runtime dependencies.
2. Preflight root `manifest.json`: exact format `midir-session-bundle`, schemaVersion 1, sessionCount and sessions length match, paths resolve exactly, and the archive contains exactly the declared reports plus manifest. Validate IDs, scopes, timestamps, schema values and optional hashes. A present but invalid manifest is an error, not a legacy fallback. If absent, detect existing standalone HTML entries and apply the current HTML importer. Ignore the outer QA delivery ZIP as a nested archive; extract its sample files first.
3. For each `html-report`, decompress to original bytes. Verify CRC and optional file SHA-256 over the uncompressed bytes. Decode UTF-8, extract the exact JSON script text (`<script type="application/json" id="data">`), verify optional payload SHA-256 over the original UTF-8 text, then parse using existing data validation. Do not trim, reserialize, unescape or execute HTML during import. Confirm `exportMetadata` matches the manifest, and confirm evidence schema versions. Use existing `companion` v1 and top-level evidence streams. Do not count aggregate views twice or infer activations from hits. Skip/report retired `report-json` as unsupported if no legacy data-only path exists.
4. **Retain the original complete HTML**, not just extracted JSON. Reuse the same per-file import pipeline and persistent original-report storage used by current individual HTML import; pass the unmodified HTML to the same existing report viewer when opened. Preserve CSS, inline JavaScript, charts, skill highlighting, controls and all other viewer functionality. Do not reconstruct the report from JSON, remove viewer resources, or require companion sidecar files. Keep import parsing inert, and display reports only in an isolated/sandboxed viewing context without privileged native bridges, app-origin storage access or remote fetches. Maintain existing individual-report handling and security boundaries; verify them rather than assuming the new ZIP is trusted because it has a manifest.
5. Deduplicate by stable recording ID and scope (playerId, optional sorted unique playerIds, targetId, sorted unique targetEntityIds). Same ID/scope/payload hash is an exact duplicate; same ID/scope/different hash is a revision, not another run. Different scope is an alternate representation. Do not overwrite full-party/all-target evidence with a narrower import or count variants/revisions twice. Preserve original HTML alongside the chosen representation, including when a previous import lacked HTML. Never replace available original HTML with data-only. Compute hashes locally if absent. `exporterVersion` changes can change payload hashes without changes to damage, and ZIP compression does not change hashes. Older pre-49 exports lack durable IDs: retain the existing legacy fallback. Do not invent identity from encounter names or timestamps.
6. Commit validated entries to local storage; report imported/duplicate/revised/unsupported/rejected counts separately. Avoid reindexing duplicates. Support large batches without silently truncating or freezing the UI; use existing import progress/errors and transactional behavior. The archive is a transport container, not an alternative report format.

## QA matrix (fixture pack)

All current samples are nonempty fictional combat data generated through Midir's actual report functions, not gameplay captures. Unzip the outer fixture pack first. Import `single.zip` and `individual.html`: one identical recording/scope/payload, with byte-identical original HTML. Import `overlap-a.zip` then `overlap-b.zip`: 3 unique recording IDs, 1 duplicate. `standard.zip` and `store.zip` contain identical entries and hashes but different compression. Import either, extract each report and open independently; embedded viewer should match the individual HTML import. `one-player.zip` is an alternate scope of A, not a new run. `legacy.zip` has no manifest. `large.zip` contains 128 reports, including one 6,000-hit recording. `retired-49-json.zip` is the previous optional JSON-only format; reject clearly or import as data-only, never claim it has a viewer. Test duplicate reimports, Unicode, malformed archives, unsupported schemas, corrupt CRC/hashes, resource limits, and offline viewing. Test report controls in Companion itself (encounter selection, hit/skill highlighting, zoom, hover, mobile interactions). No actual Companion code has been modified here.

## Acceptance

One ZIP import action, no manual extraction, same original HTML viewer and analytics as individual import, stable deduplication and offline operation. Users may alternatively extract HTML files with standard ZIP tools and open them individually without Companion. See `SESSION-BUNDLE-VERIFICATION.md` for measured producer results and remaining integrated checks.

## Selected and private reports

`Split Report` supports explicit multi-player selections. A manifest/payload scope with null `playerId` and `playerIds` containing two or more sorted unique string IDs is not full-party evidence. In this case `companion.session.scope` is `selected`, with the same `playerIds`; preserve legacy all/single scope handling. Optional `reportDisplay.privatePlayerIds` is a viewer-only preference, not a change to recording identity or combat data. The original names intentionally remain in structured data. Preserve the imported original HTML including its masking; privacy variants must not count as additional recordings. See updated bundle specification and `private-split.zip` generated by the fixture suite.

## Music intervals

The standalone viewer now offers a player-specific music timeline from the existing Companion v1 condition intervals. The importer does not need another schema or sidecar. Preserve the original HTML. Re-exporting an older recording may split its previously collapsed song intervals, changing its payload hash without changing its identity/scope. Follow the existing revision rules. `music.html` and `music.zip` from the regression fixture generator exercise a private split report, three simultaneous songs and BFO 55%→62% replacement. These are synthetic data, not observed gameplay.

## Time Shift evidence for cooldown-aware Rotation Highlights

The normal standalone HTML and manifest v1 format remain compatible. The
ordinary `data` script now adds `timeShiftSchemaVersion: 1` and `timeShift`
entries, one per exported player (including empty observations). Join
`playerId` to the existing recording-local player ID, respecting report scope.
An example (fictional timestamps):

```json
{
  "timeShiftSchemaVersion": 1,
  "timeShift": [{
    "playerId": "101",
    "usesAtMs": [1790000000123],
    "conditionIntervals": [[1790000000000, 1790000030000]],
    "classificationIntervals": [[1790000000123, 1790000040123]]
  }]
}
```

All values are absolute Unix milliseconds. Convert to Companion-relative time
using `companion.session.startUnixSeconds * 1000` as needed. Use `usesAtMs` as
observed skill 58005 timestamps (deduplicated, not a count of all actual uses),
and `conditionIntervals` as the recorded condition 487 timeline, with existing
second-level precision. `classificationIntervals` are derived solely for the
leaderboard: the full 40 seconds after each recorded use, plus historical
condition-only intervals capped at 40 seconds, merged. A condition start
within one second of a use is matched to it rather than extending the span.
Do not treat the classification envelope as verified buff duration, actual
cooldown resets or remaining charges. No verified charge-count mapping exists.
Absence of an observation is not proof a charge or reset was unavailable.
Use the recorded evidence with the existing cooldown-aware logic and retain
existing uncertainty handling. Do not interpret damaging hits as casts.

The optional `dataSchemas.timeShift: 1` manifest field describes this
additive stream; old HTML/ZIPs remain valid. Keep original evidence and HTML,
existing identity/scope/revision rules and all original damage (including
Redoubled Offensive). Private display masking is not removal of structured data.

Comparison-only `burst-data` uses `scoringVersion: 7`,
`timeShiftSchemaVersion: 1`, `timeShiftCategory` (`without-time-shift` or
`with-time-shift`), `timeShiftLabel` (Leaderboard or TS Burstboard), and each
player's matching category and `timeShift` object. The latter preserves raw
observations relevant to the winning window, including uses before its start;
it is NOT full-session evidence. Comparison findings use damaging hit counts
and sequences only. Preserve original activation observations for Companion's
own deeper analysis. Do not substitute Midir's descriptive notes for rotation
advice or import a comparison as a complete recording.

Test fixture `Midir-54-TS-Session.zip` contains fictional synthetic session
reports with Time Shift evidence; `Midir-54-TS-Burstboard-Preview.html` is a
comparison-only sample. Verify individual and ZIP import, player ID joins,
relative timing, early/late overlap, condition-only historical observations,
empty/missing optional fields, privacy/split scope, and stable identity/revision
behavior. Midir-side regression and parity tests passed; actual Companion code,
actual gameplay Time Shift coverage and cooldown/charge semantics remain to be
validated separately.

## Song of Tuan achievement evidence

Use condition ID **1124** in ordinary HTML `data.companion.players[].conditions`, including Split/Private and bulk ZIP. Existing Companion v1 intervals use seconds relative to the session start and preserve metadata and attacker IDs. No ordinary importer/schema change is required. New comparison HTML `burst-data.players[].songOfTuan` and historical ranking CSV `Song of Tuan Evidence (JSON)` contain version 1 recording-player history in absolute Unix seconds; see the exact contract in `SKILL-AND-EXPORT-REFERENCE.md`. This includes saved intervals outside the winning burst, but does not make comparison HTML or CSV a complete session import. Empty history is no recorded evidence, not proof of absence. Join by recording ID and player ID; do not double-count repeated exports. No achievement rule has been added to Midir. Companion handling of the new optional comparison/CSV evidence and achievements must be implemented and verified separately. 

## Leaderboard comparison evidence

Comparison-only `burst-data` uses `scoringVersion:7`, `durationSchemaVersion:1` and retains the root `players`, `analysis`, `windowSeconds:30` as the primary 30s view. `durationWindows["10"]` and `["60"]` contain independent `{players,analysis,windowSeconds}` views; root `roster` identifies the union of selected characters by normalized name key. `players[].windowSeconds` declares the nominal duration. Each row can originate in a different recording, with its own `sessionId`, `sessionStartMs`, `startMs`, actual Arcana, rank, relative-ms events, context and Time Shift evidence. Only Mixed may change Arcana across durations; never infer missing records. Missing players are omitted from a view, not represented by synthetic zero damage. Scored events still exclude four passives; all raw ordinary damage evidence is unaffected.

`players[].songOfTuan` remains complete recording-player evidence for condition 1124, including outside the winning window; each winning source has its own recording ID and player ID. The same recording/player history can occur in multiple duration views; deduplicate by recording identity and player ID, not the number of leaderboard records. A comparison HTML is still not a complete session import. Do not infer cooldown resets from Time Shift classification intervals. Historical CSV now has explicit `Window Seconds`, `Damage` and `DPS` columns and one eligible row per ranked duration; each retains its own Song of Tuan JSON and source fields. Older fixed-30s CSVs remain historical. Companion runtime/import support for the new optional duration views and long-form CSV has not been verified. See `SKILL-AND-EXPORT-REFERENCE.md` and `front/tests/burst-comparison.test.cjs` for fixture generation.

Current comparison context distinguishes `activeMs` (recorded duration) from `percent` (player coverage or boss hit exposure). `groupedConditions` contains unions, not effect strength. Music metrics include `MCMBAMAX`, `LSMA`, `MFCP`, `SPDPC` (converted player speed %), `MCMBBD` and `MCMLSSBBD` (direct bonus damage %), and provisional raw protective values `MCMPD`, `MCMPP`, `MCMPMD`, `MCMPMP`. Explicit zero is not missing. Derived `analysis` fields (sequence evidence, pattern occurrences, aligned/peak segments and Mixed similarities) describe hits, not casts, optimal rotations or actual resets; Companion may ignore these presentation aids. `skill-icons` is presentation-only. Preserve original HTML. For exact fields and thresholds, consult the technical reference.

### Personal comparison instances

A single-character leaderboard export can include up to five independent recording winners in each duration. Optional root `personalComparison:{schemaVersion:1,playerKey,playerName}` identifies this mode. The root 30s and nested duration pages retain original `players[].name`, `sessionId`, `sessionStartMs`, `startMs`, `arcanaName`, exact hit and condition evidence and complete `songOfTuan`. New per-entry `comparisonId` is unique within the report (`personal-<seconds>-<rank>`); `selectionKey` (`rank:<rank>`) and `displayName` (`#<rank>`) are presentation only. Root `roster` describes rank slots, not separate characters, in this mode. `recordingId` is included when resolved; the existing `songOfTuan.recordingId`/`playerId` remain available. Use actual recording/player identity for deduplication, never rank, display label or comparison instance ID. Different duration winners may share a source, and a rank slot may change source between durations. The same character name can intentionally occur multiple times per page. Do not reject solely for repeated character names in this mode or count one comparison row as one completed run. Companion runtime support for this optional payload extension is not yet tested. Ordinary standalone reports and universal ZIP bundle contract are unchanged.

## Integration status

Midir does not implement Companion achievements or importer behavior. Actual Companion support for the optional comparison/duration/personal formats and Song of Tuan achievements remains unverified. The importer must retain full original HTML and respect recording identity, scope, revisions and isolation. New ordinary exports identify the current exporter release; old reports keep their original hashes and viewer. No database, atlas or other external files are needed to view reports.
