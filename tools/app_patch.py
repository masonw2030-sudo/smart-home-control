"""Offline, user-initiated Forma package transition. No network or profile access."""
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import shutil
import subprocess
import sys
import tempfile
import zipfile


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def member(root, name):
    parts=PurePosixPath(name).parts
    if not parts or any(s in ('..','/','.') or ':' in s or '\\' in s for s in parts):
        raise ValueError('Invalid path in patch')
    path=root.joinpath(*parts)
    if not path.parent.resolve().is_relative_to(root):
        raise ValueError('Path leaves the application folder')
    return path


def stage(original, out, patch):
    # Reconstruct a clean allowlisted tree. Never modify files in the old app.
    original=original.resolve(strict=True)
    out.mkdir()
    out=out.resolve()
    with zipfile.ZipFile(patch) as archive:
        manifest=json.loads(archive.read('manifest.json'))
        kind=manifest['edition']
        marker={'Mac':'Contents/MacOS/Forma','Windows':'Forma.exe','Portable':'server.py'}[kind]
        if not member(original,marker).is_file():
            raise ValueError('Select the correct Forma application or extracted folder.')
        for name in manifest['dirs']:
            member(out,name).mkdir(exist_ok=True,parents=True)
        for name,entry in manifest['files'].items():
            dest=member(out,name)
            dest.parent.mkdir(exist_ok=True,parents=True)
            if entry['reuse']:
                old=member(original,name)
                if old.is_symlink() or not old.is_file():
                    raise ValueError('This installation cannot supply '+name)
                shutil.copyfile(old,dest)
            else:
                with archive.open(entry['hash']) as src,dest.open('xb') as dst:
                    shutil.copyfileobj(src,dst)
            if digest(dest)!=entry['hash']:
                raise ValueError('Verification failed for '+name+'. Use the matching base edition or full package.')
            dest.chmod(entry['mode'] & 0o777)
        # Recreate links only after all writes, then validate the complete graph.
        for name,link in manifest['links'].items():
            if os.path.isabs(link):
                raise ValueError('Unexpected absolute link')
            member(out,name).symlink_to(link)
        for name in manifest['links']:
            if not member(out,name).resolve(strict=True).is_relative_to(out):
                raise ValueError('Invalid link in application')
    if kind=='Mac':
        subprocess.run(['/usr/bin/codesign','--verify','--deep','--strict',str(out)],check=True)
    if kind=='Portable' and (original/'materials').exists():
        folder=original/'materials'
        if folder.is_symlink() or any(item.is_symlink() for item in folder.rglob('*')):
            raise ValueError('Custom material links require a manual upgrade.')
        shutil.copytree(folder,out/'materials')
    return kind


def apply(target,patch):
    if target.is_symlink():
        raise ValueError('Choose the actual app, not a shortcut.')
    target=target.resolve(strict=True)
    backup=target.with_name(target.stem+' before Forma update'+target.suffix)
    if backup.exists() or backup.is_symlink():
        raise ValueError('Keep your existing backup in another folder before updating again.')
    with tempfile.TemporaryDirectory(prefix='Forma-stage-',dir=target.parent) as tmp:
        replacement=Path(tmp)/target.name
        stage(target,replacement,patch)
        target.rename(backup)
        try:
            replacement.rename(target)
        except BaseException:
            backup.rename(target)
            raise
    return backup


def main():
    if sys.version_info<(3,11):
        raise ValueError('Use Python 3.11 or later.')
    patch=Path(__file__).resolve().with_name('payload.zip')
    with zipfile.ZipFile(patch) as z:
        info=json.loads(z.read('manifest.json'))
    print('Forma',info['version'],info['edition'],'patch')
    print('Quit Forma. A backup will be kept beside your current app.')
    print('For Mac select Forma.app. On Windows select the folder containing Forma.exe.')
    print('For Core or Full select the folder containing server.py. Full needs 1 GB free for its local backup.')
    path=input('Enter the path here or drag it into this window, then press Return: ').strip()
    if not path:return
    if os.name!='nt':
        import shlex
        if not Path(path).expanduser().exists():path=shlex.split(path)[0]
    target=Path(path.strip('"')).expanduser().absolute()
    print('Update',target)
    if input('Type UPDATE to confirm: ').strip()!='UPDATE':return
    print('Verifying app files…')
    backup=apply(target,patch)
    print('Verified. Open Forma from its usual location. Previous version:',backup)


if __name__=='__main__':
    try:main()
    except (Exception,KeyboardInterrupt) as error:
        print('Patch stopped:',error)
        sys.exit(1)
