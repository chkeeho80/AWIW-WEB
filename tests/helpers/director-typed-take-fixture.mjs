// Synthetic provider data only: these helpers do not observe native media or
// imply that the supplied source was rendered. Tests can supply exact typed
// facts for the mechanism they exercise.
export function directorTypedBlindFrameFixture(frame) {
  if (!frame || typeof frame !== 'object' || typeof frame.facts !== 'string' && typeof frame.facts !== 'object') return structuredClone(frame);
  if (frame.facts && typeof frame.facts === 'object') return structuredClone(frame);
  const facts = frame.observedFacts || {
    scene: 'The mocked current setting is visible.',
    subjects: frame.subjectCount ? 'The mocked living subject has the recorded visible posture.' : 'No living subject is visible.',
    relations: frame.facts.length <= 110 && /[.!?]$/.test(frame.facts) ? frame.facts
      : 'The mocked placement and object relations remain visible.',
  };
  return { ...structuredClone(frame), facts: structuredClone(facts) };
}
export function directorFrozenTypedFrameFixture(frame) {
  const raw = directorTypedBlindFrameFixture(frame), observedFacts = raw.facts;
  return { ...raw, facts: ['scene', 'subjects', 'relations'].map(key => observedFacts[key]).join(' '), observedFacts };
}
export function directorTypedPairFixture(value) {
  if (!value || typeof value !== 'object' || !value.first || !value.last) return structuredClone(value);
  return { ...structuredClone(value), first: directorTypedBlindFrameFixture(value.first), last: directorTypedBlindFrameFixture(value.last) };
}
export function directorSourceExecutionFixture(row) {
  return { ...structuredClone(row), requirementKind: row.requirementKind || 'condition',
    support: row.support || (row.verdict === 'passed' ? 'directly-observed' : row.verdict === 'failed' ? 'contradicted' : 'absent'),
    evidenceRefs: row.evidenceRefs || (row.frameIndices || []).slice(0, 2).map(frameIndex => ({ frameIndex, factIndex: 2 })),
    beforeEvidence: row.beforeEvidence || [], afterEvidence: row.afterEvidence || [] };
}
