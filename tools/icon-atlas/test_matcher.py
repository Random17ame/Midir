import sys, tempfile, unittest, zipfile
from pathlib import Path
from PIL import Image
sys.path.insert(0,str(Path(__file__).resolve().parent))
from match_parser_icons import load_atlas, scan, ATLAS
from build_icon_atlas import unpack

class MatchTests(unittest.TestCase):
 def test_exact_and_nonmatch(self):
  data=load_atlas(ATLAS)
  with tempfile.TemporaryDirectory() as d:
   base=Path(d); source=base/'source';unpack(ATLAS,source)
   r=scan(source,data); self.assertEqual(r['summary'],{'matched':1085,'unmatched':0,'skipped':0})
   p=next(source.rglob('*.png')); orig=Image.open(p).convert('RGBA')
   orig.save(source/'renamed.png'); altered=source/'different'/p.name;altered.parent.mkdir()
   # Enlarging by a pixel makes a guaranteed mismatch, while retaining the original filename.
   im=Image.new('RGBA',(orig.width+1,orig.height)); im.paste(orig,(0,0)); im.save(altered)
   r=scan(source,data); self.assertEqual(r['summary'],{'matched':1086,'unmatched':1,'skipped':0});self.assertIn('renamed.png',r['aliases']);self.assertTrue(r['unmatched'][0]['sameNameAtlasKeys'])
if __name__=='__main__':unittest.main()
