# Midir parser — shared icon atlas handoff

Source: Midir Companion 0.3.23, the verified lossless icon migration. This is a reusable asset/toolkit, NOT a patched parser release. No current parser source was available for comparison.

## Contents

- `atlas/icon-atlas-data.js`: original Companion six-page atlas, coordinates, native sizes and SHA-256 hashes of decoded RGBA bytes. 690 skill icons and 395 condition icons. Pages are zlib-compressed RGBA, embedded as Base64, not CSS background sheets.
- `atlas/icon-atlas-zlib.js` and license: existing local pako dependency.
- `atlas/icon-atlas.js`: original synchronous native-size PNG reconstruction with cached data URLs; no fetch, canvas, trimming, scaling or palette reduction.
- `atlas/parser-icon-url.js`: optional adapter for generated path aliases.
- `atlas/companion-icon-registry-reference.json`: Companion ID/path mapping, reference only. Do not overwrite the parser's registry with it.
- `tools/match_parser_icons.py`: non-destructive, exact-pixel matching utility. Requires Python 3.9+ and Pillow.
- `tools/build_icon_atlas.py`: original deterministic Companion builder and unpacker. Optional, useful for additional icons; do not replace the shared atlas inadvertently.
- `tests/verify_atlas.js` and `tests/test_matcher.py`: exhaustive runtime and matching checks.

## Suggested migration

1. Extract the latest parser source to a separate working directory. Keep a baseline archive and original images. Determine the parser's actual UI asset resolution, export image embedding, packaging, and runtime architecture before editing.
2. From this toolkit directory, install Pillow in an appropriate local Python environment and run:

   ```sh
   python -m pip install Pillow
   python tools/match_parser_icons.py "PATH_TO_EXTRACTED_PARSER" --out "PATH_TO_SEPARATE_MATCH_OUTPUT"
   node tests/verify_atlas.js
   python tests/test_matcher.py
   ```

   The scan root may instead be the actual icon directory, provided the adapter uses paths relative to that same directory. The scanner reads all PNGs recursively, verifies original dimensions and SHA-256 over decoded RGBA (including RGB bytes at alpha zero), and reports matched/unmatched/skipped paths. Matching filenames alone are never sufficient. Animated images, color/orientation-tagged PNGs, unreadable images and mismatches remain outside automatic migration. A renamed but pixel-identical image may match. The scanner does not alter the parser tree. It emits `icon-match-report.json` and `parser-icon-aliases.js` in the output directory.
3. Copy the original atlas data, decoder and license into the appropriate parser asset location. For a plain browser renderer, load the scripts in order: `icon-atlas-zlib.js`, `icon-atlas-data.js`, `icon-atlas.js`, generated `parser-icon-aliases.js`, `parser-icon-url.js`. For bundlers/desktop shells adapt this integration explicitly; the provided decoder expects `window`. Do not introduce a new remote dependency. Verify CSP permits the data URLs in the renderer, without relaxing unrelated policies. The registry is reference only; keep parser names, IDs and lookup precedence.
4. Route only exact matched paths through `MIDIR_PARSER_ICON_URL(pathRelativeToScanRoot)`. The function returns a standalone native-size PNG data URI, or the original input if unmatched. If existing renderer URLs have a different prefix or base, normalize to a scan-root-relative key before lookup and preserve the existing fallback URL when not matched. For example, use `MIDIR_ICON_ATLAS.url(alias)` only when the alias exists, otherwise retain the original URL. Do not globally rewrite every image or use filename guessing.
5. Audit EVERY consumer, not just the main UI. In particular: static HTML templates, skill/condition icon helpers, tooltips, timeline and status views, leaderboard/Time Shift comparisons, charts, generated HTML, backend/desktop reads, packaging manifests and caches. **Standalone HTML exports must continue to embed the actual independent PNG image data**, not just an atlas logical path, local file reference, or an assumption that the reader has Companion installed. If export generation occurs in Python/Rust/Node or another backend, adapt that backend to read the atlas or supply reconstructed native PNG bytes. The browser adapter alone does not fix file-system reads. Preserve export schema, session data, icon IDs and independent export operation. Check any existing security restrictions and packaging rules.
6. Leave parser-specific or different icons loose for the initial migration. If worthwhile, pack them into additional independently verified pages later, preserving dimensions, transparent edges, gutters, and per-icon hashes. The shared pack includes all 1,085 icons and may include some the parser doesn't use; it can be subset later if measurements justify it.
7. Before deleting any original parser PNG, validate the actual parser render and exported files side-by-side with baseline. Compare pixels at native size and actual UI sizes, check fractional scaling and transparency, ensure no neighboring cells bleed, no broken image references, and test new exports in a separate offline browser with no access to the parser install. Test desktop/portable build and hosted renderer as applicable. Keep animation sprites out of this migration. Only remove confirmed matched originals after all consumers have passed. Avoid deleting entire directories containing unmatched assets. Verify file counts, compressed sizes, startup performance and actual extraction times; the Companion reduction is not a guaranteed parser reduction.

## What has been verified in this handoff

- All 1,085 atlas entries reconstruct original RGBA hashes, native dimensions and independent PNG bytes; six disjoint pages and transparent four-pixel gutters pass the runtime check.
- Matching utility recognizes every restored icon, a renamed equivalent, and rejects a same-name resized icon. Original pre-atlas Companion PNGs also matched in an independent scan.
- The shared assets are copied unmodified from Companion 0.3.23.
- The parser's overlap count, current architecture, renderer/export integration, and packaging impact have not been verified; they require its latest source. No parser changes or deletions have been performed.
