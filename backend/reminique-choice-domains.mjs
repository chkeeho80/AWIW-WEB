// Synavique carries a single audio type. The gallery, not the requesting
// client, establishes which comparisons qualify before any file is decoded.
const media=Object.freeze({image:'image',video:'video',music:'audio',voice:'audio',sfx:'audio'});
// Work surfaces include editors and sources outside the five choice engines.
export const creationMedia=Object.freeze({...media,character:'image',canvas:'video',edit:'video',motion:'video'});
export const choiceDomains=Object.freeze(Object.keys(media));

export function domainsForMedia(kind){
  return choiceDomains.filter(name=>media[name]===kind);
}
