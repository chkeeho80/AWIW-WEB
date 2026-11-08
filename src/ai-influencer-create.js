import {createAiInfluencer} from './ai-influencer.js';

const validId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(value);
export function influencerCreateRoute(workId,{manual=false}={}){
  if(!validId(workId))throw new TypeError('Use an exact saved work identity.');
  return 'director/ai-influencer?'+(manual?'':'view=ai&')+'work='+encodeURIComponent(workId);
}

// Both modes share one authoring, reference and native production owner.
export function createAiInfluencerCreate(options={}){return createAiInfluencer({...options,aiMode:true});}
