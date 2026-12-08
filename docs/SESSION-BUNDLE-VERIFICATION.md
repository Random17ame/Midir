# Export and regression verification

This document records representative verified behavior and reproducible checks, not a release-by-release diary. Synthetic fixtures exercise the actual exporter and scorer; they are not live-game captures. Production tests and isolated tests are distinguished below.

## Session bundles and portable reports

- Universal ZIP tests cover individual/bulk byte equality; STORE and native raw DEFLATE (including unavailable/unsupported/non-beneficial compression fallback); CRC, sizes, exact uncompressed bytes, path collisions, Unicode, manifest schema, identity/scope variants, optional hashes and 128-session archives with a 6,000-hit entry. Independent Python ZIP and schema validation passed. Historical manifest-free HTML and retired JSON-only fixtures exercise compatibility.
- Full, split, private, selected-target and batch scope tests preserve original embedded names and combat evidence; recording-local ID selection, legacy identity normalization, exact payload hashes and recording revisions are covered. Ordinary exporter baseline comparisons permit only documented additive fields and exporter metadata changes.
- Touch browser checks cover persistent tooltip, zoom/pinch, skill and hit highlighting, encounter/target filters, private labels, Pall union intervals (51s session / 27s boss in the synthetic fixture), Time Shift recorded bounds versus classification envelopes, use-only markers, independent player toggles and music replacement/overlap. Offline standalone and sandboxed Chromium passed. Direct `file://` navigation was blocked in the test environment; tests rendered exact HTML bytes through content injection. No actual iOS Safari or installed Companion viewer claim.
- Music checks cover three overlapping songs, same-second replacement, unchanged refresh, missing/invalid/conflicting metadata, known-duration weighting, recorded zero bonus damage, March Song multiplier conversion and grouped Enduring Melody protection fields. March Song mapping was corroborated by recorded player-speed ranges; Enduring Melody labels/units remain provisional. Actual Windows `TestSavedMusicApplicationReplacement` passed.
- Song of Tuan condition 1124 survives ordinary/split/private/target and bulk reports and recording-scoped comparison/CSV history, including intervals outside the winning burst. Missing evidence and source mismatch do not fabricate intervals. Achievement interpretation is outside Midir.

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

## Current documentation release

Midir-60.c: all thirteen frontend regression suites passed using Node 22.16.0 and TypeScript 5.8.3. The release organizes documentation under `docs/`, consolidates the database references, checks documentation layout/links, and synchronizes exporter/macOS release metadata; scoring and schemas are unchanged. This is a frontend test run, not a supported-toolchain production build or new installed/live/Companion verification.

## Reproduce checks

Use the supported Go and Node versions in the README. From `front/` after installing dependencies:

```sh
npm test
npm run typecheck
npm run build
MIDIR_BUNDLE_FIXTURES=/tmp/midir-fixtures npm test
```

The last command generates fictional report/ZIP fixtures. Use shell-appropriate environment-variable syntax on Windows. `MIDIR_BASELINE_FRONT` can point at a compatible prior frontend source for supported parity checks. Python Playwright/Chromium browser scripts under `front/tests/` include `report-touch-browser.py`, `report-private-browser.py`, `report-music-browser.py`, `report-time-shift-browser.py`, `report-burst-analysis-browser.py`, `report-burst-mixed-browser.py`, `report-burst-duration-browser.py`, `report-burst-personal-browser.py`, `report-burst-selection-pulse-browser.py` and `arcana-selector-browser.py`. Inspect arguments at each script entry point; `CHROMIUM_PATH` can override the executable. Use generated synthetic HTML, not private real recordings, for distributed fixtures.

After the frontend build creates the embedded assets, from the root:

```sh
go test ./...
```

Relevant identity/header lifecycle tests are `recordingIdentity_test.go`, `sessionHeader_test.go` and `recording_identity_integration_test.go`. The entire integrated Go suite, full Vue template typecheck, installed personal exports and actual Companion ingestion have not been independently confirmed for the current source. Live encounter/save/clear interruption and capture performance still need gameplay verification. Isolated Go/SQL and targeted strict TypeScript checks are not substitutes for these. Do not bypass toolchain/security gates. Keep verification statements tied to the revision and test actually executed.
