#!/usr/bin/env python3
"""Read-only comparison of parser PNGs with the verified Companion atlas.
Requires Pillow. Outputs JSON report and optional exact-path alias JavaScript.
Never modifies or deletes files in the parser tree.
"""
import argparse, collections, hashlib, json, sys
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
ATLAS = ROOT / "internal/iconatlas/atlas/icon-atlas-data.js"

def load_atlas(path):
    return json.loads(path.read_text(encoding='utf-8').split('window.MIDIR_ICON_ATLAS_DATA=', 1)[1].rstrip(';\n'))

def scan(source, data):
    by_pixels = collections.defaultdict(list)
    by_name = collections.defaultdict(list)
    for key, (_, _, _, w, h) in data['entries'].items():
        by_pixels[(w, h, data['rgbaSHA256'][key])].append(key)
        by_name[Path(key).name.casefold()].append(key)
    matches, unmatched, skipped = {}, [], []
    for p in sorted(source.rglob('*')):
        if p.suffix.lower() != '.png' or not p.is_file(): continue
        rel = p.relative_to(source).as_posix()
        if p.is_symlink() or not p.resolve().is_relative_to(source):
            skipped.append({'path': rel, 'reason': 'symlink or outside source'}); continue
        try:
            with Image.open(p) as im:
                if im.format != 'PNG' or getattr(im, 'n_frames', 1) != 1:
                    skipped.append({'path': rel, 'reason': 'not a single-frame PNG'}); continue
                # Avoid changing browser color/orientation behavior versus the untagged atlas sources.
                if any(k in im.info for k in ('icc_profile','gamma','chromaticity','srgb','exif')):
                    skipped.append({'path': rel, 'reason': 'color/orientation metadata; review manually'}); continue
                rgba = im.convert('RGBA')
                sha = hashlib.sha256(rgba.tobytes()).hexdigest()
                candidates = by_pixels.get((rgba.width, rgba.height, sha), [])
                if candidates:
                    # Aliases with equal dimensions and all RGBA bytes equal are visually identical.
                    key = min(candidates, key=lambda k:(Path(k).name.casefold()!=p.name.casefold(),k))
                    matches[rel] = key
                else:
                    unmatched.append({'path':rel,'size':[rgba.width,rgba.height],'rgbaSHA256':sha,'sameNameAtlasKeys':by_name.get(p.name.casefold(),[])})
        except Exception as ex:
            skipped.append({'path':rel,'reason':str(ex)})
    return {'summary':{'matched':len(matches),'unmatched':len(unmatched),'skipped':len(skipped)},'aliases':matches,'unmatched':unmatched,'skipped':skipped}

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('parser_root',type=Path,help='Extracted parser source or its chosen image directory')
    ap.add_argument('--atlas',type=Path,default=ATLAS)
    ap.add_argument('--out',type=Path,required=True,help='New output directory outside parser_root')
    a=ap.parse_args(); source=a.parser_root.resolve(); out=a.out.resolve()
    if not source.is_dir(): ap.error('parser_root must be a directory')
    if out.is_relative_to(source): ap.error('Choose an output directory outside the scanned source')
    out.mkdir(parents=True,exist_ok=True)
    report=scan(source,load_atlas(a.atlas))
    (out/'icon-match-report.json').write_text(json.dumps(report,indent=2,ensure_ascii=True)+'\n',encoding='utf-8')
    (out/'parser-icon-aliases.js').write_text('/* Generated exact pixel matches, relative to scanned root. */\nwindow.MIDIR_PARSER_ICON_ALIASES=Object.freeze('+json.dumps(report['aliases'],ensure_ascii=True,separators=(',',':'))+');\n',encoding='utf-8')
    print(json.dumps(report['summary'])); print('Read-only scan complete; no source files removed.')
if __name__=='__main__':main()
