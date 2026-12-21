"""Compare an NSIS installation to the local staged runtime, including Tauri's bundle marker."""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path


def verify(source: Path, installed: Path) -> dict:
    rows = json.loads(source.with_suffix('.manifest.json').read_text(encoding='utf-8'))
    expected = {item['file']: item['sha256'] for item in rows}
    actual = {p.relative_to(installed).as_posix(): p for p in installed.rglob('*') if p.is_file()}
    if len(expected) != len(rows) or set(actual) != set(expected) | {'uninstall.exe'}:
        raise ValueError('Unexpected installation inventory')
    marker = False
    username = os.environ.get('USERNAME', '').lower()
    for name, digest in expected.items():
        data = actual[name].read_bytes()
        if len(username) >= 5 and any(username.encode(codec) in data.lower()
                                      for codec in ('utf-8', 'utf-16-le')):
            raise ValueError('Build account name in ' + name)
        if sha256(data).hexdigest() == digest:
            continue
        if name != 'naiwa-modern.exe':
            raise ValueError('Changed payload ' + name)
        original = (source / name).read_bytes()
        if sha256(original).hexdigest() != digest:
            raise ValueError('Staged binary changed')
        at = next(i for i, (a, b) in enumerate(zip(original, data)) if a != b)
        if original[at:at+3] != b'UNK' or original[:at] + b'NSS' + original[at+3:] != data:
            raise ValueError('Unexpected modification outside Tauri marker')
        marker = True
    return dict(payloads=len(expected), nsis_marker=marker, app=sha256(actual['naiwa-modern.exe'].read_bytes()).hexdigest(),
                uninstaller=sha256(actual['uninstall.exe'].read_bytes()).hexdigest())


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('installed', type=Path)
    args = parser.parse_args()
    print(json.dumps(verify(args.source, args.installed)))
