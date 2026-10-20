import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

export const H3_RELAY_REVISION = '924dfa94c280278abcd4bd62ebaae96fe4b10c7a';
// The external node remains GPL-3.0. These limited changes pass explicit model
// selections into its existing graph rather than copying its sampling engine.
const replacements = [
  ['"clip_name", "qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors")',
    '"clip_name", sequence.get("awiw_model_files", {}).get("clip_name", "qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors"))'],
  ['h3_clip.set_input("device", "default")',
    'h3_clip.set_input("device", sequence.get("awiw_model_files", {}).get("clip_device", "default"))'],
  ['h3_vae.set_input("vae_name", "minimax_h3_video_vae_fp16.safetensors")',
    'h3_vae.set_input("vae_name", sequence.get("awiw_model_files", {}).get("vae_name", "minimax_h3_video_vae_fp16.safetensors"))'],
  ['"vae_name", "minimax_h3_audio_vae_fp32.safetensors")',
    '"vae_name", sequence.get("awiw_model_files", {}).get("audio_vae_name", "minimax_h3_audio_vae_fp32.safetensors"))'],
];

export function adaptH3RelaySource(source) {
  const start = source.indexOf('class MiniMaxH3SteerableSegment');
  if (start < 0) throw new Error('The pinned H3 Relay generator was not found.');
  const prefix = source.slice(0, start);
  let section = source.slice(start);
  for (const [before, after] of replacements) {
    const patchedCount = section.split(after).length - 1;
    if (patchedCount === 1 && !section.replace(after, '').includes(before)) continue;
    if (patchedCount !== 0) throw new Error('H3 Relay contains duplicate or mixed loader contracts.');
    if (section.split(before).length !== 2) throw new Error('H3 Relay source differs from the tested integration contract.');
    section = section.replace(before, after);
  }
  return prefix + section;
}

// Explicit installation helper; not a silent startup upgrade of external nodes.
export async function installH3RelayAdapter({ root, resourcesRoot }) {
  root = resolve(root);
  const relay = join(root, 'custom_nodes', 'h3-relay');
  const head = (await readFile(join(relay, '.git', 'HEAD'), 'utf8')).trim();
  if (head !== H3_RELAY_REVISION) throw new Error('Install the pinned H3 Relay revision before applying the adapter.');
  const sourcePath = join(relay, 'h3_relay', 'vendor', 'context_loop', 'chain_nodes.py');
  const source = await readFile(sourcePath, 'utf8');
  const adapted = adaptH3RelaySource(source);
  if (source !== adapted) await writeFile(sourcePath, adapted);
  const adapter = join(root, 'custom_nodes', 'AWIWH3RelayAdapter');
  await mkdir(adapter, { recursive: true });
  for (const name of ['__init__.py', 'sequence.py', 'endpoint.py'])
    await copyFile(join(resourcesRoot, 'h3-relay-adapter', name), join(adapter, name));
  return { revision: H3_RELAY_REVISION, patched: source !== adapted, adapter };
}
