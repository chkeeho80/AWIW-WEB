"""Verify an AWIW node-only package without importing nodes or touching user data."""
from __future__ import annotations

import argparse
import ast
import hashlib
import json
from pathlib import Path


def is_link(path: Path) -> bool:
    return path.is_symlink() or getattr(path, 'is_junction', lambda: False)()


def verify(root: Path, user_prompts: Path | None = None) -> dict:
    root = root.resolve(strict=True)
    manifest = json.loads((root / 'node-only-manifest.json').read_text(encoding='utf-8'))
    assert manifest['profile'] == 'node-only'
    expected = {'node-only-manifest.json'}
    total_bytes = 0
    for entry in manifest['files']:
        relative = Path(entry['path'])
        assert not relative.is_absolute() and not relative.drive and '..' not in relative.parts
        path = root / relative
        assert path.resolve().is_relative_to(root) and not path.is_symlink(), str(path)
        data = path.read_bytes()
        assert len(data) == entry['bytes'], str(path)
        assert hashlib.sha256(data).hexdigest() == entry['sha256'], str(path)
        if path.suffix == '.py':
            ast.parse(data.decode('utf-8-sig'), filename=str(path))
        assert relative.as_posix() not in expected, 'Duplicate manifest entry'
        expected.add(relative.as_posix())
        total_bytes += len(data)
    checked_prompts = 0
    private_prompts = set()
    if user_prompts is not None:
        assert not is_link(user_prompts), 'User prompt source must not be a link'
        source = user_prompts.resolve(strict=True)
        assert source.is_dir(), 'User prompt source must be a directory'
        assert not source.is_relative_to(root) and not root.is_relative_to(source), 'Use an independent original prompt source'
        verified_prompts = set()
        for original in source.rglob('*'):
            assert not is_link(original), str(original)
            if not original.is_file():
                continue
            assert original.resolve(strict=True).is_relative_to(source), str(original)
            relative = Path('features/SystemPromptLibrary/prompts') / original.relative_to(source)
            installed = root / relative
            assert installed.is_file() and not installed.is_symlink() and installed.resolve(strict=True).is_relative_to(root), str(relative)
            assert original.read_bytes() == installed.read_bytes(), str(relative)
            # Managed updates retain the clean distribution manifest. Accept only
            # explicit source files whose installed bytes were verified above;
            # never exempt the entire user-prompt directory from inventory checks.
            name = relative.as_posix()
            verified_prompts.add(name)
            if name not in expected:
                private_prompts.add(name)
                expected.add(name)
            checked_prompts += 1
        assert set(manifest.get('preserved_user_prompt_files', [])).issubset(verified_prompts), 'An original preserved prompt is missing from the comparison source'
    actual = set()
    for candidate in root.rglob('*'):
        assert not is_link(candidate), str(candidate)
        if candidate.is_file():
            actual.add(candidate.relative_to(root).as_posix())
    assert actual == expected, {'extra': sorted(actual - expected), 'missing': sorted(expected - actual)}
    for removed in ('apps', 'services', 'Launcher', 'resources', 'tests', '.git'):
        assert not (root / removed).exists(), removed
    contract = json.loads((root / 'contracts/awiw_contracts.json').read_text(encoding='utf-8'))
    assert contract['pack']['distribution'] == 'node-only'
    assert contract['pack']['registration']['registered_node_count'] == manifest['canonical_node_count'] == 22
    return {'root': str(root), 'verified_files': len(expected), 'runtime_bytes': total_bytes,
            'canonical_nodes': 22, 'verified_user_prompt_files': checked_prompts,
            'verified_private_prompt_files': len(private_prompts)}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root', type=Path)
    parser.add_argument('--user-prompts', type=Path, help='Original prompt directory: allow only its byte-identical files in an installed pack in addition to the strict bundle manifest.')
    args = parser.parse_args()
    print(json.dumps(verify(args.root, args.user_prompts), ensure_ascii=False))
