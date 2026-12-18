# Packet diagnostics (64.e)

Use this when a game update appears to break the damage parser. This is a short, opt-in diagnostic capture, not a replacement for session logging or a new parser. It does not upload anything or change encounter/save/filter settings.

1. Start Midir and your regular game capture, and log into the game **before** starting diagnostics.
2. On the host PC, open Midir at `http://127.0.0.1:8030` and go to **Settings → Capture → Packet diagnostics**.
3. Click **Start diagnostics**. Wait for a few seconds of idle activity, then optionally click **Mark test**.
4. Perform a few ordinary attacks and several different active skills on a valid monster, ideally with known damage numbers. If practical, include a passive hit for comparison. The marker is a timestamp, not a damage value.
5. Click **Stop diagnostics**, then **Download log**. It automatically stops after 120 seconds or 32 MiB, even if the settings tab closes. Repeat separately if needed. Files are saved in `logs/packet-diagnostics/`; the newest finished file is available to download while Midir is running. Earlier files remain on disk.
6. Send the resulting NDJSON and a short description of which skills were used, approximate order, and whether hits appeared in the game/meter. If available, also include `logs/debug.log` from the same run; don't restart Midir first because that log is overwritten.

**Privacy:** raw input can contain private player data, chat, network endpoints and other game data. Capture only the shortest useful combat test, already logged in. Do not upload it as an ordinary Discord or share-link report. Review and share privately with your developer. Deleting the capture files is manual.

## Evidence format (NDJSON, schema 1)

Each line contains `kind`, wall-clock UTC `time` and a `data` object. `at` is the capture/event timestamp, not necessarily the time of recording. All `raw_base64` and `header_base64` properties are Base64-encoded bytes (not hex).

- `start`: build, capture modes, existing filter, limits.
- `payload`: reassembled TCP payload delivered to the game packet parser (after tunnel unwrapping); flow, relative sequence, length, verification, bytes. In ExitLag/Mudfish mode raw payload bytes are withheld on not-yet-verified flows; metadata still appears. Successful structural frames retain raw bytes. The existing BPF filter remains unchanged; packets excluded by that filter or lost during tunnel unwrapping cannot be recovered by this log.
- `frame`: decoded opcode (including unhandled/unknown opcodes), ID, flags, typed field sequence, original raw frame (short packets contain their body), correlation key. Payloads and frames overlap: **do not count both as hits**.
- `tcp_sequence_mismatch`, `tcp_recovery`, `assembler_overflow`, `flow_rejected`: reassembly/flow rejection evidence. Mismatched direct-mode TCP segments preserve bytes even before reassembly.
- `frame_error`: framing/message rejection, pre/post buffer length, and up-to-32-byte pre-parse header sample when permitted. `reader_panic`: recovery reason.
- `nested_message_error`, `nested_action_error`, `nested_action_ok`: per combat-action subpacket outcome and types; the enclosing raw frame preserves nested bytes.
- `combat_pack_error`, `combat_pack_ok`, `combat_no_attacker`, `combat_zero_hit`, `combat_hit`: live 0x7936 decoder’s interpretation and attribution. A hit is a decoded positive HP or mana-damage candidate, not necessarily a credited player hit.
- `damage_event_candidates`: number of generated positive damage events and up to 64 interpreted event samples, whether combat logging gate is open, and minimalist status; not proof of durable disk writes.
- `telemetry`: existing cumulative Npcap/parser/network/queue drops and processed packet counts.
- `marker`: manually inserted test marker.
- `summary`: final size/record counts, opcode histogram (up to 512 unique keys plus other), stop reason.

The recorder is disabled on startup, independent of resets and autosaves, and capped in size and duration. It uses a buffered private local file, and an exceptionally busy stream or slow disk can affect processing while enabled. A hard process kill can lose its buffered tail. It is not a full PCAP and never changes the capture scope. Download controls are localhost-only.

## Diagnosis

For 64.e, Settings shows separate legacy (0x7926) and new (0x7936)
opcode counts. The user reports the switch on December 17, 2026 at
11:00 a.m. EST (16:00 UTC). Live combat-action dispatch accepts 0x7936. The generic diagnostic histogram can count 0x7926 frames even though they supply no live meter or recording events. The new decoder reports
invalid lengths, nested opcodes, selectors, damaged ciphertext and malformed
hit metadata through the existing opt-in diagnostic stages. Malformed V2
packs are rejected as a whole and never retried as legacy packets.

Look for a new high-frequency opcode during controlled attacks, or a spike in nested parser errors for 0x7936. Compare field sequences and raw frames from ordinary attacks against surviving passive effects (0x9093/0x9095). If combat packs parse but no attacker/hit is identified, investigate hit options/field positions before attribution. If valid hits are decoded but not credited, investigate player mapping, zero/invincibility handling or the session combat gate. Avoid guessing a new packet layout or counting raw numbers as damage without controlled evidence.
