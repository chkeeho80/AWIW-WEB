import { fail as appFail } from './app-error.mjs';
import { lstat, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

// Reviewed release artifacts, not an unconstrained pip package lookup. The
// official Comfy wheels contain upstream SageAttention 2.2.0 (including 2++).
// https://github.com/Comfy-Org/wheels/blob/main/packages/sageattention.yml
// https://github.com/triton-lang/triton-windows#3-pytorch
export const MANAGED_SAGE_REVISION = 'sage2.2.0-triton3.6.0.post26-win-cp313-torch2.11-v1';
export const MANAGED_SAGE_WHEELS = Object.freeze({
  cu128: Object.freeze({ name: 'sageattention', version: '2.2.0+cu128torch2.11',
    filename: 'sageattention-2.2.0+cu128torch2.11-cp313-cp313-win_amd64.whl',
    url: 'https://github.com/Comfy-Org/wheels/releases/download/sageattention-latest/sageattention-2.2.0%2Bcu128torch2.11-cp313-cp313-win_amd64.whl',
    sha256: '231a35c0c0fffe17aaa28380b8fb7d734bfae9848519b41afb3f12a43c98d149', bytes: 21508184 }),
  cu130: Object.freeze({ name: 'sageattention', version: '2.2.0+cu130torch2.11',
    filename: 'sageattention-2.2.0+cu130torch2.11-cp313-cp313-win_amd64.whl',
    url: 'https://github.com/Comfy-Org/wheels/releases/download/sageattention-latest/sageattention-2.2.0%2Bcu130torch2.11-cp313-cp313-win_amd64.whl',
    sha256: '7e1ac6a27a62ef50053d083580975a69b9b44f9a906e63fd22481576c9e25bd9', bytes: 21233390 }),
  triton: Object.freeze({ name: 'triton-windows', version: '3.6.0.post26',
    filename: 'triton_windows-3.6.0.post26-cp313-cp313-win_amd64.whl',
    url: 'https://files.pythonhosted.org/packages/2e/69/7579a5da5d8c5372711bb4b99a185ad35eae6c7549d85b9f75171e06832b/triton_windows-3.6.0.post26-cp313-cp313-win_amd64.whl',
    sha256: '033f3d50c6a0e4539a3ccfa042304dbf76bf79155f382f9c09d010323d5a9a32', bytes: 47402101 }),
});
const MARKER = 'AWIW_SAGE_RESULT=';
const fail = message => appFail(409, message);
const pathKey = value => process.platform === 'win32' ? resolve(value).toLowerCase() : resolve(value);
const aborted = control => {
  if (control.signal.aborted) throw Object.assign(new Error('Installation canceled.'), { name: 'AbortError', statusCode: 409 });
};
const PROBE = String.raw`
import importlib.metadata as metadata, json, platform, sys
import torch
def package(name):
    try: return metadata.version(name)
    except metadata.PackageNotFoundError: return None
available = bool(torch.cuda.is_available()) and torch.version.hip is None
gpu = None
if available:
    gpu = {"name": torch.cuda.get_device_name(0), "capability": list(torch.cuda.get_device_capability(0)), "device": 0}
print("AWIW_SAGE_RESULT=" + json.dumps({"platform": sys.platform, "machine": platform.machine(),
    "implementation": platform.python_implementation(), "python": list(sys.version_info[:3]),
    "executable": sys.executable, "prefix": sys.prefix, "torch": torch.__version__, "cuda": torch.version.cuda,
    "gpu": gpu, "packages": {name: package(name) for name in ("sageattention", "triton-windows", "triton")}}))
`;
const VERIFY = String.raw`
import os, sys
# JIT artifacts belong to this managed installation, not a user's home folder.
os.environ["TRITON_CACHE_DIR"] = os.path.join(sys.prefix, "awiw-cache", "triton")
os.environ["TRITON_DUMP_DIR"] = os.path.join(sys.prefix, "awiw-cache", "triton-dump")
import importlib.metadata as metadata, json
import torch
from torch.nn.attention import SDPBackend, sdpa_kernel
from sageattention import sageattn
torch.manual_seed(7731)
metrics = []
with torch.inference_mode():
    for dtype in (torch.float16, torch.bfloat16):
        for head_dim in (64, 128):
            q = torch.randn(1, 2, 257, head_dim, device="cuda", dtype=dtype) * 0.5
            k = torch.randn(1, 2, 193, head_dim, device="cuda", dtype=dtype) * 0.5
            v = torch.randn(1, 2, 193, head_dim, device="cuda", dtype=dtype) * 0.5
            with sdpa_kernel(SDPBackend.MATH):
                expected = torch.nn.functional.scaled_dot_product_attention(q, k, v).float()
            for layout in ("HND", "NHD"):
                args = (q, k, v) if layout == "HND" else tuple(x.transpose(1, 2).contiguous() for x in (q, k, v))
                actual = sageattn(*args, tensor_layout=layout, is_causal=False, smooth_k=False).float()
                if layout == "NHD": actual = actual.transpose(1, 2)
                torch.cuda.synchronize()
                assert actual.shape == expected.shape, "SageAttention returned an unexpected shape"
                assert torch.isfinite(actual).all().item(), "SageAttention returned non-finite values"
                difference = actual - expected
                rmse = (difference.square().mean() / expected.square().mean().clamp_min(1e-12)).sqrt().item()
                cosine = torch.nn.functional.cosine_similarity(actual.flatten(), expected.flatten(), dim=0).item()
                absolute = difference.abs().max().item()
                assert rmse <= 0.06 and cosine >= 0.995 and absolute <= 0.15, "SageAttention differs from the PyTorch reference"
                metrics.append({"dtype": str(dtype), "headDim": head_dim, "layout": layout,
                    "relativeRmse": rmse, "cosine": cosine, "maxAbsoluteError": absolute})
print("AWIW_SAGE_RESULT=" + json.dumps({"validated": True, "finite": True, "cases": len(metrics),
    "metrics": metrics, "torch": torch.__version__, "cuda": torch.version.cuda,
    "version": metadata.version("sageattention"), "triton": metadata.version("triton-windows"),
    "capability": list(torch.cuda.get_device_capability(0))}))
`;

function result(output) {
  const matches = String(output).split(/\r?\n/).filter(line => line.startsWith(MARKER));
  if (matches.length !== 1) throw fail('The SageAttention runtime check returned an invalid result.');
  let value;
  try { value = JSON.parse(matches[0].slice(MARKER.length)); } catch { throw fail('The SageAttention runtime check returned invalid JSON.'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw fail('The SageAttention runtime check returned an invalid record.');
  return value;
}

async function scope(job, control) {
  aborted(control);
  if (typeof control.guard !== 'function') throw fail('Managed installation ownership must be checked before installing SageAttention.');
  await control.guard();
  if (!job?.ownerToken || !job.id || typeof job.target !== 'string' || !isAbsolute(job.target)
    || typeof job.root !== 'string' || !isAbsolute(job.root) || typeof job.python !== 'string' || !isAbsolute(job.python)
    || pathKey(job.root) !== pathKey(join(job.target, 'ComfyUI'))
    || pathKey(job.python) !== pathKey(join(job.root, 'venv', 'Scripts', 'python.exe')))
    throw fail('SageAttention can only be installed in the owned ComfyUI virtual environment.');
  // The installer ownership guard checks the target. Check the executable's
  // descendants too: a venv junction must not redirect pip to external ComfyUI.
  let path = resolve(job.target);
  for (const part of relative(path, job.python).split(sep).filter(Boolean)) {
    path = join(path, part);
    const info = await lstat(path);
    if (info.isSymbolicLink() || pathKey(await realpath(path)) !== pathKey(path))
      throw fail('The managed Python environment contains a redirected path.');
    if (path !== resolve(job.python) && !info.isDirectory() || path === resolve(job.python) && !info.isFile())
      throw fail('The managed Python environment is incomplete.');
  }
  aborted(control);
}

function select(runtime, job) {
  if (runtime.platform !== 'win32' || !['amd64', 'x86_64'].includes(String(runtime.machine).toLowerCase()))
    return { reason: 'SageAttention automatic installation currently supports Windows x64.' };
  if (runtime.implementation !== 'CPython' || runtime.python?.[0] !== 3 || runtime.python?.[1] !== 13)
    return { reason: 'No reviewed SageAttention wheel is available for this Python ABI.' };
  if (!/^2\.11\.0(?:\+|$)/.test(runtime.torch || ''))
    return { reason: 'No reviewed SageAttention wheel is available for this PyTorch version.' };
  const cuda = { '12.8': 'cu128', '13.0': 'cu130' }[runtime.cuda];
  if (!cuda || job.profile !== 'nvidia-' + cuda)
    return { reason: 'The installed CUDA runtime does not match a reviewed SageAttention execution profile.' };
  const sm = Array.isArray(runtime.gpu?.capability) ? runtime.gpu.capability.join('') : '';
  // This list comes from the reviewed v2.2.0 wheel's dispatch, not main HEAD.
  if (!['80', '86', '89', '90', '120'].includes(sm))
    return { reason: 'This GPU is not supported by the reviewed SageAttention 2 automatic kernel selection.' };
  if (runtime.packages?.triton)
    return { reason: 'The Python environment contains another Triton distribution; automatic replacement is disabled.' };
  return { assets: [MANAGED_SAGE_WHEELS[cuda], MANAGED_SAGE_WHEELS.triton], kernel: ['89', '120'].includes(sm) ? 'sageattention2++' : 'sageattention2', sm };
}

export function createManagedSageProvision({ run, downloadArchive, fetchImpl = fetch, now = Date.now } = {}) {
  return {
    async ensure(job, control) {
      let runtime, assets = [], installed = false;
      const receipt = (status, extra = {}) => ({ revision: MANAGED_SAGE_REVISION, status,
        checkedAt: new Date(now()).toISOString(), version: runtime?.packages?.sageattention || null,
        python: runtime?.python || null, torch: runtime?.torch || null, cuda: runtime?.cuda || null,
        gpu: runtime?.gpu || null, packages: assets.map(asset => ({ name: asset.name, version: asset.version,
          url: asset.url, sha256: asset.sha256 })), installed, error: null, ...extra });
      try {
        await scope(job, control);
        if (job.profile === 'cpu') return receipt('unsupported', { reason: 'SageAttention requires a supported NVIDIA GPU. The CPU environment remains available.' });
        runtime = result(await run(job, control, job.python, ['-I', '-c', PROBE], job.root, { capture: true, logOutput: false, timeout: 120000 }));
        aborted(control);
        if (typeof runtime.executable !== 'string' || typeof runtime.prefix !== 'string'
          || pathKey(runtime.executable) !== pathKey(job.python) || pathKey(runtime.prefix) !== pathKey(dirname(dirname(job.python))))
          throw fail('The SageAttention check did not run in the owned Python virtual environment.');
        const selection = select(runtime, job);
        if (!selection.assets) return receipt('unsupported', { reason: selection.reason });
        assets = selection.assets;
        const missing = assets.filter(asset => runtime.packages?.[asset.name] !== asset.version);
        if (missing.length) {
          control.append('Preparing SageAttention 2.2 with the matched Triton Windows runtime.\n');
          const wheels = [];
          for (const asset of missing) {
            await scope(job, control);
            const destination = join(job.target, 'downloads', asset.filename);
            const downloaded = await downloadArchive(asset, destination, control, fetchImpl);
            if (pathKey(downloaded) !== pathKey(destination)) throw fail('The SageAttention download returned an unexpected path.');
            wheels.push(destination);
          }
          await scope(job, control);
          await run(job, control, job.python, ['-I', '-m', 'pip', '--isolated', '--disable-pip-version-check', 'install',
            '--no-index', '--no-deps', '--no-cache-dir', '--only-binary=:all:', ...wheels], job.root, { timeout: 300000 });
          installed = true;
        } else control.append('The reviewed SageAttention packages are already installed; checking GPU execution.\n');
        await scope(job, control);
        await run(job, control, job.python, ['-I', '-m', 'pip', '--isolated', 'check'], job.root, { capture: true, timeout: 120000 });
        const validation = result(await run(job, control, job.python, ['-I', '-c', VERIFY], job.root,
          { capture: true, logOutput: false, timeout: 180000 }));
        aborted(control);
        if (validation.validated !== true || validation.finite !== true || validation.cases !== 8
          || validation.torch !== runtime.torch || validation.cuda !== runtime.cuda
          || validation.version !== assets[0].version || validation.triton !== assets[1].version
          || JSON.stringify(validation.capability) !== JSON.stringify(runtime.gpu.capability)
          || !Array.isArray(validation.metrics) || validation.metrics.length !== 8
          || validation.metrics.some(item => !Number.isFinite(item.relativeRmse) || item.relativeRmse > 0.06
            || !Number.isFinite(item.cosine) || item.cosine < 0.995
            || !Number.isFinite(item.maxAbsoluteError) || item.maxAbsoluteError > 0.15))
          throw fail('SageAttention failed its GPU accuracy and runtime verification.');
        control.append(`SageAttention ${validation.version} is ready (${selection.kernel}, NVIDIA sm${selection.sm}); 8 GPU accuracy checks passed.\n`);
        return receipt('ready', { version: validation.version, kernel: selection.kernel, validation: {
          scope: 'gpu-kernel-and-sdpa-reference', cases: 8, generationValidated: false,
          maxRelativeRmse: Math.max(...validation.metrics.map(item => item.relativeRmse)),
          minCosine: Math.min(...validation.metrics.map(item => item.cosine)),
          maxAbsoluteError: Math.max(...validation.metrics.map(item => item.maxAbsoluteError)) } });
      } catch (error) {
        aborted(control);
        if (error.name === 'AbortError') throw error;
        const message = String(error.diagnostic || error.message || error).slice(-4000);
        control.append(`SageAttention could not be enabled. ComfyUI can use its standard attention. ${message}\n`);
        return receipt('failed', { error: message });
      }
    },
  };
}
