# Midir — Mabinogi Damage Meter (NA)

Midir is a Mabinogi combat parser and damage meter with a Go packet-processing
backend and a Vue/TypeScript frontend. It is based on the
[KR damage meter](https://gitlab.com/prilus/mabidilmeter).

**Current release:** Midir-64.q.

Saved HTML/ZIP exports include per-player HP/Max HP and independent observed Veil of Life capacity/reduction changes when recorded (see [export reference](docs/SKILL-AND-EXPORT-REFERENCE.md)).

Live combat and new recordings use the December 17 combat-action format (`0x7936`). Historical recordings can be reopened and exported with their recorded `0x7926` skill evidence. A post-patch recording verified ordinary damage and multi-Arcana evidence. Re-export older recordings to include restored support-only observations and numeric effect field types. See [packet diagnostics](docs/PACKET-DIAGNOSTICS.md) if damage is missing.

## Features

- Live and saved damage dealt/taken, DPS, healing, skill breakdowns, boss HP, death flags and Ghost Runner comparisons.
- Evidence-based target, boss and dungeon-run selections; encounter-scoped Arcana, pet attribution and custom colors. Export recorded pet/summon identity and ownership for condition-source attribution, even when no pet damage was observed.
- Persistent session library with compact metadata, nested organizing folders, content/party/schedule filters, and full recording replay on demand.
- Self-contained interactive HTML reports with dealt/taken scatter views, touchscreen inspection, independent skill/hit selection, Pall, Time Shift and music overlays.
- Independent 10-, 30- and 60-second boss-damage personal bests, ordinary and Time Shift boards, and Mixed rankings.

Recognition of some dungeon runs and mechanics is provisional. Midir retains recorded evidence and does not invent missing hits, activations, clears or status effects.

### Organizing saved sessions

- Use the folder-plus button in the Sessions drawer to create a folder or subfolder. Drag recordings into a folder, onto the parent button, a breadcrumb or the home button to move them out to root. The individual session menu and bulk Move sessions button also work. Folder menus also support renaming, moving, and removal.
- The home and parent buttons and clickable breadcrumb navigate folders; All sessions flattens the collection and makes every folder available as a drop destination. Collapse the folder section to reduce clutter; this preference persists. Search and filters apply to the current folder only unless Include subfolders or All sessions is enabled.
- The filter button supports multiple content types, recorded party sizes and enabled schedules. Values within one category are alternatives; different categories and search combine. Schedule matching uses the current local-time naming schedules (including overnight windows), not the session title. Sessions without sufficient metadata remain available under unknown/unrecognized choices.
- Folder membership is saved in the local application profile, not in the NDJSON files. Removing a folder promotes its sessions and subfolders to its parent; it never deletes recordings. Batch Export and Batch Delete start in the current folder scope with independent search and navigation. Selections remain checked when switching folders; use Review selected to verify them. Date/schedule export shortcuts replace the selection within the current picker folder scope; drawer content filters do not silently constrain batch selection.

### Personal Bests

Open Personal Bests to browse stored rankings. Select **Update Leaderboards** to index new or changed saved sessions; **Rebuild** recalculates all recordings without discarding the previous index until completion. Save or clear retained encounter data before indexing. Opening the view does not scan recordings. The 30s column is the default sort; click any duration header to change it. The eleven category buttons adapt to available width.

Leaderboard and TS Burstboard are independent. Only Mixed can choose different Arcana per duration. Redoubled Offensive, Flare, Blast and Veil are excluded from scored damage but remain visible in reports. Historical date ranges are inclusive local recording-start days; Search / Update Range creates an isolated result, and Back to All-time restores the primary rankings. Historical ranking CSV includes each available duration.

Select up to eight characters and **Export Comparison** for one offline report with independent duration tabs. Selecting one character instead offers **Export Personal Bests**, with up to five distinct recordings per duration. Select cards for an overlay and Compare for descriptive skill, sequence and buff/debuff findings; Mixed emphasizes similarities. Detailed cooldown and rotation coaching belongs to Companion.

### Saved sessions and storage

Saved NDJSON in `logs/` remains authoritative. The session drawer automatically maintains its compact catalog; unchanged recordings need not be decoded at each startup. Use the refresh button for an updated listing. Full recordings are read when reviewing or exporting combat evidence. Database failures do not invalidate successfully saved recordings.

New installations store player, leaderboard and session SQLite files in `databases/players/`, `databases/leaderboards/` and `databases/sessions/`. Existing legacy paths remain supported. See [Session database](docs/DATABASE-REFERENCE.md#session-library-and-database-layout) for safe offline relocation and catalog recovery, and [Leaderboard database](docs/DATABASE-REFERENCE.md#persistent-leaderboard) for leaderboard maintenance.

### Interactive session reports

Switch between Damage Dealt and Damage Taken to inspect player damage and recorded incoming HP/mana events for the selected encounter or target. Crom Abyss reports include separate intermediate-enemy contribution panels. Expand a player for optional music and Time Shift overlays when evidence is available; Harmonic Saint panels can show Pall of Ruination. Music shows recorded BFO/Vivace strengths and bonus damage, March Song player speed, and Enduring Melody protective values (provisional interpretation). Re-export saved recordings to use updated viewer code. Reports open independently without Midir or a network connection.


### Portable session bundles

**Split Report / Private:** Both individual and batch exports support independent multi-player selection and display-name masking (all or selected players). Batch selections are matched by character name per saved recording. Private reports replace chosen visible player names with Arcana labels while keeping original names in the embedded Companion data; this is display-only and not data anonymization.

Batch Export Sessions offers inclusive local date ranges and scheduled-run selection (choose a group, a specific run window, or all matching windows). Apply the matching recordings, then adjust manually in the newest-first list with local date dividers. Scheduled dates refer to the window start day, including overnight runs. Scheduled ZIP names include the group label and the first/last exported run dates. It produces one ZIP of complete standalone HTML reports with a root manifest, stable recording identity, scope, evidence schema versions, timestamps and optional SHA-256 integrity hashes. Open extracted reports independently or import the ZIP directly into Companion when its importer is available. Lossless native DEFLATE compresses entries where supported and beneficial, otherwise STORE is used. No viewer resources or combat evidence are removed. Existing individual exports and historical recordings remain supported. See the [bundle specification](docs/SESSION-BUNDLE-SPEC.md) and [verification results](docs/SESSION-BUNDLE-VERIFICATION.md).

### Discord sharing

In **Settings → Discord Sharing**, follow the in-app guide to create, save and test a Discord webhook. Use **Share to Discord** in individual or batch session exports, leaderboard/TS Burstboard comparisons or historical ranking exports. Every Discord attachment is a ZIP; ordinary local downloads are unchanged. Choose a saved destination, preview the encounter/participant summary (or attachment only), optionally add a message and save a local ZIP. Confirmed clears are distinguished from attempts; no damage numbers or charts are posted. Private session summaries use observed Arcana labels, not masked character names. Private exports still retain original identities in embedded evidence.

Configure credentials via localhost on the capture computer. Other devices on the trusted LAN can send to saved destination IDs; they cannot retrieve the URLs or modify destinations. Do not expose the Midir port to the internet. Treat `discord-webhooks.json` as a secret. Uploads are explicit, with no automatic retries; oversized or failed uploads can be downloaded locally and retried manually. See [Discord delivery contract](docs/SKILL-AND-EXPORT-REFERENCE.md#discord-delivery).

### Temporary report links

In **Settings → Share Links**, beside Discord Sharing, follow the browser-only dashboard instructions (or download the optional deployment package) to connect your own Cloudflare Worker and private R2 bucket. Create an expiring link for a standard session HTML, leaderboard comparison or batch of session reports, copy it into a DM, and revoke it when needed. Batch sharing requires Worker service v2; the existing single-report links continue working. Active links load automatically at the top of Share Links settings; copy or open an existing link until expiry rather than upload again. Recipients view reports in their browser or download their original HTML. A batch link offers report selection and the original ZIP. The link is accessible to anyone possessing it and includes embedded identities; hosted Private exports are not offered. See [setup, limits and privacy](docs/REPORT-SHARING-SETUP.md).

### Automatic session saving

In **Settings → Capture → Automatic session saving**, select encounter end (including wipes), individual clear, dungeon/final-gate clear, or timed session. Off by default; delay 0–120 seconds (default 30), timed duration 1–1440 minutes from the first recognized encounter. A new encounter postpones the save; allow sufficient time between fights. Applying the setting copies the current browser's naming and scheduler preferences to the host for unattended saves. Use Apply again after editing those preferences. Manual save/clear remain available; overlapping saves share one published recording. Automatic saving runs on the host even with the meter window closed. No Discord bot is included. See the [developer reference](docs/SKILL-AND-EXPORT-REFERENCE.md#automatic-session-saving) for supported recognition and limitations.

### Session naming and Group Run Scheduler

Open **Settings → Appearance → Session Naming**. Recording date and time are enabled by default; run count is independently optional. General numbering counts distinct saved recordings across encounters in the selected local calendar day, week (custom reset day/time), or rolling window (1–168 hours). The scheduled-groups option falls back to daily outside group windows.

Add recurring group schedules with any literal label (Friends Group, Company Team, Sports Club, etc.), selected start weekdays, local start/end times, a custom template and an independent counting period. For example, Friday/Saturday 19:00–02:00 can use `{encounter} {label} {run} {date}` to suggest `Bri 4p Friends Group 2 1/15/27`. Overnight windows belong to their starting weekday; equal times mean 24 hours. The first matching enabled rule wins; use the priority arrows for overlaps. Group numbering counts only recordings assigned to that group under the current rules. The scheduled-window count resets each window; weekly counting can span multiple evenings. A 47.b custom weekday template remains available as the fallback when no group matches. Templates use their own tokens independently of the default switches: `{encounter}`, `{label}`, `{weekday}`, `{run}`, `{date}`, `{time}`.

The recording start determines the match and actual date/time tokens. Count only saved session metadata; cancellations do not reserve numbers, deletion can reuse them, rolling counts can decrease, and editing schedules can reclassify historical starts for counting. Existing session titles, combat evidence, and report filenames remain unchanged. All suggestions are editable.

### Minimalist Mode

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
in [README-macOS.md](docs/README-macOS.md).

Frontend checks from the `front` directory (after `npm install`):

```sh
npm test
npm run typecheck
npm run build
```

The Go regression suite is run with `go test ./...` from the project root.
GitHub Actions runs both frontend and Go checks.

## Documentation

Project references and maintenance guides are under `docs/`. Keep only README and the rolling changelog at the project root; see the [documentation and release conventions](docs/SKILL-AND-EXPORT-REFERENCE.md#12-documentation-and-release-conventions).

- [CHANGELOG.md](CHANGELOG.md) — cumulative feature and maintenance summary with numbered source references.
- [SKILL-AND-EXPORT-REFERENCE.md](docs/SKILL-AND-EXPORT-REFERENCE.md) — packet, skill, encounter, scoring and export contracts.
- [SESSION-BUNDLE-SPEC.md](docs/SESSION-BUNDLE-SPEC.md) with [manifest schema](docs/SESSION-BUNDLE-MANIFEST.schema.json) and [verification](docs/SESSION-BUNDLE-VERIFICATION.md) — offline interchange and regression checks.
- [DATABASE-REFERENCE.md](docs/DATABASE-REFERENCE.md) — independent databases, storage, APIs and maintenance.
- [ICON-ATLAS.md](docs/ICON-ATLAS.md) — asset reconstruction and reproducible checks.
- [PACKET-DIAGNOSTICS.md](docs/PACKET-DIAGNOSTICS.md) — opt-in troubleshooting for missing damage.
- [REPORT-SHARING-SETUP.md](docs/REPORT-SHARING-SETUP.md) — optional hosted report links and service maintenance.
- [README-macOS.md](docs/README-macOS.md) — dedicated macOS capture and packaging.

Community: [Discord](https://discord.gg/4SbwPEC8Hh).

