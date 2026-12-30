# Export and regression verification

This document records representative verified behavior and reproducible checks, not a release-by-release diary. Synthetic fixtures exercise the actual exporter and scorer; they are not live-game captures. Production tests and isolated tests are distinguished below.

## Session bundles and portable reports

- Universal ZIP tests cover individual/bulk byte equality; STORE and native raw DEFLATE (including unavailable/unsupported/non-beneficial compression fallback); CRC, sizes, exact uncompressed bytes, path collisions, Unicode, manifest schema, identity/scope variants, optional hashes and 128-session archives with a 6,000-hit entry. Independent Python ZIP and schema validation passed. Historical manifest-free HTML and retired JSON-only fixtures exercise compatibility.
- Full, split, private, selected-target and batch scope tests preserve original embedded names and combat evidence; recording-local ID selection, legacy identity normalization, exact payload hashes and recording revisions are covered. Ordinary exporter baseline comparisons permit only documented additive fields and exporter metadata changes.
- Touch browser checks cover persistent tooltip, zoom/pinch, skill and hit highlighting, encounter/target filters, private labels, Pall union intervals (51s session / 27s boss in the synthetic fixture), Time Shift recorded bounds versus classification envelopes, use-only markers, independent player toggles and music replacement/overlap. Offline standalone and sandboxed Chromium passed. Direct `file://` navigation was blocked in the test environment; tests rendered exact HTML bytes through content injection. No actual iOS Safari or installed Companion viewer claim.
- Music checks cover three overlapping songs, same-second replacement, unchanged refresh, missing/invalid/conflicting metadata, known-duration weighting, recorded zero bonus damage, March Song multiplier conversion and grouped Enduring Melody protection fields. March Song mapping was corroborated by recorded player-speed ranges; Enduring Melody labels/units remain provisional. Actual Windows `TestSavedMusicApplicationReplacement` passed.
- Song of Tuan condition 1124 survives ordinary/split/private/target and bulk reports and recording-scoped comparison/CSV history, including intervals outside the winning burst. Missing evidence and source mismatch do not fabricate intervals. Achievement interpretation is outside Midir.

- **Player damage header bars:** the generated HTML renderer is tested for damage-relative widths, manually reordered panels, minimizing/restoring the top player, recalculation on encounter change, zero-damage, solo and tied players. The standalone report was checked in headless Chromium at desktop (1280 px) and mobile (390 px) widths using synthetic figures; computed fill widths matched the expected ratios, switching scopes updated ratios, and minimize/restore preserved the scale. The 64.g baseline comparison also matched all combat payload and identity fields after normalizing the exporter version. No installed Companion viewer or live capture test was performed for this presentation change. Re-export prior recordings to obtain the updated viewer.

**Incoming damage streams:** Incoming damage is additive to each report HTML JSON payload; ZIP schema is unchanged. Regression covers exact source IDs, receiver scope, millisecond/second timing, HP/mana separation, unavailable evidence, attempt filters and JavaScript syntax. See [incoming damage evidence](SKILL-AND-EXPORT-REFERENCE.md#incoming-damage-evidence) for limitations.


**Source selection:** Damage Taken source-scoping regression covers exact 64-bit IDs, identical attacker names, group membership, scoped HP/mana totals, missing sources, explicit export target intersection and full-session restoration.

### Measured archive sizes

Identical synthetic report/manifest content, uncompressed bytes and paths, with lossless compression applied at export (49.a baseline):

| Sample | STORE bytes | DEFLATE bytes | Reduction |
|---|---:|---:|---:|
| Three sessions | 206,128 | 60,085 | 70.9% |
| 128 sessions (one with 6,000 hits) | 10,040,895 | 2,622,211 | 73.9% |

Not a compression CPU or real-library performance benchmark.

## Leaderboard scoring and comparisons

- Independent brute-force scorer: 360 cases across 120 synthetic recordings and all three durations, including half-open boundaries, nominal Time Shift overlap (1ms, exact 40s endpoint and condition fallback), both board winners, passive exclusion before selection, missing durations, short encounters, Mixed-only cross-Arcana selection and historical isolation. Peak 10s selection: 100 brute-force cases. Historical date tests include America/New_York, Europe/Berlin and UTC.
- Descriptive hit tests cover tied/reversed first hits, frequency/strength thresholds, prepared/direct pair parity, interval unions and aliases (including Pall with no exposed hit), missing coverage, irrelevant conditions, grouped context and zero versus missing strength. Segment tests include a 12.5s shifted match independent of damage, sparse rejection, half-open boundaries, non-overlapping secondary matches and reverse-pair parity. Mixed matches cover hit timing/frequency, similar damage and no-match cases.
- Standalone/sandboxed mobile comparison checks cover selection order, unsigned color-coded gaps, player-colored excluded markers, compact icon rail and grouping, skill key and icons, local pattern occurrence timelines, highest-only fallback, page-style segment navigation, independent 10/30/60s sources, duration-local zoom reset and retained selection, initial two-cycle pulse and reduced motion. Personal history checks cover duplicate recordings (including legacy replay identity), rank labels, selection slots and sparse durations. Desktop layouts inspected. No remote requests. Arcana selector static-DOM layout tested at 220–1192 CSS px (breakpoints 650/1100), not a mounted Vue test.
- Synthetic comparison generation benchmark (53.a → 54, eight players, 28 pairs, median seven warmed Node runs): 150 hits/player 8.73→5.82 ms; 600 hits 13.11→6.61 ms; 2,000 hits 38.25→18.86 ms; 10,000 hits 227.18→79.45 ms. Algorithm changes contribute; not live FPS or current end-to-end latency.

## Database and asset verification

See [Leaderboard database](DATABASE-REFERENCE.md#persistent-leaderboard), [Session database](DATABASE-REFERENCE.md#session-library-and-database-layout) and [Icon atlas](ICON-ATLAS.md) for specific contracts, test coverage, measured catalog allocation and complete image parity procedure. The supported Windows production build and selected actual-driver/runtime tests passed on Midir-59 Stage 2; non-live installation and relocation passed, and faster loading was reported. The atlas was verified against every matched source pixel and in offline browser fixtures, not yet in the installed compiled application. The earlier build reported a DEP0190 warning; its dependency origin was not traced.

## Packet compatibility and saved evidence

**Real post-patch session (December 18; corrected exporter 64.f):** the supplied 64.e export matched the NDJSON for all 460 positive hits and 204 explicit uses. Replay with 64.f recovered 12 support-player observations and resolved five typed effect candidates. All 1,596 player observations now match the source by actor, time, opcode, skill, action, verification flag, subtype, fields and normalized type codes. The remaining source observation addressed a monster. All ten cataloged Arcana were represented across players. Blast and Veil were disabled. Two Blow, 77 Flare and 21 Redoubled Offensive hits were recorded. This validates saved-to-export fidelity for the supplied run, not all live capture behavior.

**Live dispatch and passive regression (64.e):** The dispatch regression sends legacy combat traffic during an active recording and verifies the meter, event queue and healing hints. A separate pre-patch NDJSON fixture exercises opening historical damage and skill observations. Portable HTML and ZIP fixtures cover historical and current observation opcodes. The passive fixtures exercise Blast (58100), Veil (58104), Blow (58102), Flare (58101) and Redoubled Offensive (58009) on both typed effect routes, with checks for damage and attribution in the meter, recording, reopened session and portable exports. The real-session export above covers enabled passives in that recording; Blast/Veil and broader installed capture testing remain outstanding.

**Midir-64.d (December 18, 2026):** full Go suite on Go 1.24.4/Linux with
libpcap 1.10.5, full frontend regression suite, Vue typecheck and Vite production
build on Node 24.24.0 passed. Linux backend compilation and an amd64 Windows cross-build also passed (VCS stamping disabled for this extracted source archive). The frontend lockfile was synchronized with the already-declared patched dependency ranges by the normal build install; the package manifest was unchanged. Synthetic packet fixtures exercise legacy, new
plaintext and independently encrypted damage, optional position/multi-hit
metadata, malformed lengths/opcodes/selectors/amounts, truncation, and atomic
rejection of corrupt modern packs. The live aggregator/event logger test
feeds both formats and separate passive damage through real dispatch, checks
actor/target/skill/timestamp/critical/mana attribution, event counts, support
hints, original skill-evidence opcodes, and NDJSON reconstruction. The mixed
HTML/ZIP fixture checks normalized skill candidates while preserving raw
opcodes, evidence schema v1, unmodified explicit-use and hit counts, and
manifest integrity. At that checkpoint the Windows executable had not been run on the capture host and live Npcap operation had not been verified. The real-session export check above was performed later.

**Gameplay regression procedure:** select an intact session from before December 17 at
11:00 a.m. EST (16:00 UTC), load/re-export it, and check previous ordinary
damage and legacy observations. In a fresh post-patch run, record several
active skills from multiple players, at least one passive damage source, and
a support cast. Compare live damage and player/target/skill attribution with
in-game values; save, reload and export individual HTML and bulk ZIP.
Confirm nonduplicated hit totals, `0x7936` actor observations, and unchanged
explicit use/effect evidence. Only use this cutoff to select test recordings,
never to infer packet layout. Incomplete saved sessions after the patch
cannot recover absent damage from processed NDJSON alone. Use the bounded
[packet diagnostic recorder](PACKET-DIAGNOSTICS.md) privately if missing
damage persists.



## Encounter grouping

**Room-only runs and difficulty:** independently reconstructed the target race IDs and engagement timestamps from both supplied NDJSON files, matching the saved target race counts. The Abyss recording has two anchored runs (792 and 435 targets, one barrier each); the unrelated Elf remains outside both. The normal recording has one 152-target normal Crom run and no Abyss groups. Synthetic fixtures additionally cover basic/normal bosses, shared Disciples with competing difficulty evidence, unanchored mobs, Folamh-only boss scope, and exact selected/run HTML payloads without a fictitious boss clear. Run `front/tests/abyss-grouping.test.cjs` with optional `MIDIR_ABYSS_SESSION` and `MIDIR_NORMAL_SESSION` pointing to local private NDJSON recordings. Neither input recording is included in the source package. The test reconstructs grouping clocks, not the complete Go damage calculation.


**Folamh retries and intermediate enemies:** `front/tests/abyss-grouping.test.cjs` validates synthetic barrier-only, normal/basic, three-retry, long-gap, target isolation and exact scope behavior. Optional private `MIDIR_ABYSS_RETRY_SESSION` verifies the recorded December 24 run: 847 associated targets, three distinct Folamh IDs and seven encounter-enemy IDs (2, 2, 3 assigned across the attempts). No capture is distributed.
The same optional test accepts `MIDIR_ABYSS_RETRY_EXPORT_JSON` (the original standalone report's embedded JSON) and verifies all seven panel totals, encounter DPS and three independent boss-only totals against the exact hit stream. The renderer regression verifies card selection, hit target isolation, collapse and missing-exact-hit messaging. Browser visual QA requires a working Chromium installation.

## Session organization

**Folders, filters and Arcana attribution:** `front/tests/session-organization.test.cjs` covers persistent nested folder operations, stable IDs/legacy renames, removing folders without deleting files, invalid hierarchy and persistence failures, folder-local search, explicit recursive/all scope, mixed/difficulty-specific content, combined party and schedule filters, overnight windows and unknown metadata. `arcana-scopes.test.cjs` verifies Resonant Litany attribution from both historical and current verified actor evidence and explicit uses, and rejects recipient-only and unverified observations. No session-bundle schema changes.

**Folder-scoped operations:** Folder-local search and selection scope, recursive/all opt-ins, cross-folder select/review, validated drag destinations, local metadata persistence and folder-scoped batch shortcuts are covered by frontend regression tests. Export schemas remain unchanged.

## Report sharing

**Hosted batch links:** Hosted batch links preserve the original ZIP and per-entry HTML bytes. Worker regression covers stored/deflated entries, Unicode names, report selection, malformed archive rejection, shared expiry/revocation and single-report compatibility.

## Reproduce checks

Use the supported Go and Node versions in the README. From `front/` after installing dependencies:

```sh
npm test
npm run typecheck
npm run build
MIDIR_BUNDLE_FIXTURES=/tmp/midir-fixtures npm test
```

To include the passive end-to-end fixture, first run `MIDIR_BUNDLE_FIXTURES=/tmp/midir-fixtures go test -count=1 -run TestCombatCompatibilityLiveAndSaved ./cmd/dilmeterapi` from the project root with the built UI embedded. Then run the last frontend command above with the same directory. The Go test writes the reconstructed synthetic session and the frontend verifies each passive hit in the HTML and ZIP.

The last command generates fictional report/ZIP fixtures. Use shell-appropriate environment-variable syntax on Windows. `MIDIR_BASELINE_FRONT` can point at a compatible prior frontend source for supported parity checks. Python Playwright/Chromium browser scripts under `front/tests/` include `report-touch-browser.py`, `report-private-browser.py`, `report-music-browser.py`, `report-time-shift-browser.py`, `report-burst-analysis-browser.py`, `report-burst-mixed-browser.py`, `report-burst-duration-browser.py`, `report-burst-personal-browser.py`, `report-burst-selection-pulse-browser.py` and `arcana-selector-browser.py`. Inspect arguments at each script entry point; `CHROMIUM_PATH` can override the executable. Use generated synthetic HTML, not private real recordings, for distributed fixtures.

After the frontend build creates the embedded assets, from the root:

```sh
go test ./...
```

Relevant identity/header lifecycle tests are `recordingIdentity_test.go`, `sessionHeader_test.go` and `recording_identity_integration_test.go`. The entire integrated Go suite and full Vue template typecheck passed in 64.d; installed personal exports and actual Companion ingestion remain unverified. Live encounter/save/clear interruption and capture performance still need gameplay verification. Isolated Go/SQL and targeted strict TypeScript checks are not substitutes for these. Do not bypass toolchain/security gates. Keep verification statements tied to the revision and test actually executed.

Auto-save: standalone Go policy, encounter grouping and naming tests passed with the race detector on Go 1.23.2, including optional local projections of three raw Bri runs (no real recordings included in source). Each projection qualified for final-clear saving at G3 zero HP plus 30 seconds, not before. Synthetic Glenn and Shineseeker fixtures passed. Changed frontend scripts passed TypeScript syntax transpilation; production Vue compilation, the new production writer/rollover integration fixture, actual packet capture and live auto-save were not verified at that checkpoint because the supported Go 1.24.4 toolchain and Vue dependencies were unavailable.



## Earlier integrated checks

Midir-64.b (historical): fifteen frontend regression suites and documentation layout/link checks passed on Node 22.16.0 with TypeScript 5.8.3. Batch selection covers inclusive/open local dates, overnight windows, DST, first-match priority, successful-report naming, filtered date dividers and stale-inventory guards. Leaderboard text contrast checks cover all registry colors and custom hex values against normal and conservative hover backgrounds; actual mounted visual testing remains unverified. Leaderboard filenames cover both boards, historical dates, personal history counts and Mixed. Session naming tests cover encounter-linked two-minute boundaries, received support, separated gates and exclusion of unrelated activity; the private recorded-event projection returned five expected participants. Gate 1 scope tests verify distinct all-target, combined boss and form selections, next-gate boundaries, scoped report totals and unchanged scoring. Discord tests cover confirmed clears, duplicate participants, private and split scopes, received-only actors, ZIP packaging, and pending-dialog protection. Isolated standard-library Go webhook tests on Go 1.23.2 exercise URL restrictions, local/LAN authorization, credential redaction, ZIP multipart delivery and size rejection using a mocked Discord transport. Saved naming recipient reconstruction has an added Go regression fixture. At that historical checkpoint the supported Go 1.24.4 toolchain and Vue dependencies were unavailable; full production compilation, mounted UI, saved reconstruction integration and live Discord delivery were not verified. No database or portable evidence schema changes.

Midir-64.b additionally covers active-link retrieval, expiration and filename persistence across host restart, older links without local metadata, revocation and host-only listing, browser-only setup, embedded Worker code delivery and defeated Gate 1 giant waves, attempt isolation and contributor totals, mocked Worker upload/authentication/preview/byte-exact download/expiry/revocation, and isolated standard-library Go proxy authorization, setup ZIP and upload forwarding. Full production compilation, actual Cloudflare deployment, browser-rendered hosted reports and Discord link unfurl remain unverified.

## Current package validation

The cumulative 64.n frontend regression suite, Vue typecheck and Vite production build passed on Node 24.24.0, including folder-local selection and drag handler tests, exact incoming source scoping, and mocked batch Share Links. Installed drag-and-drop, current Go compilation, current live capture and deployed Cloudflare/browser integration were not verified in this environment. The documentation cleanup does not change runtime code or evidence schemas. Historical test results above apply to the named checkpoints, not to unexecuted current builds.

**Owned entity export evidence (64.o):** The frontend regression suite, Vue typecheck and Vite production build passed. The bundle fixture exercises non-damaging condition sources, same-name pets with different owners, conflicting ownership, exact 64-bit source IDs, scope/privacy behavior, and legacy summaries without recorded evidence. The saved-replay backend fixture is `TestOwnedEntityExportEvidenceFromSavedLog`; run it after building the embedded UI:

```sh
MIDIR_BUNDLE_FIXTURES=/tmp/midir-fixtures go test -count=1 -run TestOwnedEntityExportEvidenceFromSavedLog ./cmd/dilmeterapi
cd front
MIDIR_BUNDLE_FIXTURES=/tmp/midir-fixtures npm test
```

The Go toolchain was unavailable for this revision's verification; backend compilation, the integrated replay fixture, live pet capture and Companion consumption remain to be verified. Older sessions can recover only the identity evidence actually recorded.

**Player HP and Veil of Life (64.p):** The full frontend suite, Vue typecheck
and Vite production build passed on Node 24.24.0. Baseline 64.o payload
comparison passed, excluding only the additive player health evidence and
exporter version. HTML/ZIP regression covers positive, negative and zero HP,
changed maximum HP, millisecond/legacy second clocks, separate shield
capacity/reduction changes, exact IDs, gaps, scope, and old summaries without
health evidence. Independently inspected the supplied historical Crom Abyss
NDJSON: the four numeric player IDs have 6,760 / 164 / 118 / 62 valid HP
observations (appearance plus stat updates); one contains 85 negative-HP
values. The recording also contains direct and appearance-nested condition
999 observations. This is a raw-record inspection, not a verified Go replay.
The original private capture is not distributed. The actual Go toolchain
was unavailable in the packaging environment; new backend fixtures and
current live capture still require verification on the supported build host.

After building the embedded frontend, run from the project root:

```sh
MIDIR_BUNDLE_FIXTURES=/tmp/midir-fixtures go test -count=1 -run 'TestPlayerHealth' ./cmd/dilmeterapi
cd front
MIDIR_BUNDLE_FIXTURES=/tmp/midir-fixtures npm test
```

Test a live party with full and damaged HP, changes to maximum HP, shield
application/replacement/consumption/removal, revival and player visibility
changes. Reopen and export both individual HTML and batch ZIP. Compare the
observed values with in-game displays; a missing server update is not a zero
or an exact post-hit value. Actual remote-party update frequency and shield
consumption semantics remain to be validated with gameplay.

**Beginner Share Links setup (64.q):** All frontend regression tests,
Vue typecheck and the production Vite build passed on Node 24.24.0. The
suite verifies the eight setup steps, sidebar navigation, exact binding and
secret names, and preserved setup controls; existing Worker tests pass.
The embedded setup ZIP's README matches the primary guide and its code,
configuration and scripts match the previous release byte-for-byte.
The Worker service protocol and report evidence schemas are unchanged;
no Worker redeployment is required for this wording update. The Go
toolchain and live Cloudflare deployment/UI testing were not available
in this environment.
