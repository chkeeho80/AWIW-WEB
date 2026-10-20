// Explicit mocked AI output for service lifecycle tests. These states are not
// evidence of native film quality; native acceptance is exercised in the UI.
import { directorStoryCoverageFixture } from './director-story-coverage-fixture.mjs';
import { unpackDirectorNarrativePlanFacts } from '../../backend/director-narrative-plan.mjs';
const lifecyclePremise = Object.freeze({ title:'The visible objective', objective:'Complete one visible action.', script:'The subject sees the objective. The subject moves toward it. The subject completes the action and rests.', ending:'The subject completes the visible action and comes to rest.' });
// Explicit transport advice only. The real service still regenerates and
// independently checks the rejected timed candidate; this is never a pass.
export function directorSourceInterpretationFixture(args) {
  const content = args.messages?.filter(message => message.role === 'user' && typeof message.content === 'string').at(-1)?.content;
  if (!content) return null;
  const request = unpackDirectorNarrativePlanFacts(JSON.parse(content));
  if (request.taskScope?.kind !== 'source-only-upstream-confirmation') return null;
  if (!request.currentEvent?.description || request.currentEvent.id !== request.currentSlot?.eventId)
    throw new Error('Supply the complete current event and its allocated source identity for the source interpretation fixture.');
  return { verdict: 'feasible', reason: 'Explicit transport advice for the unchanged assigned source event; no candidate or pixel approval.',
    shotRepairDirection: 'Realize the complete assigned event in written order from the preceding reached consequences; prepare time zero, perform later actions at their authored timing, and reach the full final result while retaining source-owned objects.', conflicts: [] };
}
export function directorContinuityFixture(value, args) {
  const sourceInterpretation = directorSourceInterpretationFixture(args);
  if (sourceInterpretation) return value ?? sourceInterpretation;
  const sourceCoverage = directorStoryCoverageFixture(args);
  if (sourceCoverage) return value ?? sourceCoverage;
  if (args.schema.properties?.passed) return value ?? {
    passed: true, summary: 'Explicit mocked complete plan text review; this is not native or pixel approval.', issues: [],
  };
  if (args.schema.properties?.verdict) {
    const request = JSON.parse(args.messages.at(-1).content);
    if (request.criterion) {
      if (value !== null && value !== undefined) return value;
      if (!['grounding','causality','filmability'].includes(request.criterion)
        || Object.keys(lifecyclePremise).some(key => request.premise?.[key] !== lifecyclePremise[key])) {
        throw new Error('Add an explicit premise-review lifecycle fixture for this complete premise.');
      }
      const evidence = {
        grounding:'Explicit lifecycle fixture preserves the supplied subject and introduces no unseen source function.',
        causality:'Explicit lifecycle fixture advances from noticing the objective to completing one action and resting.',
        filmability:'Explicit lifecycle fixture uses one subject and a finite visible action within the supplied duration.',
      };
      return { verdict:'passed', evidence:evidence[request.criterion], correction:'',
        ...(request.criterion === 'causality' ? { goalKind:'task', resultQuote:request.premise.ending, humanRequestQuote:'' } : {}) };
    }
  }
  if (args.schema.oneOf || args.schema.properties?.pairs) {
    const request = JSON.parse(args.messages.at(-1).content);
    if (request.endingFactPolicy || request.endingPairPolicy) {
      if (value !== null && value !== undefined) return value;
      const canonical = 'Mara hands the letter to its owner and comes to rest beside the doorway.';
      const contrary = 'Mara leaves for a sunset beach holding the undelivered letter.';
      if (request.endingFactPolicy) {
        const facts = request.sources.ending === canonical ? [
          {subjectId:'mara',dimension:'pose',quote:'comes to rest',requiredFact:'Mara comes to rest after delivering the letter.'},
          {subjectId:'mara',dimension:'place',quote:'beside the doorway',requiredFact:'Mara is beside the doorway.'},
          {subjectId:'letter',dimension:'custody',quote:'hands the letter to its owner',requiredFact:'The letter has been handed to its owner.'},
        ] : request.sources.ending === contrary ? [
          {subjectId:'mara',dimension:'pose',quote:'leaves for',requiredFact:'Mara departs from the current place.'},
          {subjectId:'mara',dimension:'place',quote:'sunset beach',requiredFact:'Mara travels toward the sunset beach.'},
          {subjectId:'letter',dimension:'custody',quote:'holding the undelivered letter',requiredFact:'Mara holds the undelivered letter.'},
        ] : null;
        if (!facts) return {coverage:'unresolved',facts:[],correction:'Add an explicit grounded ending-fact lifecycle fixture for this story.'};
        return {coverage:'complete',facts,correction:''};
      }
      const knownScript = 'Mara discovers a letter at the station. She follows its directions through the village. At the right house she says "Hello" and delivers the letter.';
      const requirements = request.sources.ending === canonical ? [
        {subjectId:'mara',dimension:'pose',quote:'comes to rest',requiredFact:'Mara comes to rest after delivering the letter.'},
        {subjectId:'mara',dimension:'place',quote:'beside the doorway',requiredFact:'Mara is beside the doorway.'},
        {subjectId:'letter',dimension:'custody',quote:'hands the letter to its owner',requiredFact:'The letter has been handed to its owner.'},
      ] : request.sources.ending === contrary ? [
        {subjectId:'mara',dimension:'pose',quote:'leaves for',requiredFact:'Mara departs from the current place.'},
        {subjectId:'mara',dimension:'place',quote:'sunset beach',requiredFact:'Mara travels toward the sunset beach.'},
        {subjectId:'letter',dimension:'custody',quote:'holding the undelivered letter',requiredFact:'Mara holds the undelivered letter.'},
      ] : null;
      const missing = requirements?.find(required => !request.endingFacts.some(fact => Object.keys(required).every(key => fact[key] === required[key])));
      const coverage = requirements && !missing && request.endingFacts.length === requirements.length
        ? {verdict:'complete',quote:'',missingFact:'',correction:''}
        : {verdict:'needs-repair',quote:missing?.quote || request.sources.ending,
          missingFact:missing?.requiredFact || 'Complete physical ending coverage has no explicit fixture for these facts.',
          correction:'Assess every omitted physical ending requirement before admitting the story.'};
      if (request.sources.ending === canonical && request.sources.screenplay === knownScript) return {coverage,pairs:request.endingFacts.map(fact => ({
        factId:fact.id,relation:'compatible',phase:fact.dimension==='custody'?'final':'unstated',sourceField:fact.dimension==='custody'?'last_action':'',
        quote:fact.dimension==='custody'?'She hands the letter to the owner.':'',reachedFact:fact.dimension==='custody'?'The letter has been handed to its owner.':'',
        explanation:fact.dimension==='custody'?'The actual final handoff satisfies this custody requirement.':'The complete delivery sequence ends at the house doorway and no action contradicts the omitted rest detail.',correction:''}))};
      return {coverage,pairs:request.endingFacts.map(fact => request.sources.ending === contrary && request.sources.screenplay === knownScript && fact.dimension === 'custody'
        ? {factId:fact.id,relation:'incompatible-final-facts',phase:'final',sourceField:'last_action',quote:'She hands the letter to the owner.',
          reachedFact:'The letter has been handed to its owner.',explanation:'The final handoff to the owner contradicts Mara still holding the undelivered letter.',
          correction:'Finish delivery at the house in script, final beat and endingPrompt; remove the invented beach.'}
        : {factId:fact.id,relation:'unresolved',phase:'unstated',sourceField:'',quote:'',reachedFact:'',
        explanation:'The specified departure and undelivered custody are not established by this completed house-delivery fixture.',
        correction:'Finish delivery at the house in script, final beat and endingPrompt; remove the invented beach.'})};
    }
  }
  if (args.schema.properties.propStates) {
    if (value !== null && value !== undefined) return value;
    const request = JSON.parse(args.messages.at(-1).content), events = [...(request.precedingEvents || []), ...(request.events || [])];
    const fixtures = [
      { id:'letter', field:'cause', quote:'A letter is left at the station.', custody:'unheld', holderId:'', location:'At the station', evidence:'The letter is left at the station before Mara discovers it.' },
      { id:'letter', field:'cause', quote:'A sealed letter lies on the platform.', custody:'unheld', holderId:'', location:'On the station platform', evidence:'The sealed letter lies on the platform before it is found.' },
      { id:'letter', field:'description', quote:'She hands the letter to the owner.', custody:'held', holderId:'mara', location:'In Mara\'s hand', evidence:'Mara holds the letter before handing it to its owner.' },
      { id:'cup', field:'description', quote:'The man catches the wobbling cup.', custody:'unheld', holderId:'', location:'On the table near the edge', evidence:'The cup is initially wobbling on the table before the man catches it.' },
      { id:'decanter', field:'description', quote:'She lifts the decanter from the table.', custody:'unheld', holderId:'', location:'On the small table', evidence:'The decanter rests on the small table before Mara lifts it.' },
      { id:'garden-door', field:'description', quote:'The courier opens the garden door.', custody:'unheld', holderId:'', location:'Closed at the rooftop garden entrance', evidence:'The garden door begins closed at the entrance before the courier opens it.' },
      { id:'dry-plant', field:'description', quote:'The courier waters a dry plant.', custody:'unheld', holderId:'', location:'In the rooftop garden', evidence:'The dry plant grows in the rooftop garden before it is watered.' },
    ];
    return { ...(request.registryIdentityReview ? { registryChecks: request.props.map(prop => ({ propId: prop.id,
      verdict: 'independent', relatedPropIds: [], evidence: 'Explicit lifecycle fixture declares a distinct physical object unit.', correction: '' })) } : {}),
      propStates:request.props.map(prop => {
      const accepted = request.acceptedFilmStartStates.find(state => state.propId === prop.id);
      if (accepted) return { propId:prop.id, custody:accepted.holderId ? prop.kind === 'worn-object' ? 'worn' : 'held' : 'unheld',
        holderId:accepted.holderId, location:accepted.location, visibility:accepted.visibility, eventId:prop.eventId,
        evidence:'Retain the exact already accepted film-start state for this shared object.' };
      const fixture = fixtures.find(candidate => (candidate.id === prop.id || candidate.quote === prop.quote)
        && events.some(event => event[candidate.field] === candidate.quote));
      if (!fixture) throw new Error('Add an explicit known lifecycle film-start fixture for prop ' + prop.id + '.');
      const event = events.find(event => event[fixture.field] === fixture.quote);
      return { propId:prop.id, custody:fixture.custody, holderId:fixture.holderId, location:fixture.location,
        visibility:'visible', eventId:event.id, evidence:fixture.evidence };
    }) };
  }
  if (args.schema.properties.locationRoles) {
    if (value !== null && value !== undefined) return value;
    const request = JSON.parse(args.messages.at(-1).content);
    return { locationRoles: request.storySpatialRolePolicy.knownLocationIds.map(locationId => ({
      locationId, role:'physical-set', physicalSetId:locationId,
      evidence:'Explicit lifecycle fixture declares an enclosing physical set.', correction:'' })) };
  }
  if (args.schema.properties.causalProps) {
    if (value !== null && value !== undefined) return value;
    const request = JSON.parse(args.messages.at(-1).content), events = request.events || [];
    // Exact known lifecycle stories receive explicit mocked extraction output.
    // This fixture is not a semantic reviewer or native extraction acceptance.
    const fixtures = [
      { field:'cause', quote:'A letter is left at the station.', id:'letter', description:'A paper letter.' },
      { field:'cause', quote:'A sealed letter lies on the platform.', id:'letter', description:'A sealed paper letter.' },
      { field:'description', quote:'She hands the letter to the owner.', id:'letter', description:'A paper letter.' },
      { field:'description', quote:'The man catches the wobbling cup.', id:'cup', description:'A solid red cup.' },
    ];
    const fixture = fixtures.find(candidate => events.some(event => event[candidate.field] === candidate.quote));
    if (!fixture) return { causalProps:[] };
    const event = events.find(event => event[fixture.field] === fixture.quote);
    const prior = request.previouslyBuiltProps?.find(prop => prop.id === fixture.id);
    return { causalProps:[{ id:fixture.id, description:prior?.description || fixture.description, kind:'movable-object', origin:'already-present-at-film-start',
      sourceEvidence:{eventId:event.id,field:fixture.field} }] };
  }
  if (args.schema.properties.ending && args.schema.properties.objective) {
    if (value !== null && value !== undefined) return value;
    return { ...lifecyclePremise };
  }
  if (args.schema.properties.landmarks) {
    if (value !== null && value !== undefined) return value;
    const request = JSON.parse(args.messages.at(-1).content);
    return { landmarks: [
      { id:'station', label:'Station', kind:'fixed-fixture', attachedTo:'environment', propId:'', position:'On the left of the shared clear path', description:'A fixed wooden station.' },
      { id:'doorway', label:'Doorway', kind:'structure', attachedTo:'environment', propId:'', position:'On the right of the shared clear path', description:'A fixed open doorway.' },
    ], axisFromId:'station', axisToId:'doorway', cameraSide:'near-side',
    ...(args.schema.properties.props ? { props:structuredClone(request.story?.propCandidates || []) } : {}) };
  }
  if (args.schema.properties.imagePrompt && !args.schema.properties.characters) {
    if (value !== null && value !== undefined) return value;
    return { imagePrompt:'An empty physical set with a fixed wooden station on the left, an open doorway on the right and a clear path between them.' };
  }
  if (args.schema.properties.verdict) {
    if (value !== null && value !== undefined) return value;
    return { verdict:'passed', evidence:'Explicit mocked local action and physical states are consistent.', correction:'' };
  }
  if (args.schema.properties.progressChecks) {
    if (value !== null && value !== undefined) return value;
    return { progressChecks: Object.fromEntries(Object.keys(args.schema.properties.progressChecks.properties).map(category => [category, { verdict:'passed', shotIds:[], correction:'' }])) };
  }
  if (args.schema.properties.checks) {
    if (value !== null && value !== undefined) return value;
    if (args.schema.properties.replacementPremise) return { checks:{grounding:true,causality:true,filmability:true}, correction:'', replacementPremise:JSON.parse(args.messages.at(-1).content).premise };
    const criteria = args.schema.properties.checks.items.properties.criterion.enum;
    return {checks:criteria.map(criterion=>({criterion,passed:true,evidence:'Explicit fixture direction is coherent.',correction:''}))};
  }
  if (args.schema.properties.objective && args.schema.properties.characters && value?.characters) {
    value = structuredClone(value);
    value.objective ??= value.continuity?.objective || 'Complete the visible story objective.';
    delete value.continuity;
    for (const beat of value.beats || []) delete beat.groupId;
  }
  if (args.schema.properties.continuity && value?.characters && !value.continuity) {
    value = structuredClone(value);
    const locations = [...new Set(value.beats.map(beat => beat.locationId || ''))];
    value.continuity = { objective:'Complete the visible story objective.', groups:locations.map((locationId,index) => ({
      id:'group_' + index, locationId, layout:'Station on the left, doorway on the right, one clear path between them.',
      axis:'Station to doorway runs left to right.', cameraSide:'Camera remains on the near side of the path.', props:[],
    })) };
    for (const beat of value.beats) beat.groupId = value.continuity.groups.find(group => group.locationId === (beat.locationId || '')).id;
  }
  if (args.schema.properties.shots?.items.properties.continuity && value?.shots) {
    const request = JSON.parse(args.messages.at(-1).content);
    value = structuredClone(value);
    for (const shot of value.shots) if (!shot.continuity) {
      const groups = request.continuityContext?.groups || [];
      const group = groups.find(group => group.locationId === shot.locationId) || groups[0];
      const state = position => ({ actors:(shot.characterIds || []).map(id => ({id,position,facing:'Toward the doorway on the right.',
        travel:'Left to right along the path.',pose:'Standing upright.'})), props:(group?.props || []).map(prop => ({id:prop.id,...prop.initialState})) });
      // Each allocated mock event reaches its own endpoint. This is explicit
      // fixture progression, not a claim that native footage performed it.
      shot.endState += ' Mock event endpoint ' + shot.id + '.';
      shot.continuity = {groupId:group?.id || request.currentScene?.beat?.groupId,start:state('Beside the station.'),end:state('At the doorway after mock event ' + shot.id + '.'),transitionReason:'The actor walks along the path into the next composition.'};
    }
  }
  return value;
}
