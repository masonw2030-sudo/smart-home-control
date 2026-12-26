"""Build the optional offline surface library from credited CC0 Poly Haven textures.

The catalog contains real-world tile dimensions, RGB albedo, tangent-space
normals and roughness for each material. The app never uses this network code.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
import re
import time
from urllib.parse import urlsplit
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError

AGENT = 'Forma/2.0 (https://github.com/masonw2030-sudo/smart-home-control; local home planner)'
API = 'https://api.polyhaven.com/'
TARGET = 1_000_000_000
TYPES = {'color': 'Diffuse', 'normal': 'nor_gl', 'rough': 'Rough'}
PRIORITY = {
    'Timber': r'parquet|wood_floor|wooden_floor|floorboards|wood_plank|plywood|oak_|walnut|wood_table|rosewood|wood_cabinet|planks',
    'Tile': r'tile|terrazzo|mosaic|ceramic',
    'Stone': r'marble|granite|slate|sandstone|stone_floor|stone_wall|limestone|travertine|flagstone',
    'Plaster': r'plaster|stucco|plastered|painted_wall|drywall|wallpaper|gypsum',
    'Concrete': r'concrete|cement',
    'Brick': r'brick|brickwork',
    'Textile': r'carpet|rug_|fabric|linen|leather|woven|boucle|denim',
    'Outdoor': r'paving|pavement|cobble|gravel|grass|pebbles|asphalt|decking|lawn',
    'Metal': r'metal|brushed|steel|aluminium|copper|corrugated',
}
SAFE = re.compile(r'^[a-zA-Z0-9_-]+$')


def read(url, limit):
    target = urlsplit(url)
    if target.scheme != 'https' or target.hostname not in ('api.polyhaven.com','dl.polyhaven.org','dl.polyhaven.com'):
        raise ValueError('Unexpected source: '+str(target.hostname))
    for attempt in range(4):
        try:
            with urlopen(Request(url, headers={'User-Agent':AGENT}), timeout=45) as resp:
                payload = resp.read(limit + 1)
                if len(payload) > limit:
                    raise ValueError('Asset exceeds stated size')
                return payload
        except (HTTPError, URLError, TimeoutError) as exc:
            if attempt == 3 or getattr(exc,'code',0) in (403,404):
                raise
            time.sleep(12 if getattr(exc,'code',0)==429 else 2**attempt)


def metadata(path):
    return json.loads(read(API + path, 24_000_000))


def candidates(all_assets):
    # Round robin keeps the collection useful across different kinds of room.
    buckets = {k: [] for k in PRIORITY}
    for key, item in sorted(all_assets.items(), key=lambda pair: -pair[1].get('download_count',0)):
        if not SAFE.match(key) or item.get('type') != 1 or re.search(
            'broken|demolished|damaged|debris|abandoned|ruin|rubble|dirty|muddy|decayed|torn|mossy|graffiti', key):
            continue
        if (item.get('max_resolution') or [0])[0]<4096:
            continue
        for group,pattern in PRIORITY.items():
            if re.search(pattern, key):
                buckets[group].append(key)
                break
    for i in range(max(map(len,buckets.values()))):
        for group, ids in buckets.items():
            if i<len(ids):
                yield group,ids[i]


def choose(all_assets):
    selected = []
    seen = set()
    total = 0
    for index,(group, key) in enumerate(candidates(all_assets)):
        if index>=170 or TARGET-total<1_200_000:
            break
        time.sleep(.5)
        try:
            maps = metadata('files/'+key)
        except HTTPError as err:
            if err.code == 404:
                continue
            raise
        if index==0:
            print('Map names:',list(maps),flush=True)
        for size in ('4k','2k'):
            try:
                files = {kind:maps[api_name][size]['jpg'] for kind,api_name in TYPES.items()}
            except KeyError:
                continue
            # A few different scans can share a constant roughness map.
            # Content address the library and count only distinct files.
            if files['color']['md5'] in seen:
                break
            cost = sum(f['size'] for f in files.values() if f['md5'] not in seen)
            if total+cost>TARGET-300_000:
                continue
            a=all_assets[key]
            dimensions=a.get('dimensions') or [2000,2000]
            selected.append(dict(id=key,name=a['name'],category=group,
                author=', '.join(a['authors']),resolution=size,metres=[v/1000 for v in dimensions[:2]],
                files={k:{f:v[f] for f in ('md5','url','size')} for k,v in files.items()}))
            seen.update(f['md5'] for f in files.values())
            total+=cost
            print(len(selected),key,size,total,flush=True)
            break
    if total<TARGET*.985:
        raise ValueError(f'Not enough distinct materials ({total} bytes)')
    return selected


def fetch(item):
    path,source=item
    def ok(payload):
        return (len(payload)==source['size'] and payload[:2]==b'\xff\xd8' and
                hashlib.md5(payload,usedforsecurity=False).hexdigest()==source['md5'])
    if path.exists() and ok(path.read_bytes()):
        return
    data=read(source['url'],source['size'])
    if not ok(data):
        raise ValueError('Incorrect download: '+source['url'])
    path.write_bytes(data)
    time.sleep(.25)


def build(directory, manifest):
    directory.mkdir(exist_ok=True, parents=True)
    tasks={}
    library=[]
    for material in manifest:
        row={k:v for k,v in material.items() if k!='files'}
        for field,source in material['files'].items():
            if not re.fullmatch(r'[0-9a-f]{32}',source['md5']):
                raise ValueError('Invalid material ID')
            file=source['md5']+'.jpg'
            tasks[directory/file]=source
            row[field]=file
        library.append(row)
    with ThreadPoolExecutor(3) as pool:
        for i,_ in enumerate(pool.map(fetch,tasks.items()),1):
            if i%10==0:
                print(f'Verified {i}/{len(tasks)} images',flush=True)
    (directory/'catalog.js').write_text('window.FORMA_MATERIALS='+json.dumps(library,ensure_ascii=True)+';\n')
    (directory/'CREDITS.txt').write_text('Poly Haven • CC0 1.0 • https://polyhaven.com/license\n\n' +
        ''.join(f"{m['name']} — {m['author']} · https://polyhaven.com/a/{m['id']}\n" for m in library))
    print('Complete:',len(library),'materials,',sum(p.stat().st_size for p in tasks),'bytes')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--select',action='store_true',help='Choose a fresh catalog from Poly Haven')
    parser.add_argument('--manifest',type=Path,default=Path('tools/materials.lock.json'))
    parser.add_argument('--output',type=Path,default=Path('materials'))
    args=parser.parse_args()
    if args.select:
        catalog=choose(metadata('assets?t=textures'))
        args.manifest.write_text(json.dumps(catalog,indent=2)+'\n')
    build(args.output,json.loads(args.manifest.read_text()))
