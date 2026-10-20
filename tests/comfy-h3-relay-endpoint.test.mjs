import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const source = fileURLToPath(new URL('../resources/h3-relay-adapter/endpoint.py', import.meta.url));
const bundled = fileURLToPath(new URL('../runtimes/native/ComfyUI/venv/Scripts/python.exe', import.meta.url));
const python = process.env.AWIW_TEST_COMFY_PYTHON || process.env.AWIW_TEST_PYTHON ||
  (existsSync(bundled) ? bundled : process.platform === 'win32' ? 'python' : 'python3');

test('CPU tensors preserve the displayed exclusive video endpoint and the corresponding PCM sample interval', t => {
  const result = spawnSync(python, ['-B', '-X', 'utf8', '-c', String.raw`
import json, runpy, sys, torch
from fractions import Fraction
helpers = runpy.run_path(sys.argv[1])
tail = helpers['accepted_video_tail']
deliver = helpers['exact_delivery']
# The raw take has padded frames 240..249, while the displayed take ends at239.
images = torch.arange(250, dtype=torch.float32)[:,None,None,None].expand(250,32,32,3).clone()
audio = {'sample_rate':48000, 'waveform':torch.arange(500000,dtype=torch.float64)[None,None,:]}
frames, sound, receipt = tail(images,Fraction(24,1),240,audio,32,32)
values = frames[:,0,0,0].tolist()
pcm = sound['waveform'][0,0]
independent = frames.data_ptr() != images[222:240].data_ptr()
frames[0,0,0,0] = -1
out_images, out_audio = deliver(images,240,audio)
silent = tail(images,24,240,None,32,32)
quantized = []
for rate in [44100,48000,32000,22050]:
    for endpoint in [18,19,237,238,239,240,241]:
        source_audio = {'sample_rate':rate,'waveform':audio['waveform']}
        _, sound, accepted = tail(images,24,endpoint,source_audio,32,32)
        delivered, delivery_audio = deliver(images,endpoint,source_audio)
        pcm_samples = sound['waveform'][0,0]
        quantized.append({'rate':rate,'endpoint':endpoint,'receipt':accepted['audio'],
            'samples':[pcm_samples[0].item(),pcm_samples[-1].item(),pcm_samples.numel()],
            'deliverySamples':delivery_audio['waveform'].shape[-1]})
failures = []
for args in [(images,30,240,audio,32,32), (images,float('nan'),240,audio,32,32),
             (images,24,17,audio,32,32), (images,24,251,audio,32,32),
             (images,24,240.5,audio,32,32), (images,24,240,audio,64,32),
             (images,24,240,{'sample_rate':48000,'waveform':audio['waveform'][...,:479999]},32,32),
             (images,24,240,{'sample_rate':48000,'waveform':audio['waveform'][0]},32,32)]:
    try: tail(*args); failures.append(None)
    except ValueError as error: failures.append(str(error))
short_delivery = None
try: deliver(images,251,audio)
except ValueError as error: short_delivery = str(error)
print(json.dumps({'values':values,'receipt':receipt,'pcm':[pcm[0].item(),pcm[-1].item(),pcm.numel()],
    'independent':independent,'originalFirst':images[222,0,0,0].item(),
    'deliveryFrames':out_images.shape[0],'deliveryLast':out_images[-1,0,0,0].item(),
    'deliverySamples':out_audio['waveform'].shape[-1],
    'silentAudio':silent[1],'quantized':quantized,'failures':failures,'shortDelivery':short_delivery}))
`, source], { encoding: 'utf8', windowsHide: true, timeout: 30000, maxBuffer: 1024 * 1024,
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
  if (result.error?.code === 'ENOENT') { t.skip('Python and CPU PyTorch are required for endpoint tensor tests.'); return; }
  if (result.status !== 0 && /No module named 'torch'/.test(result.stderr)) { t.skip('CPU PyTorch is required for endpoint tensor tests.'); return; }
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const evidence = JSON.parse(result.stdout);
  assert.deepEqual(evidence.values, Array.from({ length: 18 }, (_, index) => index + 222));
  assert.deepEqual(evidence.receipt, { fps: 24, startFrame: 222, endFrame: 240, frames: 18,
    audio: { sampleRate: 48000, startSample: 444000, endSample: 480000, samples: 36000 } });
  assert.deepEqual(evidence.pcm, [444000, 479999, 36000]);
  assert.equal(evidence.independent, true); assert.equal(evidence.originalFirst, 222);
  assert.equal(evidence.deliveryFrames, 240); assert.equal(evidence.deliveryLast, 239); assert.equal(evidence.deliverySamples, 480000);
  assert.equal(evidence.silentAudio, null);
  // Exact rational arithmetic is an independent sample-count oracle, including
  // Python's ties-to-even choice at half-sample absolute endpoints.
  const roundFraction = (numerator, denominator) => {
    const whole = Math.floor(numerator / denominator), remainder = numerator % denominator;
    return whole + Number(remainder * 2 > denominator || remainder * 2 === denominator && whole % 2 === 1);
  };
  for (const item of evidence.quantized) {
    const end = roundFraction(item.endpoint * item.rate, 24), samples = roundFraction(18 * item.rate, 24), start = Math.max(0, end - samples);
    assert.deepEqual(item.receipt, { sampleRate: item.rate, startSample: start, endSample: end, samples }, `PCM interval at ${item.rate}Hz, exclusive frame ${item.endpoint}`);
    assert.deepEqual(item.samples, [start, end - 1, samples]);
    assert.equal(item.deliverySamples, end, 'Delivery beginning at frame 0 keeps its exact rounded end');
    assert.ok(Math.abs(samples - 18 * item.rate / 24) <= .5, 'The 18-frame tail is quantized at most half a PCM sample');
  }
  const odd44100 = evidence.quantized.find(item => item.rate === 44100 && item.endpoint === 239);
  assert.deepEqual(odd44100.receipt, { sampleRate: 44100, startSample: 406087, endSample: 439162, samples: 33075 }, 'The odd endpoint retains all 18 frames of aligned PCM history');
  assert.ok(evidence.failures.every(value => typeof value === 'string' && value.length));
  assert.match(evidence.shortDelivery, /does not contain every authored delivery frame/);
});
