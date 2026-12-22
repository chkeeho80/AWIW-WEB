const isActive = run => ['queued','running'].includes(run?.status);
const materialKeys = ['theme','keyphrase','mood','viewpoint','progression','repetition','language'];
const source = input => JSON.stringify([input?.style || '',input?.lyrics || '',...materialKeys.map(key=>input?.materials?.[key] || ''),...materialKeys.map(key=>input?.materials?.locks?.[key]===true),input?.styleLocked===true]);
const hasDraftBrief = input => [input?.style,input?.direction,input?.materials?.theme,input?.materials?.keyphrase].some(value=>typeof value==='string'&&value.trim());
const ideaBundle = run => run?.kind==='ideas'||!!(run?.sourceIdea||run?.input?.sourceIdea);
const hasLyrics = candidate => typeof candidate?.lyrics==='string'&&!!candidate.lyrics.trim();
const candidateReady=(candidate,kind)=>candidate?.status==='ready'&&typeof candidate.style==='string'&&candidate.style.trim()&&(kind==='ideas'?candidate.materials&&materialKeys.some(key=>typeof candidate.materials[key]==='string'&&candidate.materials[key].trim()):typeof candidate.lyrics==='string'&&candidate.lyrics.trim());
function inputTooLong(draft){return draft.style.length>4000||draft.lyrics.length>50000||(draft.materials?.theme||'').length>1200||(draft.materials?.keyphrase||'').length>400;}
export {isActive,materialKeys,source,hasDraftBrief,ideaBundle,hasLyrics,candidateReady,inputTooLong};
