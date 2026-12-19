// Synavique carries a single audio type. The gallery, not the requesting
// client, establishes which comparisons qualify before any file is decoded.
const media=Object.freeze({image:'image',video:'video',music:'audio',voice:'audio',sfx:'audio'});
// Work surfaces include editors and sources outside the five choice engines.
export const creationMedia=Object.freeze({...media,character:'image',canvas:'video',edit:'video',motion:'video'});
export const choiceDomains=Object.freeze(Object.keys(media));
export const choiceFields=Object.freeze(choiceDomains.map(name=>name+'Choices'));

export function domainsForMedia(kind){
  // Existing music-only clients can still request the narrower comparison.
  return choiceDomains.filter(name=>media[name]===kind||(kind==='music'&&name==='music'));
}

export function choiceEngines(history,kind){
  return domainsForMedia(kind).map(name=>history?.[name+'Choices']).filter(Boolean);
}

// A single audio response can be checked by several engines. A review
// should only be offered when the same one can handle the next step.
export function singleReviewer(choices,roomId,messageId){
  const ready=choices.filter(x=>x.reviewReady?.(roomId,messageId));
  return ready.length===1?ready[0]:undefined;
}
