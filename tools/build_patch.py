"""Make an offline patch from two extracted, verified Forma editions."""
from pathlib import Path
import json, os, stat, subprocess, sys, tempfile, zipfile
from app_patch import digest, apply
import shutil


def describe(root):
    result=dict(files={},dirs=[],links={})
    for path in sorted(root.rglob('*')):
        name=path.relative_to(root).as_posix()
        if path.is_symlink():result['links'][name]=os.readlink(path)
        elif path.is_dir():result['dirs'].append(name)
        else:result['files'][name]={'hash':digest(path),'mode':stat.S_IMODE(path.stat().st_mode)}
    return result


def build(kind,old,new,output):
    sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
    import updates
    data=describe(new)
    data.update(edition=kind,version=updates.BASE)
    target=output/('Forma-'+kind+'-Patch.zip')
    with tempfile.TemporaryDirectory() as temp:
        tmp=Path(temp)
        payload=tmp/'payload.zip'
        added=set()
        with zipfile.ZipFile(payload,'w',zipfile.ZIP_DEFLATED,compresslevel=9) as z:
            for path,f in data['files'].items():
                before=old/path
                f['reuse']=before.is_file() and not before.is_symlink() and digest(before)==f['hash']
                if not f['reuse'] and f['hash'] not in added:
                    z.write(new/path,f['hash'])
                    added.add(f['hash'])
            z.writestr('manifest.json',json.dumps(data,sort_keys=True))
        # Exercise the exact offline installer and ensure a complete, reversible tree.
        installed=tmp/old.name
        shutil.copytree(old,installed,symlinks=True)
        backup=apply(installed,payload)
        assert describe(installed)==describe(new) and describe(old)==describe(backup)
        if kind!='Portable':
            binary=installed/('Contents/MacOS/Forma' if kind=='Mac' else 'Forma.exe')
            subprocess.run([str(binary.resolve()),'--check-build'],check=True,timeout=90)
        with zipfile.ZipFile(target,'w',zipfile.ZIP_DEFLATED) as z:
            prefix='Forma-'+kind+'-Patch/'
            z.write(payload,prefix+'payload.zip',compress_type=zipfile.ZIP_STORED)
            z.write(Path(__file__).with_name('app_patch.py'),prefix+'update.py')
            command=tmp/'Update.command'
            command.write_text('#!/bin/sh\ncd "$(dirname "$0")" || exit 1\npython3 -I update.py\n',newline='\n')
            command.chmod(0o755)
            if kind!='Windows':z.write(command,prefix+command.name)
            if kind!='Mac':z.writestr(prefix+'Update.cmd','@echo off\r\ncd /d "%~dp0"\r\npy -3 -I update.py\r\npause\r\n')
            z.writestr(prefix+'README.txt',f"""Forma {updates.BASE} optional native patch for {kind} 2.4.0, including installations with interface updates.

Download only from the project release and check the ZIP checksum before opening. Quit Forma. Keep a separate backup of ~/.forma. Requires Python 3.11+. Extract this entire folder. Open Update.command on Mac or Update.cmd on Windows, or run python3 -I update.py from this folder. Follow the prompts. Respect OS security warnings. If blocked or incompatible, use the matching release package.

The updater works offline. It reuses matching files from the previous installation, verifies the staged app and keeps the original alongside it. Full copies its materials locally. Custom files remain in the backup. Reopen the usual app once complete. To roll back, quit Forma and restore the previous folder under its original name. Older engines do not enforce household restrictions.
""")
    target.with_name(target.name+'.sha256').write_text(digest(target)+'  '+target.name+'\n',newline='\n')
    print(target,target.stat().st_size,'bytes,',len(added),'new objects,',sum(f['reuse'] for f in data['files'].values()),'reused files')


if __name__=='__main__':
    build(sys.argv[1],*(Path(x) for x in sys.argv[2:]))
