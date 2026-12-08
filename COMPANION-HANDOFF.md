# Companion 0.3.13 development handoff — Midir 54

## Objective

Import Midir bulk ZIPs directly, eliminating the manual unzip step while preserving the exact original HTML reports for Companion's existing embedded viewer and its existing analytics. Midir 49.a produces one universal ZIP containing root `manifest.json` and standalone HTML reports. There is no JSON-only export choice. The manifest and all evidence schemas remain v1; current exporterVersion is `54`. No network or Midir installation is required. Companion is developed separately.

Read `SESSION-BUNDLE-SPEC.md`, `SESSION-BUNDLE-MANIFEST.schema.json` and `SKILL-AND-EXPORT-REFERENCE.md`. The universal 49.a+ specification supersedes the original 49 handoff. The schema retains `report-json` solely for historical 49 archives; support is optional and those archives cannot provide original HTML.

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

49.b updates HTML viewer touch inspection and adds an optional Pall overlay using existing target condition 803 intervals. No importer schema changes are needed; preserve the original HTML bytes, as before. Existing exports keep their original viewer.

Midir 50 adds a temporary historical leaderboard and range-labelled burst comparisons, which remain comparison-only HTML. The universal session ZIP format and Companion v1 payload are unchanged; the exporter version is now `50`.

### Midir 51 additive export update

`Split Report` supports explicit multi-player selections. A manifest/payload scope with null `playerId` and `playerIds` containing two or more sorted unique string IDs is not full-party evidence. In this case `companion.session.scope` is `selected`, with the same `playerIds`; preserve legacy all/single scope handling. Optional `reportDisplay.privatePlayerIds` is a viewer-only preference, not a change to recording identity or combat data. The original names intentionally remain in structured data. Preserve the imported original HTML including its masking; privacy variants must not count as additional recordings. See updated bundle specification and `private-split.zip` generated by the fixture suite.

### Midir 52 music intervals

The standalone viewer now offers a player-specific music timeline from the existing Companion v1 condition intervals. The importer does not need another schema or sidecar. Preserve the original HTML. Re-exporting an older recording may split its previously collapsed song intervals, changing its payload hash without changing its identity/scope. Follow the existing revision rules. `music.html` and `music.zip` from the regression fixture generator exercise a private split report, three simultaneous songs and BFO 55%→62% replacement. These are synthetic data, not observed gameplay.

### Midir 53 leaderboard comparisons

Normal standalone reports, bundle manifests and Companion v1 evidence are
unchanged apart from the exporter version. Redoubled Offensive (58009) remains
in ordinary reports. If consuming leaderboard comparison-only HTML, `burst-data`
now has `scoringVersion: 4`; scored totals and hits exclude events flagged
`excluded: true` (the raw passive values remain visible for inspection). Do not
re-sum every raw hit or treat a passive proc as a rotation activation. Pairwise
analysis and music context are additive, descriptive fields, not full session
evidence. See the leaderboard scoring section of the technical reference.

### Midir 54 — Time Shift evidence for cooldown-aware Rotation Highlights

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

The new optional `dataSchemas.timeShift: 1` manifest field describes this
additive stream; old HTML/ZIPs remain valid. Keep original evidence and HTML,
existing identity/scope/revision rules and all original damage (including
Redoubled Offensive). Private display masking is not removal of structured data.

Comparison-only `burst-data` now uses `scoringVersion: 5`,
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

### Midir 55 — comparison-only scoring and viewer update

Ordinary full-session exports and Time Shift v1 evidence remain unchanged apart from exporter version 55. All damage (including Redoubled Offensive, Blast, Flare and Veil) remains in ordinary reports. Comparison-only `burst-data` uses `scoringVersion: 6`, with those four skills excluded from scored windows and marked `excluded: true` when retained for display. Context entries add recorded `activeMs`; target `percent` still means scored hit exposure, not duration. `analysis.sequenceEvidence` contains descriptive damaging-hit triples and observed gap pairs, not cast evidence. Companion rotation logic, import identity and manifest contracts remain unchanged; no Companion code was modified.

### Midir 55.a — comparison presentation

No ordinary recording or Companion evidence schema change; exporter version is 55.a. Comparison-only `groupedConditions` contains recorded interval unions for selected effect categories, not activation evidence or effect strength. Known BFO/Vivace metrics retain their numeric values; March Song numeric mapping remains unverified. Scoring stays v6. No Companion change required.

### Midir 55.b — song strengths

No recording, ordinary evidence, bundle schema or scoring change. Exporter version 55.b. March Song `SPDPC` is a movement multiplier in raw condition metadata and a percentage increase in comparison-only music metrics. Enduring Melody protective fields retain raw numeric values with provisional labels. Pet movement and regeneration remain in raw metadata but are not interpreted by Midir. No Companion changes required.

### Midir 55.c — context presentation and music bonus damage

No change to ordinary combat evidence or recording/bundle schema; exporter version 55.c. Comparison-only music metrics add `MCMBBD` (BFO) and `MCMLSSBBD` (Vivace), direct bonus damage percentages. Missing values are unknown, not zero. Embedded representative icons and context grouping are viewer-only. Scoring remains v6; no Companion changes required.

### Midir 55.d — Fateweaver context

Comparison presentation only: independently group full/absent Fateweaver scopes and omit Focus from comparative findings. Raw/grouped evidence is unchanged, scoring remains v6, exporter version 55.d. No Companion changes required.

### Midir 55.e — comparison ordering

Viewer ordering and unsigned damage-gap colors; additive comparison-only `analysis.pairs[].segments` contains derived aligned ten-second hit summaries, not activation or cooldown evidence. Ordinary evidence unchanged, scoring v6, exporter version 55.e. Companion need not consume this derived summary; no ordinary importer changes required.

### Midir 56 — Mixed comparisons

Mixed is a view over existing v6 per-Arcana winners, not a new Arcana. Comparison-only payloads can have `arcanaName: "Mixed"` and `comparisonMode: "mixed"`; use each player’s actual `arcanaName`, not the report heading. Additive `analysis.pairs[].mixedMatches` contains descriptive hit similarity findings, not equivalent skills, casts or cooldown analysis. Ordinary session evidence, bundle schemas and scoring v6 remain unchanged. No Companion implementation was modified or tested.
