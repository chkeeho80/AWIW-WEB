// Lifecycle transport only. These rows exercise the native review protocol;
// they are never evidence of real story quality, model judgment or video QA.
export function directorProgressionSpeechTemporalEvidenceFixture(request, sourceIndex) {
  const source = request.speechComparisons.find(line => line.sourceIndex === sourceIndex);
  if (!source) throw new TypeError('Bind temporal evidence to an actual supplied original occurrence.');
  const eventIndex = request.proposedProgression.findIndex(entry => entry.eventId === source.proposedAssignment?.eventId);
  return {
    sourceBeforeRef: source.sourceContext.before.ref,
    sourceOccurrenceRef: source.sourceContext.utterance.ref,
    sourceAfterRef: source.sourceContext.after.ref,
    proposedBeforeEventIds: eventIndex < 0 ? [] : request.proposedProgression.slice(0, eventIndex).map(entry => entry.eventId),
    proposedAfterEventIds: eventIndex < 0 ? [] : request.proposedProgression.slice(eventIndex + 1).map(entry => entry.eventId),
  };
}

export function directorProgressionSpeechTemporalFixture(request, sourceIndex) {
  const source = request.speechComparisons.find(line => line.sourceIndex === sourceIndex);
  if (!source) throw new TypeError('Bind the temporal transport fixture to an actual supplied source occurrence.');
  return {
    sourceBefore: `Lifecycle transport only: read the unchanged original narrative before source offset ${source.startOffset}; the proposal is not source-order evidence.`,
    sourceAfter: `Lifecycle transport only: read the unchanged original narrative after source offset ${source.endOffset}; no causal source meaning is manufactured.`,
    proposedMoment: source.proposedDeliveryContext.momentRef,
    deliveryMeaning: source.proposedAssignment
      ? `Lifecycle transport only: the current assigned event is ${source.proposedAssignment.eventId}; compare its actual development and result with that original moment.`
      : 'Lifecycle transport only: this quoted source occurrence has no currently assigned performed speech time.',
    sourceRelation: 'Lifecycle transport only: read original before/occurrence/after without inferring chronology from proposed slots.',
    proposedRelation: 'Lifecycle transport only: read actual ordered proposal events separately from source and emotional interpretation.',
    chronology: { verdict: 'coherent', reason: 'Explicit lifecycle fixture judgment only; no native semantic quality or video approval.', revisionInstructions: '' },
  };
}

// Addressed output transport only: keeping the same row does not repair or
// approve its meaning. Each lifecycle fixture owns its own semantic verdicts.
export function directorFocusedProgressionRepairFixture(request) {
  return { ...(request.speechOwnershipDecision ? { speechOwnership: structuredClone(request.currentSpeechOwnership) } : {}),
    entries: Object.fromEntries(request.requestedEventIds.map(id => {
    const row = request.currentProgression.find(entry => entry.eventId === id);
    if (!row) throw new TypeError('Select an actual supplied editable progression row.');
    const task = request.eventEditTasks.find(task => task.eventId === id);
    return [id, { optionalDialogueEdits: Object.fromEntries(task.optionalDialogue.map(line => [line.editRef,
      { ...structuredClone(line.editPlan), reason: 'Explicit lifecycle transport executes the fixture-authored edit without judging quality.' }])),
      ...Object.fromEntries(['incoming', 'development', 'result', 'characterIds', 'locationId']
        .map(key => [key, structuredClone(row[key])])), additionalDialogue: [] }];
  })) };
}

export function directorProgressionReviewEvidenceFixture(request, judgment) {
  return {
    sequenceTrace: {
      sourceProgression: 'Explicit lifecycle fixture: the complete original source defines the opening, causal development and conclusion.',
      proposedProgression: 'Explicit lifecycle fixture: compare every supplied slot in order with its incoming, development, reached result and actual merged speech.',
      endingComparison: 'Explicit lifecycle fixture: compare the final supplied result with the unchanged source conclusion; no native semantic or pixel approval.',
    },
    deliveries: request.performedDeliveries.map(line => ({
      deliveryRef: line.deliveryRef,
      evidence: 'Explicit lifecycle transport for this supplied occurrence, speaker and narrative position in the actual merged delivered lines.',
      comparison: judgment(),
      editPlan: { operation: line.origin === 'source-occurrence' ? 'retain-source' : 'keep' },
    })),
  };
}
