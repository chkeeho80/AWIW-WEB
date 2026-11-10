import {resolve,relative,isAbsolute,sep} from 'node:path';

const fold=value=>process.platform==='win32'?value.toLowerCase():value;
const contains=(folder,file)=>{
  const rel=relative(fold(resolve(folder)),fold(resolve(file)));
  return !rel||!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+sep);
};

// Match the same registered model folders used by Voice, including folders
// declared outside a Comfy checkout through extra_model_paths.
export function attachVoiceModelContexts(catalog,contexts){
  const entries=['tts','tts06','cosy','asr','stt','whisper','aligner'].flatMap(kind=>{
    const group=catalog[kind];return group?[group,...(Array.isArray(group.models)?group.models:[])].map(model=>({model,role:['tts','tts06','cosy'].includes(kind)?'tts':'asr'})):[];
  });
  entries.push(...(catalog.ttsModels||[]).map(model=>({model,role:'tts'})));
  for(const {model,role} of entries){
    if(!model?.modelPath)continue;
    const candidates=contexts.flatMap(context=>{
      const environment=context.environment;
      if(!environment?.id)return [];
      const folders=[...(context.folders?.[role]||[]).map(item=>item.path),environment.root].filter(Boolean);
      return folders.filter(folder=>contains(folder,model.modelPath)).map(folder=>({folder,environment}));
    }).sort((a,b)=>b.folder.length-a.folder.length);
    const owner=candidates[0]?.environment;
    if(owner){model.environmentId=owner.id;model.environmentName=owner.name||owner.label||owner.id;}
  }
  return catalog;
}
