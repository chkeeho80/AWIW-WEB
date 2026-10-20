// Presentation metadata travels alongside the original English Error message
// and machine-readable failure code. It never changes failure classification.
export function withComposerHint(error, source, field = 'reason') {
  const code = source?.[field + 'TextCode'] || source?.[field + 'Code'];
  if (typeof code === 'string' && code) {
    error.messageCode = code;
    error.messageValues = structuredClone(source?.[field + 'Values'] || {});
  }
  return error;
}
