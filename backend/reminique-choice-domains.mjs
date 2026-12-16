// Synavique carries a single audio type. The gallery, not the requesting
// client, establishes which comparisons qualify before any file is decoded.
const media=Object.freeze({image:'image',video:'video',music:'audio',voice:'audio',sfx:'audio'});
export const choiceDomains=Object.freeze(Object.keys(media));
export const choiceFields=Object.freeze(choiceDomains.map(name=>name+'Choices'));

export function choiceEngines(history,kind){
  // Existing music-only clients can still request the narrower comparison.
  return choiceDomains.filter(name=>media[name]===kind||(kind==='music'&&name==='music'))
    .map(name=>history?.[name+'Choices']).filter(Boolean);
}
