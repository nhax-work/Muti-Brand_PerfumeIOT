from pathlib import Path
import json, sys, zipfile
import xml.etree.ElementTree as ET
ROOT=Path(__file__).resolve().parents[2]
OUT=Path(__file__).resolve().parent
sys.path.insert(0,str(ROOT/'.tmp/revc-parts-update/render-deps'))
import resvg_py
names=['W01-power-controller','W02-five-pumps-valves','W03-five-illuminated-buttons','W04-five-bottle-switches']
for name in names:
    svg=(OUT/(name+'.svg')).read_text(encoding='utf-8')
    (OUT/('preview-'+name+'.png')).write_bytes(resvg_py.svg_to_bytes(svg_string=svg,width=1400,dpi=96))
    tree=ET.parse(OUT/(name+'.drawio'))
    for cell in tree.iter('mxCell'):
        if 'shape=image;' in cell.get('style',''):
            assert 'image=data:image/png,' in cell.get('style','')
            assert ';base64,' not in cell.get('style','')
assert len(ET.parse(OUT/'ScentStation-illustrated-wiring.drawio').getroot().findall('diagram'))==4
manifest={'sheets':names,'formats':['png','svg','drawio'],'wireBranches':86,'pcb':'Rev C / USB20-HCT-FP2','validation':['FP2 pad/net matching','no collinear segments of different wire nets','draw.io XML and image URI syntax']}
(OUT/'manifest.json').write_text(json.dumps(manifest,indent=2),encoding='utf-8')
archive=OUT.parent/'ScentStation-illustrated-wiring-v3.zip'
with zipfile.ZipFile(archive,'w',zipfile.ZIP_DEFLATED) as z:
    for path in OUT.rglob('*'):
        if path.is_file() and '__pycache__' not in path.parts:
            z.write(path,Path('ScentStation-illustrated-wiring-v3')/path.relative_to(OUT))
print('Packaged four sheets with PNG, SVG, editable draw.io, wire schedule and README:',archive)
