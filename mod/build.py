# Builds asdev1us.battlesync_<version>.wotmod.
#
#   python mod/build.py [game_version] [--install "C:/Games/World_of_Tanks_EU"]
#
# Sources are compiled with Python 2.7 (the client's Python, C:\Python27 by
# default, or the PY27 environment variable). The archive is stored without
# compression, with directory entries, like the game's own .wotmod files.
import argparse
import os
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile

ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOT, 'src')
DIST = os.path.join(ROOT, 'dist')
PY27 = os.environ.get('PY27', r'C:\Python27\python.exe')
ARC_BASE = 'res/scripts/client/gui/mods'
DATE = (2026, 1, 1, 0, 0, 0)


def mod_version():
    with open(os.path.join(SRC, 'battlesync', 'storage.py')) as f:
        return re.search(r"MOD_VERSION = '([^']+)'", f.read()).group(1)


def sources():
    out = [('mod_battlesync.py', 'mod_battlesync.py')]
    for name in sorted(os.listdir(os.path.join(SRC, 'battlesync'))):
        if name.endswith('.py'):
            out.append((os.path.join('battlesync', name), 'battlesync/' + name))
    return out


def compile27(src_rel):
    src = os.path.join(SRC, src_rel)
    tmp = tempfile.mkdtemp()
    try:
        target = os.path.join(tmp, 'out.pyc')
        embedded = 'scripts/client/gui/mods/' + src_rel.replace(os.sep, '/')
        code = 'import py_compile,sys;py_compile.compile(sys.argv[1], sys.argv[2], sys.argv[3], doraise=True)'
        subprocess.check_call([PY27, '-E', '-s', '-c', code, src, target, embedded])
        with open(target, 'rb') as f:
            data = f.read()
        assert data[:4] == b'\x03\xf3\r\n', 'not Python 2.7 bytecode'
        return data
    finally:
        shutil.rmtree(tmp)


def build():
    version = mod_version()
    meta = ('<root>\n'
            '    <id>asdev1us.battlesync</id>\n'
            '    <version>%s</version>\n'
            '    <name>BattleSync</name>\n'
            '    <description>Saves full battle results and a battle timeline after every battle.</description>\n'
            '</root>\n' % version).encode('utf-8')
    if not os.path.isdir(DIST):
        os.makedirs(DIST)
    path = os.path.join(DIST, 'asdev1us.battlesync_%s.wotmod' % version)
    files = [(ARC_BASE + '/' + arc[:-3] + '.pyc', compile27(rel)) for rel, arc in sources()]
    dirs = set()
    for name, _ in files:
        parts = name.split('/')[:-1]
        for i in range(1, len(parts) + 1):
            dirs.add('/'.join(parts[:i]) + '/')
    with zipfile.ZipFile(path, 'w', zipfile.ZIP_STORED) as z:
        z.writestr(zipfile.ZipInfo('meta.xml', DATE), meta)
        for d in sorted(dirs):
            z.writestr(zipfile.ZipInfo(d, DATE), b'')
        for name, data in files:
            z.writestr(zipfile.ZipInfo(name, DATE), data)
    return path


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('game_version', nargs='?', default='2.4.2.2')
    ap.add_argument('--install', help='game folder; copies the .wotmod into mods/<game_version>/')
    args = ap.parse_args()
    path = build()
    print('built', path)
    if args.install:
        target_dir = os.path.join(args.install, 'mods', args.game_version)
        if not os.path.isdir(target_dir):
            sys.exit('no such folder: %s' % target_dir)
        for name in os.listdir(target_dir):
            if name.startswith('asdev1us.battlesync_') and name.endswith('.wotmod'):
                os.remove(os.path.join(target_dir, name))
        shutil.copy2(path, target_dir)
        print('installed into', target_dir)


if __name__ == '__main__':
    main()
