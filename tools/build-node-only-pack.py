"""Build a node-only distribution from the reviewed AWIW node source.

Uses an explicit runtime allowlist. It never replaces an existing directory,
copies a git checkout, or writes to the original pack/user-data directories.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
from pathlib import Path

CORE = (
    '__init__', 'asset_names', 'atomic_io', 'http', 'model_paths',
    'node_contracts', 'node_migrations', 'prompt_ai', 'region_edit',
    'scheduler_compat', 'storage_migration', 'upscale_migration', 'v3', 'v3_registry',
)
WEB_CORE = (
    'content_fit_layout', 'dom', 'frontend_node_badge', 'graph_context',
    'header_icons', 'image_source_picker', 'live_graph', 'model_source_picker',
    'node_migration', 'prompt_handoff', 'subgraph_controls', 'upscale_migration', 'v3_execution',
    'v3_identity', 'v3_image_source', 'v3_panel', 'v3_seed', 'v3_theme',
    'wireless_autolink', 'wireless_selection', 'workflow_wireless_restore', 'workflow_timer',
)
FORBIDDEN = {'apps', 'services', 'Launcher', 'AssetStudio', 'AssetStudioLauncher',
             'DownloadHub', 'ResourcePulse', 'UpdateHub', '.git', '__pycache__'}


def build(source: Path, output: Path, user_prompts: Path | None = None) -> dict:
    source, output = source.resolve(), output.resolve()
    if output.exists():
        raise ValueError(f'Output already exists: {output}')
    if source == output or source in output.parents or output in source.parents:
        raise ValueError('Source and output must be separate directories.')
    contract = json.loads((source / 'contracts/awiw_contracts.json').read_text(encoding='utf-8'))
    if contract['pack'].get('distribution') != 'node-only':
        raise ValueError('Source is not the reviewed node-only variant.')
    files = {'__init__.py', 'README.md', 'requirements.txt',
             'contracts/awiw_contracts.json', 'contracts/native_v3_migration.json',
             'docs/DEVELOPMENT_CONTRACT.md', 'docs/NATIVE_V3_MIGRATION.md',
             'nodes/__init__.py', 'features/__init__.py',
             'web/NodeMigration/node_migration.js',
             'web/LoRAStudio/lora_handoff.js',
             'web/MultilineText/prompt_handoff.js',
             'web/MultilineText/prompt_transfer.js',
             'web/ExecutionProgress/execution_state.js',
             'web/ExecutionProgress/execution_monitor.js',
             'web/WorkflowTemplates/workflow_templates.js',
             'web/WorkflowTemplates/workflow_recipes.js',
             'web/WorkflowTemplates/workflow_handoff.js',
             'web/WorkflowTemplates/workflow_open.js',
             'web/WorkflowTemplates/workflow_import.js',
             'docs/WORKFLOW_TEMPLATES.md',
             'features/ResolutionStudio/presets.json',
             'features/SystemPromptLibrary/prompts/README.md',
             'features/SystemPromptLibrary/prompts/example_general.txt',
             'features/NumberSlider/THIRD_PARTY_NOTICES.md'}
    files.update(f'_awiw_core/{name}.py' for name in CORE)
    files.update(f'web/_awiw_core/{name}.js' for name in WEB_CORE)
    for feature in contract['features']:
        if feature.get('backend_module'):
            files.add(feature['backend_module'].replace('.', '/') + '/__init__.py')
        if feature.get('documentation'):
            files.add(feature['documentation'])
        if feature.get('web_entry'):
            files.add(feature['web_entry'])
        for node in feature.get('nodes', []):
            if node.get('module'):
                files.add(node['module'].replace('.', '/') + '.py')
    prompt_copies = []
    if user_prompts:
        if user_prompts.is_symlink():
            raise ValueError('User prompt root must not be a symlink.')
        prompt_root = user_prompts.resolve(strict=True)
        if not prompt_root.is_dir():
            raise ValueError('User prompt root must be a directory.')
        if output == prompt_root or output in prompt_root.parents or prompt_root in output.parents:
            raise ValueError('Output must not overlap the user prompt directory.')
        for original in sorted(prompt_root.rglob('*')):
            if original.is_symlink():
                raise ValueError(f'User prompt symlink needs explicit handling: {original}')
            if not original.is_file() or '__pycache__' in original.parts:
                continue
            if not original.resolve().is_relative_to(prompt_root):
                raise ValueError('User prompt file resolves outside its directory.')
            relative = Path('features/SystemPromptLibrary/prompts') / original.relative_to(prompt_root)
            prompt_copies.append((original, relative))
    for relative in sorted(files):
        parts = Path(relative)
        if parts.is_absolute() or parts.drive or '..' in parts.parts:
            raise ValueError(f'Unsafe runtime path: {relative}')
        path = source / relative
        if (not path.is_file() or path.is_symlink() or not path.resolve().is_relative_to(source)
                or FORBIDDEN.intersection(parts.parts)):
            raise ValueError(f'Invalid or missing runtime file: {relative}')
        if path.suffix == '.js':
            text = path.read_text(encoding='utf-8')
            for name in re.findall(r'(?:from\s*|import\s*\()\s*[\"\'](\.[^\"\']+)', text):
                dependency = (path.parent / name).resolve()
                if dependency.relative_to(source).as_posix() not in files:
                    raise ValueError(f'Unpackaged JS dependency: {relative} -> {name}')
    # Validation above happens before creating an output directory.
    output.mkdir(parents=True)
    for relative in sorted(files):
        destination = output / relative
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(source / relative, destination)
    preserved = []
    for original, relative in prompt_copies:
        destination = output / relative
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(original, destination)
        files.add(relative.as_posix())
        preserved.append(relative.as_posix())
    entries = []
    for relative in sorted(files):
        data = (output / relative).read_bytes()
        entries.append({'path': relative, 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()})
    manifest = {'profile': 'node-only', 'manifest_version': 1, 'version': contract['pack']['version'],
                'canonical_node_count': contract['pack']['registration']['registered_node_count'],
                'preserved_user_prompt_files': preserved, 'files': entries}
    (output / 'node-only-manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
    return {'output': str(output), 'files': len(entries), 'bytes': sum(e['bytes'] for e in entries),
            'canonical_nodes': manifest['canonical_node_count'], 'preserved_prompt_files': len(preserved)}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', required=True, type=Path)
    parser.add_argument('--output', required=True, type=Path)
    parser.add_argument('--user-prompts', type=Path)
    args = parser.parse_args()
    print(json.dumps(build(args.source, args.output, args.user_prompts), ensure_ascii=False))
