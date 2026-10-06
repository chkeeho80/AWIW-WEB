import { fileURLToPath } from 'node:url';
import { isAbsolute, join, resolve } from 'node:path';

const productRoot = fileURLToPath(new URL('..', import.meta.url));

// The wrapper holds installation tools/downloads beside the real Comfy checkout.
// AWIW has one managed layout; user-selected install targets remain explicit.
export function managedComfyPaths(appRoot = productRoot) {
  if (typeof appRoot !== 'string' || !isAbsolute(appRoot)) throw new TypeError('Managed Comfy paths require an absolute AWIW installation directory.');
  const root = resolve(appRoot), target = join(root, 'runtimes', 'native');
  return { target, root: join(target, 'ComfyUI'), outputDirectory: join(root, 'output', 'comfy') };
}

export function managedComfyOutputDirectory(environment, { appRoot = productRoot } = {}) {
  const setup = environment?.setup;
  if (setup?.managed !== true || setup.origin !== 'awiw') return '';
  // An arbitrary metadata outputDirectory is never used as a filesystem path.
  return managedComfyPaths(appRoot).outputDirectory;
}
