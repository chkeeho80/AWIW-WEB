// Current Voice adapters return one transcript plus decoded input duration.
// Neither adapter returns speech/word boundaries. Never infer them from text.
export function voiceTranscriptionTiming(modelId) {
  return {
    status: 'unavailable',
    unit: 'seconds',
    scope: 'whole-input-duration-only',
    durationBasis: 'decoded-samples/sample-rate',
    segmentTimestamps: false,
    wordTimestamps: false,
    accuracy: 'not-measured',
    reason: modelId === 'qwen3-asr-0.6b' ? 'forced-aligner-not-configured'
      : modelId === 'whisper-large-v3-turbo' ? 'timestamp-output-not-enabled'
        : 'runtime-timing-not-verified',
  };
}
