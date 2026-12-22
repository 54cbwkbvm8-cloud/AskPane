"""Check the same allowlist used by the Windows staging command, without a VM."""
from pathlib import Path
import json
import runpy
import unittest

check = runpy.run_path(str(Path(__file__).with_name('assemble-runtime.py')))['check_pet_assets']
assets = json.loads((Path(__file__).resolve().parents[3] / 'app/build/pet-assets.json').read_text('utf-8'))


class CompanionDistribution(unittest.TestCase):
    def setUp(self):
        self.rows = [dict(file='sidecars/pet/' + k, sha256=v) for k, v in assets.items()
                     if k.endswith('.nwp') or k == 'LICENSE']

    def test_silent_package_requires_original_artwork_and_license(self):
        check(self.rows, silent=True)
        for name in ('LICENSE', '素材.nwp'):
            with self.assertRaises(ValueError):
                check([r for r in self.rows if not r['file'].endswith('/' + name)], silent=True)
        with self.assertRaises(ValueError):
            check(self.rows[:-1] + [dict(self.rows[-1], sha256='0'*64)], silent=True)

    def test_full_development_assets_are_not_a_silent_distribution(self):
        full = self.rows + [dict(file='sidecars/pet/' + k, sha256=v) for k, v in assets.items()
                            if k.endswith(('.wav', '.mp3'))]
        check(full)
        with self.assertRaises(ValueError):
            check(full, silent=True)


if __name__ == '__main__':
    unittest.main()
