"""Stage only the production sidecars in a new tree, verify Windows binary identities."""
import argparse
from hashlib import file_digest
import json
from pathlib import Path
import shutil
import struct
import stat

EXCLUDED = {"libportaudio32bit.dll", "libportaudio32bit-asio.dll", "libportaudioarm64.dll",
            "libportaudioarm64-asio.dll", "libportaudio.dylib"}
DENIED = {"api_key.bin", "config.json", "modern-ai-settings.json", "model.int8.onnx",
          "tokens.txt", "pyside6", "shiboken6", "naiwa-ai-test.exe", "web_session", "profile"}


def inspect(path: Path) -> str:
    with path.open('rb') as handle:
        if handle.read(2) != b'MZ':
            raise ValueError(path.name)
        handle.seek(60)
        handle.seek(int.from_bytes(handle.read(4), 'little'))
        if handle.read(4) != b'PE\0\0':
            raise ValueError(path.name)
        machine = struct.unpack('<H', handle.read(2))[0]
        handle.seek(18, 1)
        magic = struct.unpack('<H', handle.read(2))[0]
        if (machine, magic) == (0x8664, 0x20b):
            return 'amd64'
        # Managed framework reference assemblies may be IL-only AnyCPU.
        if (machine, magic) == (0x14c, 0x10b) and path.suffix.lower() == '.dll':
            handle.seek(-26, 1)
            offset = handle.tell()
            handle.seek(offset + 6)
            sections, = struct.unpack('<H', handle.read(2))
            handle.seek(offset + 20)
            header, = struct.unpack('<H', handle.read(2))
            handle.seek(offset + 24 + 96 + 14 * 8)
            rva, size = struct.unpack('<II', handle.read(8))
            if rva and size >= 20:
                handle.seek(offset + 24 + header)
                for _ in range(sections):
                    _, _, address, length, position = struct.unpack('<8sIIII16x', handle.read(40))
                    if address <= rva and rva + 20 <= address + length:
                        handle.seek(position + rva - address + 16)
                        flags, = struct.unpack('<I', handle.read(4))
                        if flags & 3 == 1:
                            return 'managed_anycpu'
                        break
        raise ValueError(f'Unexpected PE {path.name} {machine:04x}/{magic:04x}')


def check_pet_assets(rows, *, silent=False):
    # The modern user guide replaces the legacy feedback leaflet. All actual
    # animation/audio resources and the pet copyright notice stay byte-identical.
    manifest = Path(__file__).resolve().parents[3] / 'app/build/pet-assets.json'
    required = json.loads(manifest.read_text(encoding='utf-8'))
    required.pop('使用说明.txt', None)
    if silent:
        required = {name: digest for name, digest in required.items()
                    if name == 'LICENSE' or name.endswith('.nwp')}
    assets = {r['file'].removeprefix('sidecars/pet/'): r['sha256'] for r in rows
              if r['file'].startswith('sidecars/pet/') and
              (r['file'].lower().endswith(('.nwp', '.mp3', '.wav')) or r['file'] == 'sidecars/pet/LICENSE')}
    if assets != required:
        raise ValueError('Mismatched pet artwork, audio or license')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--public-notices', type=Path,
                        help='Stage the public edition with verified animation, without audio, ASIO or VC runtime')
    for name in ('main', 'python', 'pet', 'dest'):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    if args.python.parent.name != 'production' or args.python.name != 'naiwa-ai':
        raise ValueError('Expected a production worker directory')
    args.dest.mkdir(parents=True, exist_ok=False)
    shutil.copy2(args.main, args.dest / 'AskPane.exe')
    public = args.public_notices is not None
    if public:
        notices = args.public_notices
        if not (notices / 'NOTICE.md').is_file():
            raise ValueError('Missing public license inventory')
        for file in notices.rglob('*'):
            if file.is_symlink() or getattr(file.lstat(), 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT:
                raise ValueError('Unsafe notice path')
            if file.is_file() and file.suffix not in {'.md', '.txt', '.crate', '.gz'}:
                raise ValueError('Unexpected license payload')
        shutil.copytree(notices, args.dest / 'sidecars/notices')
    for component in ('python', 'pet'):
        source = getattr(args, component)
        for path in source.rglob('*'):
            if (path.is_symlink() or getattr(path.lstat(), 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
                    or path.name.lower() in DENIED):
                raise ValueError('Forbidden file in payload')
            if not path.is_file() or ".github" in path.relative_to(source).parts:
                continue
            if path.suffix.lower() == '.py' and path.parent.name in ('sherpa_onnx', '_sounddevice_data'):
                # PyInstaller already includes the imported modules in its frozen archive.
                continue
            if path.suffix.lower() in {'.log', '.db', '.sqlite', '.pdb', '.py', '.ps1', '.cmd'}:
                raise ValueError('Unwanted payload: ' + path.suffix)
            if public and (path.name.lower() in {'vcruntime140.dll', 'libportaudio64bit-asio.dll'}
                           or path.name in {'INSTALLER', 'REQUESTED', 'RECORD'}):
                continue
            if path.name in EXCLUDED or path.suffix.lower() in {'.h', '.lib'}:
                continue
            if public and component == 'pet':
                rel = path.relative_to(source)
                satellite = (len(rel.parts) == 2 and rel.parent.name in
                             {'cs', 'de', 'es', 'fr', 'it', 'ja', 'ko', 'pl', 'pt-BR', 'ru',
                              'tr', 'zh-Hans', 'zh-Hant'} and rel.name.endswith('.resources.dll'))
                if (not satellite and (len(rel.parts) != 1 or
                        (rel.name != 'LICENSE' and rel.suffix.lower() not in {'.dll', '.nwp'}
                         and rel.name not in {'奶蛙桌宠.exe', 'createdump.exe', '奶蛙桌宠.deps.json',
                                             '奶蛙桌宠.runtimeconfig.json'}))):
                    raise ValueError('Unexpected pet payload: ' + rel.name)
            target = args.dest / 'sidecars' / component / path.relative_to(source)
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(path, target)
    required = ['python/naiwa-ai.exe', 'python/naiwa-attachment-worker.exe', 'python/THIRD_PARTY_NOTICES.txt']
    required.extend(['pet/奶蛙桌宠.exe', 'pet/奶蛙桌宠.dll', 'pet/素材.nwp', 'pet/coreclr.dll'])
    if public:
        required.append('python/_internal/_sounddevice_data/portaudio-binaries/libportaudio64bit.dll')
    for name in required:
        if not (args.dest / 'sidecars' / name).is_file():
            raise ValueError('Missing ' + name)
    rows = []
    for path in sorted(args.dest.rglob('*')):
        if path.is_file():
            pe = inspect(path) if path.suffix.lower() in ('.exe', '.dll', '.pyd') else None
            with path.open('rb') as stream:
                rows.append(dict(file=path.relative_to(args.dest).as_posix(), sha256=file_digest(stream, 'sha256').hexdigest(),
                                 bytes=path.stat().st_size, architecture=pe))
    if public:
        for row in rows:
            name = row['file'].lower()
            if ('asio.dll' in name or 'vcruntime' in name
                    or name.endswith(('.mp3', '.wav', '.sqlite3', '.onnx', '.pfx', '.key'))):
                raise ValueError('Non-public entry: ' + name)
    check_pet_assets(rows, silent=public)
    args.dest.with_suffix('.manifest.json').write_text(json.dumps(rows, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(dict(files=len(rows), amd64=sum(r['architecture']=='amd64' for r in rows),
                          managed=sum(r['architecture']=='managed_anycpu' for r in rows), bytes=sum(r['bytes'] for r in rows))))


if __name__ == '__main__':
    main()
