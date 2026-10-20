import { unpackDirectorNarrativePlanFacts } from '../../backend/director-narrative-plan.mjs';

// These are distinct current request contracts. Performance actors are prose,
// physics actors are keyed END states, and picture windows own camera/sound.
export function directorTimelineFixtureStage(args) {
  const properties = args.schema?.properties || {}, window = properties.windows;
  if (window?.type === 'object' && readDirectorTimelineRequest(args).boundPerformanceDraft) return 'physics';
  if (properties.dialogueWindows && window?.items?.properties.sceneActivity) return 'performance';
  if (properties.dialogueWindows) return 'schedule';
  if (window?.items?.properties.camera) return 'direction';
  if (properties.firstPicture && !window) return 'first-picture';
  return null;
}

export function directorTimelineFixtureWindows(value) {
  return Array.isArray(value.windows) ? value.windows : Object.values(value.windows);
}

export function readDirectorTimelineRequest(args) {
  const request = Object.assign({}, ...args.messages.filter(message => message.role === 'user').map(message => {
    const data = unpackDirectorNarrativePlanFacts(JSON.parse(message.content));
    return data.completeContext ? { ...data, ...data.completeContext } : data;
  }));
  // The actual timeline owns START only in CURRENT; these test aliases keep
  // existing lifecycle assertions connected to that exact supplied state.
  if (request.CURRENT) {
    request.startingState = request.CURRENT.startingState;
    request.openingActorsRequired = Boolean(args.schema.properties?.openingPlacements)
      || Boolean(request.CURRENT.physicalSchedule && !request.CURRENT.inheritedStart);
  }
  return request;
}

// A transport-only authored mock for the new-set writing task. Removing an
// unapproved preparation from CURRENT must not turn that preparation into a
// hidden fixture authority. Preserve exact inherited/human START when supplied;
// otherwise author a separate minimal mock, without changing request aliases.
// These rows establish no evidence about story meaning or generated pixels.
export function directorTimelineStartFixture(args) {
  const input = readDirectorTimelineRequest(args).CURRENT;
  if (input.startingState) return structuredClone(input.startingState);
  const propIds = Object.keys(args.schema.properties.openingProps?.properties || {});
  return { actors: input.actorIds.map(id => ({ id, presence: 'in-scene',
    position: 'At the current filming place.', facing: 'Toward the current action.', travel: 'Still.', pose: 'Ready for the allocated action.' })),
  props: (propIds.length ? propIds : (input.propDefinitions || []).map(prop => prop.id))
    .map(id => ({ id, exists: true, location: 'Resting in the current filming place.', ownerId: '', visibility: 'visible' })) };
}

export function directorTimelineScheduleFixture(args, { openingActors, openingProps, endActors, endProps, connection, windowActors, windowPerformances, windowPropChanges, sourceRoles, windowSceneActivities } = {}) {
  const properties = args.schema.properties;
  const request = readDirectorTimelineRequest(args), proposal = request.boundPerformanceDraft?.raw;
  const physics = properties.windows?.type === 'object' && proposal;
  if (!properties.dialogueWindows && !physics) throw new Error('This fixture requires the actual source schedule request.');
  const input = request.CURRENT;
  const assign = schema => Object.fromEntries(Object.entries(schema.properties).map(([key, field], index, entries) =>
    [key, field.enum.length === 1 ? field.enum[0] : Math.min(3, Math.floor(index * 4 / entries.length))]));
  // Author typed transport metadata for the mock's allocated actions. This
  // synthetic fixture classification supplies no native semantic/pixel proof.
  const result = { ...(properties.sourceRoles ? { sourceRoles: sourceRoles || { cues: Object.fromEntries(
      Object.keys(properties.sourceRoles.properties.cues.properties).map(key => [key, {
        role: 'performed-event', evidence: 'The fixture supplies this complete performed source progression.',
      }])) } } : {}),
    ...(properties.sourceWindows ? { sourceWindows: assign(properties.sourceWindows) } : {}),
    dialogueWindows: properties.dialogueWindows ? assign(properties.dialogueWindows) : {} };
  let precedingWindow = 0;
  input?.sourceSequence?.forEach((item, position) => {
    const field = item.kind === 'cue' ? 'sourceWindows' : 'dialogueWindows', allowed = properties[field].properties[item.index].enum;
    const window = Math.max(precedingWindow, allowed.length === 1 ? allowed[0] : Math.min(3, Math.floor(position * 4 / input.sourceSequence.length)));
    result[field][item.index] = window; precedingWindow = window;
  });
  if (properties.windows?.items?.properties.sceneActivity) return { ...result, windows: [0, 1, 2, 3].map(index => ({
    sceneActivity: windowSceneActivities?.[index] ?? '',
    actors: Object.fromEntries(input.actorIds.map(id => [id, windowPerformances?.[index]?.[id] ?? ''])),
  })) };
  if (!input?.physicalSchedule) return result;
  const start = directorTimelineStartFixture(args), initialProps = openingProps || start.props;
  const present = openingActors || start.actors, final = endActors || present, props = endProps || initialProps;
  const full = actor => ({ presence: actor?.presence || (actor ? 'in-scene' : 'not-yet-entered'),
    position: actor?.position || '', facing: actor?.facing || '', travel: actor?.travel || '', pose: actor?.pose || '' });
  const opening = input.initialActorPlacements ? structuredClone(input.initialActorPlacements)
    : Object.fromEntries(input.actorIds.map(id => [id, full(present.find(actor => actor.id === id))]));
  const physicalReply = { ...result, connection: connection || properties.connection.enum[0],
    ...(properties.openingPlacements ? { openingPlacements: opening } : {}),
    ...(properties.openingProps ? { openingProps: Object.fromEntries(initialProps
      .map(({ id, ...state }) => [id, structuredClone(state)])) } : {}),
    windows: [0, 1, 2, 3].map(index => ({
      actors: windowActors?.[index] || Object.fromEntries(input.actorIds.map(id => {
        if (Object.hasOwn(input.sourceActorActivation || {}, id) && (!input.sourceActorActivation[id].length
          || index < Math.min(...input.sourceActorActivation[id].map(cue => result.sourceWindows[cue])))) return [id, structuredClone(opening[id])];
        const first = present.find(actor => actor.id === id), last = final.find(actor => actor.id === id);
        if (index === 0 && !first && input.inheritedStart) return [id, full()];
        const target = index === 3 ? last : first || last;
        return [id, target ? full(target) : { ...full(first), presence: first ? 'exited' : 'not-yet-entered' }];
      })),
      propChanges: windowPropChanges?.[index] || (index === 3 ? Object.fromEntries(props.flatMap(prop => {
        const first = initialProps.find(item => item.id === prop.id);
        const changes = Object.fromEntries(['exists', 'location', 'ownerId', 'visibility'].filter(key => prop[key] !== first?.[key]).map(key => [key, prop[key]]));
        return Object.keys(changes).length ? [[prop.id, changes]] : [];
      })) : {}),
    })).map((window, index) => ({ ...window,
      // Empty is a transport-only mock; callers can author literal actions and
      // their actual END/prop consequences together for meaningful regressions.
      actors: Object.fromEntries(input.actorIds.map(id => [id, {
        ...window.actors[id], performance: windowPerformances?.[index]?.[id] ?? '',
      }])) })) };
  if (!physics) return physicalReply;
  delete physicalReply.sourceRoles; delete physicalReply.sourceWindows; delete physicalReply.dialogueWindows;
  physicalReply.windows = Object.fromEntries(physicalReply.windows.map((window, index) => [String(index), { ...window,
    actors: Object.fromEntries(Object.entries(window.actors).map(([id, { performance, ...state }]) => [id, state])),
  }]));
  return physicalReply;
}

// Contract-only fixture. It provides no evidence that a native model will
// stage the same actions or that the rendered pixels satisfy these states.
export function directorTimelineFixture(args, { openingActors, endActors, endProps, sound = { ambience: '', effects: '', music: '' }, connection } = {}) {
  const data = readDirectorTimelineRequest(args), input = data.CURRENT, properties = args.schema.properties;
  if (!input || !properties.windows) throw new Error('This fixture requires the actual timed CURRENT request.');
  if (properties.windows.type === 'object' && data.boundPerformanceDraft)
    return directorTimelineScheduleFixture(args, { openingActors, endActors, endProps, connection });
  if (input.physicalSchedule) {
    if (properties.dialogueWindows || !input.fixedSchedule?.windows) throw new Error('Detailed picture/sound requires the accepted fixed physical schedule.');
    return { ...(properties.firstPicture ? { firstPicture: 'A cinematic eye-level view of the established physical setting and its camera-visible ready-to-act subjects, before the allocated action begins.' } : {}),
      windows: input.fixedSchedule.windows.map(window => {
      const framedActorIds = input.actorIds.filter(id => window.actors[id].presence === 'in-scene'
        && (!Object.hasOwn(input.sourceActorActivation || {}, id) || input.fixedSchedule.windows.some(prior => prior.index <= window.index
          && prior.sourceCues?.some(cue => input.sourceActorActivation[id].includes(cue.index)))));
      return { camera: { shotSize: 'medium', angle: 'eye-level', movement: properties.windows.items.properties.camera.properties.movement.enum[0],
          focusEntityId: framedActorIds[0] || input.locationId, framedActorIds,
          ...(properties.windows.items.properties.camera.properties.framedPropIds ? { framedPropIds: [] } : {}),
          ...(properties.windows.items.properties.camera.properties.endPicture ? { endPicture: 'scene' } : {}),
          ...(properties.windows.items.properties.camera.properties.viewInstruction ? { viewInstruction: 'Frame the current timed scene.' } : {}) },
        sound: structuredClone(sound) };
    }) };
  }
  const start = directorTimelineStartFixture(args), present = openingActors || start.actors;
  const final = endActors || present, props = endProps || start.props;
  const fields = ['position', 'facing', 'travel', 'pose'];
  const original = id => present.find(actor => actor.id === id);
  const after = id => final.find(actor => actor.id === id);
  const full = actor => ({ presence: actor ? 'in-scene' : 'not-yet-entered', position: actor?.position || '', facing: actor?.facing || '', travel: actor?.travel || '', pose: actor?.pose || '' });
  const newSet = Boolean(properties.openingPlacements);
  return { connection: connection || properties.connection.enum[0],
    ...(newSet ? { openingPlacements: input.initialActorPlacements ? structuredClone(input.initialActorPlacements)
      : Object.fromEntries(input.actorIds.map(id => [id, full(original(id))])) } : {}),
    ...(properties.sourceWindows ? { sourceWindows: Object.fromEntries(Object.entries(properties.sourceWindows.properties)
      .map(([key, schema], index, entries) => [key, schema.enum.length === 1 ? schema.enum[0] : Math.min(3, Math.floor(index * 4 / entries.length))])) } : {}),
    ...(properties.dialogueWindows ? { dialogueWindows: Object.fromEntries(input.dialogue.map(line => [String(line.index), 0])) } : {}),
    windows: [0, 1, 2, 3].map(index => {
      const actors = Object.fromEntries(input.actorIds.map(id => {
        const initial = original(id), end = after(id), target = index === 3 ? end : initial || end;
        const preceding = index === 0 ? full(initial) : full(initial || end);
        const resulting = target ? full(target) : { ...preceding, presence: index === 3 && initial ? 'exited' : 'not-yet-entered' };
        return [id, { performance: target ? 'Performs the current allocated action with the other participants.' : 'Remains outside this current scene.',
          placementChanges: resulting }];
      }));
      const propChanges = index === 3 ? Object.fromEntries(props.flatMap(prop => {
        const first = start.props.find(item => item.id === prop.id);
        const changes = Object.fromEntries(['exists', 'location', 'ownerId', 'visibility'].filter(key => prop[key] !== first?.[key]).map(key => [key, prop[key]]));
        return Object.keys(changes).length ? [[prop.id, changes]] : [];
      })) : {};
      const framedActorIds = input.actorIds.filter(id => Boolean(index === 3 ? after(id) : original(id) || after(id)));
      return { actors, propChanges, camera: { shotSize: 'medium', angle: 'eye-level', movement: properties.windows.items.properties.camera.properties.movement.enum[0],
        focusEntityId: framedActorIds[0] || input.locationId, framedActorIds,
        ...(properties.windows.items.properties.camera.properties.endPicture ? { endPicture: 'scene' } : {}), viewInstruction: 'Frame the current timed action.' },
      sound: structuredClone(sound) };
    }) };
}

export function directorFirstPictureFixture(args) {
  if (!args.schema.properties.firstPicture || args.schema.properties.windows) throw new Error('This fixture requires the accepted first-camera still rendering request.');
  const current = readDirectorTimelineRequest(args).CURRENT;
  return { firstPicture: `An ${current.acceptedCamera.angle} ${current.acceptedCamera.shotSize} view in ${current.location.name}, ${current.visibleStartActors.length ? 'showing the supplied camera-visible subjects in their ready-to-act placements' : 'with the setting filling the opening composition'}.` };
}
