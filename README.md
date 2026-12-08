# Midir — Mabinogi Damage Meter (NA)

Midir is a Mabinogi combat parser and damage meter with a Go packet-processing
backend and a Vue/TypeScript frontend. It is based on the
[KR damage meter](https://gitlab.com/prilus/mabidilmeter).

## Features

- Live and recorded damage, DPS, healing, skill breakdowns, and combat charts.
- Target-, boss-, and dungeon-run selections with evidence-based encounter grouping.
- Boss HP views, Ghost Runner comparisons, death flags, and Personal Best history.
- Separate **Personal Bests** tab with **Leaderboard** and **TS Burstboard** for all ten Arcana plus **Mixed**. The category selector keeps all eleven buttons in one row, adapting full names to abbreviations or icons as panel width decreases.
  Select **Update Leaderboards** to index new saved sessions with a progress bar;
  simply opening the page does not scan recordings or affect live capture.
  Mixed selects the strongest eligible indexed Arcana result per character and board without reindexing; it retains the winning Arcana. Each username occupies one place per Arcana and board, using their strongest eligible recorded 30-second boss-damage burst. Any overlap with the 40 seconds following a recorded Time Shift use qualifies only for TS Burstboard; recorded condition-only evidence is also supported.
  Select up to eight players (top five selected by default) and use **Export Comparison**
  to save a self-contained HTML report of their winning 30-second windows,
  including per-skill scatter hits and distinct observed skill-use markers.
  Compare two players by damaging skill choice, hit count, first-hit order,
  hit sequences, noncritical hit damage and relevant combat conditions.
  Comparisons are descriptive and rank-neutral; activation/cooldown advice belongs
  to Companion. Short or interrupted windows are not normalized. Similar damaging
  skill mixes with substantial strength gaps receive constructive feedback.
  Scores exclude Redoubled Offensive, Flare, Blast and Veil. **Update Leaderboards** rebuilds pre-v6 indexes. Comparison HTML opens on compact selectable player charts, with an overlay and full selected-player detail below; Compare carries the same selection into abbreviated, side-by-side analysis with a focused buff/debuff table (55.a): grouped recorded durations, full-window checkmarks, absent-effect dashes and known song strengths only. March Song shows recorded walk-speed strength; Enduring Melody shows the four recorded protective values in one row (55.b, provisional protective-stat mapping). In 55.c, the context panel uses compact offline icons with expandable names, groups full-window pet/Brionac effects, and displays recorded BFO/Vivace bonus damage alongside song strengths. In 55.d, player/enemy Fateweaver aspects collapse independently when each compared side has all four relevant aspects fully active or all absent; mixed or partial coverage stays individual, and Focus is omitted from comparison. In 55.e, comparison columns follow selection order and damage gaps show unsigned magnitudes in the leading player’s chart color; the hit-pattern section aligns similar 10-second portions of each burst.
  Mixed comparison reports show a small set of material cross-skill hit-frequency/timing or total-damage similarities, instead of detailed hit-order differences or aligned sequences. Similarity does not establish skill equivalence.
  **Historical date range** searches saved recordings by inclusive local start dates
  (either bound optional) and re-ranks each character's best eligible burst in that
  period. Search / Update Range evaluates new or changed recordings and reuses
  current per-session cache entries without changing the all-time leaderboard.
  Export selected players as interactive comparison HTML or the entire selected
  category's temporary ranking as CSV. Back to All-time restores the primary index.
  Range results are a temporary snapshot; no automatic scans occur.
- Encounter-scoped Arcana identification, customized colors, and multi-Arcana gradients.
- Pet-attributed damage under one category, with individual pet names on scatter
  events when recorded Race ID evidence supports them.
- Saved NDJSON sessions and self-contained HTML reports with embedded Companion data.
- Touch-friendly scatter inspection and optional Pall of Ruination chart shading
  from recorded target status intervals, accessible in expanded Harmonic Saint panels.
- **Time Shift (54.a):** Expand a player and check Show Time Shift when the
  selected encounter contains recorded evidence. The scatter chart shows active
  status in their Arcana color and recorded use markers; uses without a known
  status duration are markers only. Re-export historical recordings to inspect
  their existing skill and condition events.
- **Music Buffs (52):** Expand a player and select Show Music Buffs to inspect
  their recorded song intervals under the damage scatter chart. Lanes accommodate
  actual overlap (including three or more observed simultaneous intervals).
  BFO, Vivace and March Song show known recorded percentage metrics; Enduring
  Melody shows protective values together (provisional field interpretation).
  Pet movement speed and regeneration are not displayed as interpreted metrics.
  Re-export saved sessions to obtain the updated viewer and replay recorded replacements.

Recognition of some dungeon runs and boss mechanics is **provisional**. Midir
retains recorded entity/skill evidence and does not infer missing hits, casts,
clears, or status-effect applications.

### Companion-compatible session bundles (Midir 49.a)

**Split Report / Private (51):** Both individual and batch exports support independent multi-player selection and display-name masking (all or selected players). Batch selections are matched by character name per saved recording. Private reports replace chosen visible player names with Arcana labels while keeping original names in the embedded Companion data; this is display-only and not data anonymization.

Batch Export Sessions produces one ZIP of complete standalone HTML reports with a root manifest, stable recording identity, scope, evidence schema versions, timestamps and optional SHA-256 integrity hashes. Open extracted reports independently or import the ZIP directly into Companion when its importer is available. Lossless native DEFLATE compresses entries where supported and beneficial, otherwise STORE is used. No viewer resources or combat evidence are removed. Existing individual exports and historical recordings remain supported. See the [bundle specification](SESSION-BUNDLE-SPEC.md), [Companion handoff](COMPANION-HANDOFF.md), and [verification results](SESSION-BUNDLE-VERIFICATION.md).

### Session naming and Group Run Scheduler (Midir 48)

Open **Settings → Appearance → Session Naming**. Recording date and time are enabled by default; run count is independently optional. General numbering counts distinct saved recordings across encounters in the selected local calendar day, week (custom reset day/time), or rolling window (1–168 hours). The scheduled-groups option falls back to daily outside group windows.

Add recurring group schedules with any literal label (Friends Group, Company Team, Sports Club, etc.), selected start weekdays, local start/end times, a custom template and an independent counting period. For example, Friday/Saturday 19:00–02:00 can use `{encounter} {label} {run} {date}` to suggest `Bri 4p Friends Group 2 1/15/27`. Overnight windows belong to their starting weekday; equal times mean 24 hours. The first matching enabled rule wins; use the priority arrows for overlaps. Group numbering counts only recordings assigned to that group under the current rules. The scheduled-window count resets each window; weekly counting can span multiple evenings. A 47.b custom weekday template remains available as the fallback when no group matches. Templates use their own tokens independently of the default switches: `{encounter}`, `{label}`, `{weekday}`, `{run}`, `{date}`, `{time}`.

The recording start determines the match and actual date/time tokens. Count only saved session metadata; cancellations do not reserve numbers, deletion can reuse them, rolling counts can decrease, and editing schedules can reclassify historical starts for counting. Existing session titles, combat evidence, and report filenames remain unchanged. All suggestions are editable.

### Minimalist Mode (Midir 47)

Enable **Settings → Capture → Minimalist Mode** to pause live charts during combat and reduce repeated hit-history updates. The setting is off by default and persists across restarts. The live meter keeps its one-second updates; charts resume when tracked targets are no longer active or after 15 seconds of combat inactivity. Scatter and detailed reconstructed graphs are available in saved sessions. Full damage evidence remains recorded for saved analysis, Personal Bests and HTML/Companion exports. Healing Done and shield attribution are disabled while enabled; any affected recording is marked as incomplete for healing, even if you later turn the mode off. Start a new normal recording to collect complete healing again. Resource savings depend on combat, view and hardware; no game FPS benchmark is claimed. Existing capture and security safeguards are unchanged.

## Capture setup and caution

Midir is primarily developed and tested with a **dedicated capture computer**
receiving mirrored traffic from a switch. Select the mirrored network adapter
in the UI. Promiscuous capture is **off by default** and should only be enabled
when the network configuration requires it (such as a mirrored port).

Running packet-capture software on the same PC as Mabinogi may trigger Nexon
Game Security (NGS) or account enforcement. Non-promiscuous capture is not a
guarantee of game compatibility, and same-PC operation has not been validated
by this project. The in-app warning should be heeded.

## Build from source

Requires Go 1.24.4, Node.js compatible with `scripts/check-node-security.cjs`,
`npm`, and a working packet-capture library (Npcap on Windows, libpcap on Unix).

| Platform | Build command | Output |
| --- | --- | --- |
| Windows | `build.bat` | `build/Midir.exe` |
| Linux | `./build.sh` | `build/Midir-linux-<architecture>` |
| macOS | `./build.sh` | `build/Midir-darwin-<architecture>` |

The build scripts install the frontend dependencies, build the UI, and embed it
in the Go executable. macOS app packaging and secondary-Mac setup are covered
in [README-macOS.md](README-macOS.md).

Frontend checks from the `front` directory (after `npm install`):

```sh
npm test
npm run typecheck
npm run build
```

The Go regression suite is run with `go test ./...` from the project root.
GitHub Actions runs both frontend and Go checks.

## Documentation

- [CHANGELOG.md](CHANGELOG.md) — cumulative feature and maintenance summary,
  with numbered source references.
- [SKILL-AND-EXPORT-REFERENCE.md](SKILL-AND-EXPORT-REFERENCE.md) — packet,
  skill-observation, encounter, and Companion export contracts.
- [README-macOS.md](README-macOS.md) — dedicated macOS capture and packaging.

Community: [Discord](https://discord.gg/4SbwPEC8Hh).
