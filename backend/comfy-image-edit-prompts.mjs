export const IMAGE_EDIT_OPERATIONS = ['modify', 'add', 'remove', 'replace'];

// Only an application-held Director request can select whole-scene language.
// JSON flags, copied objects and ordinary masked edits retain their old path.
const directorOpeningCompositions = new WeakSet();
export function markDirectorOpeningCompositionRequest(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || body.engine !== 'reference-edit' || body.operation !== 'modify')
    throw new TypeError('A Director opening composition requires its owned reference-edit request.');
  directorOpeningCompositions.add(body);
  return body;
}
export const isDirectorOpeningCompositionRequest = body => Boolean(body && directorOpeningCompositions.has(body)
  && body.engine === 'reference-edit' && body.operation === 'modify');

// The editing service has already resolved this server-owned preparation and
// verified its source/crop binding. Legacy inactive replacement text is not an
// authorized removal request merely because it remains in a caller's options.
export function isPreparedReferenceRemoval({ engine, operation, replacementPrompt = '', promptPreparation } = {}) {
  const prepared = promptPreparation, context = prepared?.context;
  return engine === 'reference-edit' && operation === 'remove' && Boolean(context && typeof context === 'object' && !Array.isArray(context)
    && typeof context.sourceId === 'string' && context.sourceId
    && prepared.engine === engine && prepared.operation === operation && (prepared.generationMode ?? 'masked') === 'masked'
    && typeof replacementPrompt === 'string' && replacementPrompt.trim() && replacementPrompt === replacementPrompt.trim()
    && prepared.prepared?.replacementPrompt === replacementPrompt);
}

// A Union mask locates the change. Its text stream describes the target scene;
// the source belongs only to the masked control branch, not to vision slots.
export function imageEditInstruction({ engine, operation, replacementPrompt = '', scenePrompt = '', referenceFile = '', selectionBounds, crop, promptPreparation }, { directorOpeningCompositionRequest } = {}) {
  if (isDirectorOpeningCompositionRequest(directorOpeningCompositionRequest)) {
    if (engine !== 'reference-edit' || operation !== 'modify') throw new TypeError('Keep the owned Director opening reference composition.');
    return `Compose one complete new scene across the entire frame from this current scene description: ${replacementPrompt}\n`
      + 'Use the supplied reference images according to their declared identity, place and appearance roles. The current scene description determines the depicted space, arrangement, viewpoint, framing, pose, gaze, contact, light and weather. Recompose the references into that one coherent scene; their original view and composition are reference context, not the finished frame.'
      + (!referenceFile ? ' <image2> is the whole-frame white selection mask; it marks the entire canvas for replacement and is not a scene or appearance reference.' : '')
      + (scenePrompt ? `\nScene and background context: ${scenePrompt}` : '');
  }
  if (engine === 'native-inpaint') {
    const clearing = 'An empty, unoccupied area containing only the continuation of the surrounding background. '
        + 'Uninterrupted background surfaces and textures extend through the cleared area. '
        + 'The removed subject and its shadow are absent. No replacement subject, object or decoration occupies the cleared area.';
    // Union encodes one descriptive target scene, not a sequence of commands.
    // A supplied completed scene already describes the retained crop. Only
    // use the generic cleared-area description when no such caption exists.
    const target = operation === 'remove'
      ? scenePrompt.trim() || clearing
      : [scenePrompt, replacementPrompt].filter(Boolean).join('\n');
    return `${target}\nConsistent perspective, materials and lighting throughout the scene.`;
  }
  if (referenceFile) {
    const centerX = selectionBounds ? (selectionBounds.x + selectionBounds.width / 2) / crop.width : .5;
    const centerY = selectionBounds ? (selectionBounds.y + selectionBounds.height / 2) / crop.height : .5;
    const horizontal = centerX < .35 ? 'left' : centerX > .65 ? 'right' : 'central';
    const vertical = centerY < .35 ? 'upper' : centerY > .65 ? 'lower' : 'middle';
    const action = operation === 'add' ? 'Add the requested content' : operation === 'modify' ? 'Make the requested change' : 'Replace the requested content';
    return `${action} in the ${vertical} ${horizontal} area of <image1>: ${replacementPrompt}\n`
      + 'Use <image2> only as a visual reference for the desired content or appearance. Adapt its scale, perspective and lighting to <image1>; do not copy its background. Preserve the original scene elsewhere.'
      + (scenePrompt ? `\nScene and background context: ${scenePrompt}` : '');
  }
  const area = 'Edit <image1>. <image2> is a selection mask: white marks the area to edit and black marks the area to preserve. '
    + 'Use the mask only to locate the edit; never draw the mask or its colors into the result. ';
  const change = operation === 'remove'
    ? 'Remove the masked object and its shadow from <image1>. <image2> marks what to remove. '
      + 'Reconstruct the empty background naturally, continuing the surrounding surfaces, texture, perspective and lighting. Keep the scene unchanged elsewhere.'
    : area + (operation === 'add'
      ? `Add this content naturally in the selected white area: ${replacementPrompt}`
      : operation === 'modify'
        ? `Make this change in the selected white area: ${replacementPrompt}`
        : `Replace the selected white area as follows: ${replacementPrompt}`)
      + '\nMatch the surrounding lighting, perspective and style. Preserve the rest of the image.';
  const preparedRemoval = isPreparedReferenceRemoval({ engine, operation, replacementPrompt, promptPreparation });
  return change + (preparedRemoval ? `\nPrepared local removal instruction: ${replacementPrompt}` : '')
    + (scenePrompt ? `\nScene and background context: ${scenePrompt}` : '');
}
