"""Local packaging checks. Does not start the client or print matched values."""
import argparse
import hashlib
import re
import sys
import zipfile
from pathlib import Path, PurePosixPath

ROOT = Path(__file__).resolve().parents[1]
SENSITIVE = re.compile(
    rb"(?i)(?:\bsk-[a-z0-9_-]{20,}|gh[pousr]_[a-z0-9]{25,}|github_pat_[a-z0-9_]{30,}"
    rb"|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY|https?://[^/\s@]+:[^/\s@]+@"
    rb"|\b[A-Z]:[\\/](?:Users|Documents and Settings)[\\/]|/(?:home|Users)/[a-z0-9_.-]+/)"
)
UNWANTED = {'.jks', '.p12', '.keystore', '.pem', '.key', '.sqlite', '.db', '.log',
            '.map', '.zip', '.har', '.jsonl', '.bak', '.hprof'}
REQUIRED = ('LICENSE', 'THIRD-PARTY-NOTICES.txt')


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def inspect(name, data):
    path = PurePosixPath(name)
    require(not path.is_absolute() and '..' not in path.parts and '\\' not in name,
            'Invalid archive path')
    require(path.suffix.lower() not in UNWANTED and not path.name.startswith('.env')
            and not {'.git', 'node_modules', '.gradle', 'local.properties'} & set(path.parts),
            'Unexpected private or development file')
    require(not SENSITIVE.search(data.replace(b'\0', b'')), 'Possible credential or local path')
    return hashlib.sha256(data).digest()


def tree(directory):
    require(directory.is_dir(), 'Build directory missing')
    result = {}
    for file in directory.rglob('*'):
        require(not file.is_symlink() and file.resolve().is_relative_to(directory.resolve()),
                'Unexpected filesystem link')
        if file.is_file():
            name = file.relative_to(directory).as_posix()
            result[name] = inspect(name, file.read_bytes())
    return result


def compare(web, public):
    require(set(public) - set(web) <= {'cordova.js', 'cordova_plugins.js'},
            'Unexpected Android Web assets')
    require(all(public.get(k) == v for k, v in web.items()), 'Android Web assets differ from dist')


def run():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--android', action='store_true', help='Check assets after Capacitor sync')
    parser.add_argument('--apk', type=Path, help='Check a trusted, locally built APK')
    args = parser.parse_args()
    web = tree(ROOT / 'dist')
    require('index.html' in web and any(n.endswith('.js') for n in web), 'Web build incomplete')
    for name in REQUIRED:
        require(web.get(name) == hashlib.sha256((ROOT / name).read_bytes()).digest(),
                'Missing or changed license text')
    print('PASS dist and licenses', len(web))
    if args.android:
        public = tree(ROOT / 'android/app/src/main/assets/public')
        compare(web, public)
        print('PASS synced assets', len(public))
    if args.apk:
        public = {}
        with zipfile.ZipFile(args.apk) as archive:
            require(len(set(archive.namelist())) == len(archive.infolist()), 'Duplicate APK entries')
            require('AndroidManifest.xml' in archive.namelist(), 'Missing Android manifest')
            for entry in archive.infolist():
                digest = inspect(entry.filename, archive.read(entry))
                if entry.filename.startswith('assets/public/') and not entry.is_dir():
                    public[entry.filename.removeprefix('assets/public/')] = digest
        compare(web, public)
        print('PASS APK content and embedded Web files', len(public))


if __name__ == '__main__':
    try:
        run()
    except (OSError, ValueError, zipfile.BadZipFile) as error:
        print('FAIL', str(error) if isinstance(error, ValueError) else type(error).__name__)
        sys.exit(1)

