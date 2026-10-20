const terminal = new Set(['execution_success', 'execution_error', 'execution_interrupted']);
const phaseFor = type => /Sampler|KSampler|Sampling$/i.test(type) ? 'sampling'
  : /Decode|VAEDecode/i.test(type) ? 'decode'
  : /Save|CreateVideo|VideoCombine/i.test(type) ? 'output'
  : /Loader|LoadImage/i.test(type) ? 'load'
  : /TextEncode|ImageToVideo|ReferenceToVideo|Condition|Guider/i.test(type) ? 'conditioning' : 'other';

// These are observed node wall times, including native model/offload work.
// They are not CUDA profiler timings. A missing or interrupted event stream
// remains partial; cached nodes are distinct from unobserved work.
export function recordVideoNodeTiming(job, type, data = {}, observedAt = Date.now()) {
  if (!['composer-video', 'composer-video-upscale'].includes(job?.origin)) return;
  if (!['execution_start', 'execution_cached', 'executing', 'executed', ...terminal].includes(type)) return;
  if (!Number.isFinite(observedAt)) return;
  if (type === 'execution_start') {
    if (job.timings) return;
    job.timings = { source: 'native-events', nodes: [], phaseDurationsMs: {}, complete: false };
  }
  const timing = job.timings;
  if (!timing || timing.ended) return;
  // Comfy emits timestamps on only some messages. Keep every duration on
  // AWIW's receipt clock, including queued messages replayed with receivedAt,
  // so a remote server clock offset cannot inflate the terminal node duration.
  const clock = observedAt;
  const known = id => typeof id === 'string' && Boolean(job.prompt?.[id]);
  function append(id, durationMs, cached) {
    const node = job.prompt[id], phase = phaseFor(node.class_type);
    // A generated graph's bounded node IDs are the only accepted identities.
    timing.nodes.push({ id, classType: node.class_type, label: node._meta?.title || node.class_type, phase, durationMs, cached });
    timing.phaseDurationsMs[phase] = (timing.phaseDurationsMs[phase] || 0) + durationMs;
  }
  function finish() {
    if (!timing.active) return;
    const { id, startedAt } = timing.active;
    append(id, Math.max(0, clock - startedAt), false); delete timing.active;
  }
  if (type === 'execution_cached') {
    for (const id of Array.isArray(data.nodes) ? data.nodes : []) {
      if (known(id) && !timing.nodes.some(node => node.id === id)) append(id, 0, true);
    }
  } else if (type === 'executing') {
    if (timing.active?.id === data.node) return;
    finish();
    if (known(data.node)) timing.active = { id: data.node, startedAt: clock };
  } else if (type === 'executed' && timing.active?.id === data.node) finish();
  else if (terminal.has(type)) {
    finish(); timing.complete = type === 'execution_success'; timing.ended = true;
  }
}
