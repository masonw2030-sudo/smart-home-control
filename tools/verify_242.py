"""Check the exact one-file 2.4.1 to 2.4.2 transition on the unmodified engine."""
from contextlib import nullcontext
from pathlib import Path
import json
import sys
import tempfile

previous=Path(sys.argv[1]).resolve()
sys.path.insert(0,str(previous))
import server
import updates

root=Path(__file__).resolve().parents[1]
assert server.ROOT==previous and updates.BASE=='2.4.0'
paths=server.STATIC|{'index.html','login.html'}
meta=updates.manifest(root,paths)
meta.update(source=sys.argv[2],version='2.4.2')
assert len(paths)==24
notes="""**Forma 2.4.2 · Larger interface updates**

Open Forma in your main profile. The small automatic part changes only the Updates screen on 2.4.1. Save any edits and reconnect devices after reload.

**One-time engine patch**. The installed engine enforces the original size limit. Open Updates → Enable larger updates to get the patch matching your original 2.4.0 installation, including copies already showing 2.4.1 or 2.4.2 through in-app updates. Check the matching SHA-256, back up ~/.forma, quit Forma and extract the ZIP. Follow README.txt. The helper requires Python 3.11 or later and keeps your previous installation as a backup. Core and Full use Portable-Patch. Full retains its local materials.

Mac is Apple silicon and Windows is x64. For an older engine, a modified installation or a new setup use the complete Mac, Windows or Core package. These independent builds are not notarised or publisher-signed. Respect operating system warnings.

The new engine streams large interface changes to disk and verifies them before activation. The former 512 KiB per-file and 3 MiB total limits no longer block compatible updates. Disk space, browser capabilities, GitHub hosting and the supported interface file list still apply. Native app changes continue to require an explicit installation. This is a 2.4 maintenance release."""
notes+='\n\n'+updates.MARKER+json.dumps(meta,separators=(',',':'))+updates.END+'\n'
with tempfile.TemporaryDirectory() as tmp:
    m=updates.Manager(Path(tmp),previous,paths,True)
    m.fetch=lambda host,path,limit: json.dumps(dict(tag_name='v2.4.2',body=notes)).encode() if host=='api.github.com' else (root/path.rsplit('/',1)[1]).read_bytes()
    check=m.run(dict(action='check'),nullcontext)
    assert check['count']==1 and m.changes()==['updates.js'],check
    assert m.run(dict(action='install',version='2.4.2'),nullcontext)['installed']
    assert updates.Manager(Path(tmp),previous,paths).current=='2.4.2'
    print('Verified one-file update and restart:',check['size'],'bytes')
Path('notes.md').write_text(notes,encoding='utf-8')
