"""Verifier regressions use isolated temporary packs; no ComfyUI runtime imports."""
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('verify_node_only_pack', Path(__file__).parents[1] / 'tools/verify-node-only-pack.py')
verifier = importlib.util.module_from_spec(spec)
spec.loader.exec_module(verifier)
PROMPTS = Path('features/SystemPromptLibrary/prompts')


class InstalledPackVerification(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix='awiw-pack-verifier-')
        self.addCleanup(self.temporary.cleanup)
        self.base = Path(self.temporary.name)
        self.root = self.base / 'installed'
        self.source = self.base / 'original-prompts'
        self.source.mkdir()
        files = {
            'contracts/awiw_contracts.json': json.dumps({'pack': {'distribution': 'node-only', 'registration': {'registered_node_count': 22}}}).encode(),
            '__init__.py': b'NODE_COUNT = 22\n',
            (PROMPTS / 'example.txt').as_posix(): b'bundled example',
        }
        self.manifest = {'profile': 'node-only', 'canonical_node_count': 22, 'preserved_user_prompt_files': [], 'files': []}
        for relative, data in files.items():
            self.write(self.root / relative, data)
            self.manifest['files'].append({'path': relative, 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()})
        self.save_manifest()
        self.write(self.source / 'example.txt', b'bundled example')

    @staticmethod
    def write(file, data):
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_bytes(data)

    def save_manifest(self):
        self.write(self.root / 'node-only-manifest.json', json.dumps(self.manifest).encode())

    def private(self, name='nested/private.txt', data=b'private user text'):
        self.write(self.source / name, data)
        self.write(self.root / PROMPTS / name, data)

    def test_clean_bundle_stays_strict(self):
        self.assertEqual(verifier.verify(self.root)['canonical_nodes'], 22)
        self.private()
        with self.assertRaisesRegex(AssertionError, 'extra'):
            verifier.verify(self.root)

    def test_installed_manifest_can_stay_clean_with_verified_private_files(self):
        self.private()
        before = (self.root / 'node-only-manifest.json').read_bytes()
        result = verifier.verify(self.root, self.source)
        self.assertEqual(result['verified_user_prompt_files'], 2)
        self.assertEqual(result['verified_private_prompt_files'], 1)
        self.assertEqual(result['verified_files'], len(self.manifest['files']) + 2)
        self.assertEqual((self.root / 'node-only-manifest.json').read_bytes(), before)

    def test_changed_private_bytes_and_missing_copy_are_rejected(self):
        self.private()
        installed = self.root / PROMPTS / 'nested/private.txt'
        installed.write_bytes(b'changed private text')
        with self.assertRaises(AssertionError):
            verifier.verify(self.root, self.source)
        installed.unlink()
        with self.assertRaises(AssertionError):
            verifier.verify(self.root, self.source)

    def test_unknown_prompt_or_unrelated_extra_is_never_allowed(self):
        self.private()
        for relative in [PROMPTS / 'not-in-original.txt', Path('unrelated.py')]:
            self.write(self.root / relative, b'extra')
            with self.assertRaisesRegex(AssertionError, 'extra'):
                verifier.verify(self.root, self.source)
            (self.root / relative).unlink()

    def test_runtime_hash_and_canonical_count_remain_mandatory(self):
        self.private()
        (self.root / '__init__.py').write_bytes(b'NODE_COUNT = 23\n')
        with self.assertRaises(AssertionError):
            verifier.verify(self.root, self.source)
        (self.root / '__init__.py').write_bytes(b'NODE_COUNT = 22\n')
        self.manifest['canonical_node_count'] = 23
        self.save_manifest()
        with self.assertRaises(AssertionError):
            verifier.verify(self.root, self.source)

    def test_legacy_manifest_containing_preserved_prompts_still_verifies(self):
        self.private()
        relative = (PROMPTS / 'nested/private.txt').as_posix()
        data = (self.root / relative).read_bytes()
        self.manifest['files'].append({'path': relative, 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()})
        self.manifest['preserved_user_prompt_files'] = [relative]
        self.save_manifest()
        self.assertEqual(verifier.verify(self.root, self.source)['verified_user_prompt_files'], 2)
        self.assertEqual(verifier.verify(self.root)['verified_files'], len(self.manifest['files']) + 1)

    def test_installed_directory_cannot_be_its_own_original_source(self):
        with self.assertRaisesRegex(AssertionError, 'independent original'):
            verifier.verify(self.root, self.root / PROMPTS)


if __name__ == '__main__':
    unittest.main()
