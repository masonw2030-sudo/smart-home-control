"""Assemble portable editions from an explicit allowlist. Never package profile data."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import sys
import zipfile

ROOT = Path(__file__).resolve().parents[1]
FILES = (
    "README.md", "LICENSE", "Start.command", "Start.cmd", "requirements-google.txt",
    "index.html", "login.html", "mark.svg", "layers.svg", "style.css", "studio.css",
    "account.js", "login.js", "app.js", "model.js", "studio.js", "controls.js",
    "devices.js", "bluetooth.js", "surfaces.js", "server.py", "bridges.py", "check_connection.py",
    "smart_home.py", "nearby.py", "speaker.py", "mac_audio.py", "vendor.py",
    "audio.js", "nearby.js", "connect.css", "docs/accounts.webp", "docs/appliances.webp",
    "docs/home23.webp", "docs/mobile-home23.webp", "docs/network23.webp", "docs/routine23.webp",
    "docs/activity.webp", "docs/connections.webp", "docs/devices.webp",
    "docs/history.webp", "docs/inspect.webp", "docs/levels.webp",
    "docs/list.webp", "docs/login.webp", "docs/materials.webp",
    "docs/mobile-connections.webp", "docs/mobile-login.webp", "docs/pair.webp",
    "docs/plan.webp", "docs/preferences.webp", "docs/security.webp",
    "docs/sources.webp", "docs/catalogue.webp", "docs/remote.webp", "docs/mobile-remote.webp",
    "docs/launch.webp", "docs/mobile-launch.webp", "docs/identify.webp",
    "docs/mobile-identify.webp", "docs/bluetooth.webp", "docs/ble-setup.webp",
    "docs/washer.webp", "docs/household.webp", "docs/updates.webp",
    "catalogue.js", "panels.js", "panels.css", "television.py", "requirements-tv.txt",
    "household.js", "household.css", "household.py", "requirements-local.txt", "updates.py", "updates.js",
)


def populate(folder, assets):
    locked = json.loads((ROOT / 'tools/materials.lock.json').read_text(encoding='utf-8'))
    library = []
    convert = shutil.which('magick') or shutil.which('convert')
    if not convert:
        raise RuntimeError('Install ImageMagick to build the small preview tiles.')
    folder.mkdir()
    for entry in locked:
        item = {k:v for k,v in entry.items() if k!='files'}
        if not re.fullmatch(r'[A-Za-z0-9_-]+',item['id']):
            raise ValueError('Invalid asset name.')
        for field in ('color','normal','rough'):
            meta = entry['files'][field]
            if not re.fullmatch('[0-9a-f]{32}',meta['md5']):
                raise ValueError('Invalid file identifier.')
            name = meta['md5']+'.jpg'
            item[field] = name
            target = folder/name
            if not target.exists():
                source = assets/name
                if source.is_symlink() or source.stat().st_size != meta['size']:
                    raise ValueError('Incorrect file size: '+name)
                content = source.read_bytes()
                if hashlib.md5(content,usedforsecurity=False).hexdigest()!=meta['md5']:
                    raise ValueError('Incorrect texture checksum: '+name)
                target.write_bytes(content)
        # Small planner thumbnails avoid decoding full scans on every orbit.
        subprocess.run([convert,'-limit','thread','2','-define','jpeg:size=512x512',
                        str(folder/item['color']),'-thumbnail','320x320','-strip',
                        '-quality','86',str(folder/(item['id']+'.jpg'))],check=True)
        library.append(item)
    (folder/'catalog.json').write_text(json.dumps(library,indent=2),encoding='utf-8')
    (folder/'CREDITS.txt').write_text(
        'Surface scans: Poly Haven · Creative Commons Zero 1.0 · https://polyhaven.com/license\n\n' +
        ''.join(f"{m['name']} — {m['author']} · https://polyhaven.com/a/{m['id']}\n" for m in library),
        encoding='utf-8')
    print('Materials:',len(library),'· Unique maps:',len({m[k] for m in library for k in ('color','normal','rough')}))


def assemble(out,assets):
    guide=(ROOT/"README.md").read_text(encoding="utf-8")
    linked=set(re.findall(r"docs/[a-z0-9-]+\.webp",guide))
    if not linked or linked!={f for f in FILES if f.endswith('.webp')}:
        raise ValueError("The offline screenshot list and guide do not match.")
    out.mkdir(parents=True,exist_ok=True)
    name='Forma-Full' if assets else 'Forma-Core'
    with tempfile.TemporaryDirectory() as tmp:
        app=Path(tmp)/name
        for filename in FILES:
            (app/filename).parent.mkdir(parents=True,exist_ok=True)
            shutil.copyfile(ROOT/filename, app/filename)
        (app/'Start.command').chmod(0o755)
        if assets:
            populate(app/'materials',assets)
        archive=out/(name+'.zip')
        with zipfile.ZipFile(archive,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=8) as z:
            for path in sorted(app.rglob('*')):
                if path.is_file():
                    z.write(path,path.relative_to(tmp),compress_type=zipfile.ZIP_STORED if path.suffix=='.jpg' else None)
        with zipfile.ZipFile(archive) as z:
            if z.testzip() is not None:
                raise ValueError('Archive verification failed')
            size=sum(entry.file_size for entry in z.infolist())
            if assets and not 985_000_000<=size<=1_015_000_000:
                raise ValueError('Unexpected size. Check the collection.')
            print(f'{archive.name}: {size:,} bytes installed · {archive.stat().st_size:,} bytes zipped')
    with archive.open('rb') as file:
        digest=hashlib.file_digest(file,'sha256').hexdigest()
    (out/(archive.name+'.sha256')).write_text(f'{digest}  {archive.name}\n',encoding='utf-8')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--assets',type=Path,help='Folder downloaded by tools/materials.py')
    parser.add_argument('--out',type=Path,default=ROOT/'dist')
    args=parser.parse_args()
    sys.path.insert(0,str(ROOT))
    import server
    import updates
    paths=server.STATIC|{"index.html","login.html"}
    assert paths=={name for name in FILES if name.endswith((".css",".js",".html",".svg"))}
    assemble(args.out,None)
    metadata=updates.manifest(ROOT,paths)
    (args.out/"Forma-UI.json").write_text(json.dumps(metadata,sort_keys=True),encoding="utf-8")
    if args.assets:
        assemble(args.out,args.assets)
