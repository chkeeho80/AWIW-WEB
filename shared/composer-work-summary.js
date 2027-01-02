import { isDefaultWorkTitle, workText } from './creation-text.js';

const text=value=>typeof value==='string'?value.replace(/\s+/g,' ').trim():'';
const short=(value,length=150)=>{const result=text(value);return result.length>length?result.slice(0,length-1)+'…':result;};
const file=value=>text(value).split(/[\\/]/).at(-1)?.replace(/\.(safetensors|gguf|pt|pth|ckpt)$/i,'')||'';
const engines={'ace-step-1.5':'ACE-Step 1.5','ace-music-flash':'ACE Music','yue2':'YuE 2','wan2.2':'Wan 2.2','wan22-i2v':'Wan 2.2','ltx2':'LTX','ltx2.3':'LTX 2.3','ltx23':'LTX 2.3','minimax-h3':'H3','minimax-h3-ref2va':'H3 Ref2VA','reference-edit':'Qwen','native-inpaint':'Fun Union','ideogram-reference-edit':'Ideogram 4.6','flux3-reference-edit':'FLUX.3'};

// A prompt written in a model's JSON form is about its first sentence.
const captionLine=prompt=>{if(!String(prompt||'').trim().startsWith('{'))return prompt;try{return JSON.parse(prompt).high_level_description||prompt;}catch{return prompt;}};
// The words a work is about: its prompt (or lyrics, script, spoken text) and, without one, the source file it started from.
function contentText(kind,snapshot,{draft,editor,editing}){
  // A picture being changed by saying it is about what was said, in order.
  if(kind==='image'&&snapshot.fix?.root)return Object.values(snapshot.fix.steps||{}).map(step=>step.words).join(' — ')||snapshot.fix.root.name;
  if(kind==='image')return editing?editor.replacementPrompt||editor.generationPrompt||editor.source?.name:captionLine(draft.prompt)||snapshot.source?.name;
  if(kind==='music')return snapshot.materials?.theme||draft.lyrics||draft.style;
  if(kind==='radio')return snapshot.premise||draft.script||(Array.isArray(draft.lines)?draft.lines.map(line=>line.text||'').join(' '):'');
  if(kind==='voice')return snapshot.mode==='stt'?snapshot.transcript||snapshot.source?.name:draft.text;
  // While a video is split into moves its prompt is the text for the model; the line it came from is the person's.
  if(kind==='video')return snapshot.moves?.plan?.prompt===draft.prompt&&snapshot.moves?.line||draft.prompt||snapshot.description;
  if(kind==='motion')return [snapshot.base?.name,snapshot.ref?.name].filter(Boolean).join(' → ');
  if(kind==='prompt')return snapshot.text||snapshot.manualText||snapshot.positivePrompt||snapshot.prompt||snapshot.finalText||snapshot.idea;
  return '';
}

// A work stands in the list once something was made in it, a picture was brought into it to be changed, or its person kept it
// on purpose (named, saved or copied it). Anything else is only writing that was left off, and is listed as that.
export function isMadeWork(work) {
  const snapshot=work?.snapshot||{},editor=snapshot.editor||{};
  return Boolean(work?.kept||work?.saveKind==='manual'||snapshot.jobIds?.length||snapshot.fix?.root||editor.source||editor.basic?.source||editor.ai?.source);
}
// Writing left off, as the sentence it is. A name it took from words since taken out says nothing.
export const workSentence=(kind,work)=>describeSavedWork(kind,work).summary||(work.title===work.autoTitle?'':work.title);

// Derive small, read-only descriptions from the saved authoring snapshot. Never
// use the currently edited draft or load full-size media just to open a picker.
export function describeSavedWork(kind,value={}) {
  const snapshot=value.snapshot||value,draft=snapshot.draft||snapshot.settings||snapshot.scenes?.[0]?.settings||{};
  const workspace=snapshot.editor||{},editor=workspace.workspaceVersion===1?(workspace.mode==='ai'?workspace.ai:workspace.basic)||{}:workspace,editing=kind==='image'&&snapshot.editorVisible;
  const basic=editing&&workspace.workspaceVersion===1&&workspace.mode!=='ai';
  const fix=kind==='image'&&snapshot.fix?.root?snapshot.fix:null;
  const mode=kind==='image'?workText(basic?'basicImage':editing||fix?'editImage':'createImage'):workText(kind);
  const recipe=text(fix?fix.engine||'ideogram-reference-edit':kind==='voice'?(snapshot.mode==='stt'?draft.sttModel||'qwen3-asr-0.6b':draft.model||'voxcpm2'):editing?editor.engine:draft.recipeId||draft.engine);
  const model=kind==='voice'?({'voxcpm2':'VoxCPM2','qwen3-tts-custom-voice':'Qwen3-TTS 1.7B','qwen3-tts-0.6b-custom-voice':'Qwen3-TTS 0.6B','cosyvoice3-0.5b':'CosyVoice3','qwen3-asr-0.6b':'Qwen3-ASR 0.6B','whisper-large-v3-turbo':'Whisper large-v3-turbo'}[recipe]||file(recipe)):editing?(engines[recipe]||file(recipe)):engines[recipe]||file(draft.checkpoint||draft.model||draft.models?.primary||draft.models?.diffusion||draft.models?.unet||recipe);
  const summary=contentText(kind,snapshot,{draft,editor,editing});
  const dimensionsSource=fix?fix.root:editing?editor.source||{}:draft;
  const dimensions=Number(dimensionsSource.width)>0&&Number(dimensionsSource.height)>0?`${dimensionsSource.width} × ${dimensionsSource.height}`:'';
  const duration=Number(draft.maxDuration||draft.duration||snapshot.targetSeconds)||(Number(draft.frames)>0&&Number(draft.fps)>0?draft.frames/draft.fps:0);
  const promptFormat=kind==='prompt'&&snapshot.authoring_format?workText(snapshot.authoring_format==='tags'?'tagsFormat':'naturalFormat'):'';
  const promptStage=kind==='prompt'&&snapshot.savedView?workText(snapshot.savedView==='final'?'finalStage':'draftStage'):'';
  const metadata=[mode,kind==='voice'?(snapshot.mode==='stt'?'STT':'TTS'):'',model,promptFormat,promptStage,dimensions,duration>0?workText('durationSeconds',{seconds:Math.round(duration*10)/10}):''].filter(Boolean).join(' · ');
  return {icon:kind==='music'||kind==='radio'||kind==='voice'?'music':kind==='video'||kind==='motion'?'video':kind==='prompt'?'file':'image',metadata:short(metadata,180),summary:short(summary),searchText:text(summary).slice(0,65536)};
}

// A name the app gave a file by itself (a number, a date, an id) says nothing about what is in it.
const APP_WORDS=/(?<!\p{L})(edit|final|generated|generation|image|upscaled?|video|motion|comfyui|awiw|untitled|work)(?!\p{L})/giu;
const numbered=name=>!/\p{L}/u.test(text(name).replace(/[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}/gi,' ').replace(/_/g,' ').replace(/\b(?=[a-f]*\d)[\da-f]{4,}\b/gi,' ').replace(APP_WORDS,' '));
// Who follows which movement, in the names a person would know them by. A clip found outside may carry its site's list of words.
const motionWords=({base,ref})=>[base?.name,ref?.from==='search'?text(ref.name).split(',')[0]:ref?.name]
  .filter(name=>name&&!isDefaultWorkTitle(name)&&!numbered(name)).join(' → ');

// A new work is named from what is in it, the way a reader would call it: the opening words of its prompt
// (weights, LoRA tags and section marks left out), or the name of the file it started from. '' while it is empty.
const QUALITY=/^(masterpiece|best quality|high quality|highres|absurdres|ultra[- ]detailed|very aesthetic|8k|4k|score \d+(?: up)?)$/i;
export function autoWorkTitle(kind,value={}) {
  const snapshot=value.snapshot||value,draft=snapshot.draft||snapshot.settings||snapshot.scenes?.[0]?.settings||{};
  const workspace=snapshot.editor||{},editor=workspace.workspaceVersion===1?(workspace.mode==='ai'?workspace.ai:workspace.basic)||{}:workspace,editing=kind==='image'&&snapshot.editorVisible;
  const words=text(text(kind==='motion'?motionWords(snapshot):contentText(kind,snapshot,{draft,editor,editing}))
    .replace(/<[^>]*>/g,' ').replace(/\[[^\]]*\]/g,' ').replace(/\(([^():]*):[\d.]+\)/g,'$1').replace(/[()[\]{}]/g,' ')
    .replace(/\.(png|jpe?g|webp|avif|gif|mp4|webm|mov|wav|mp3|flac|ogg)$/i,'').replace(/[_]+/g,' ').replace(/\s*,\s*/g,', ').replace(/^[\s,.;:!?·-]+/,''));
  if(!words)return '';
  // Whole phrases are kept, so a name never stops on a dangling word; a first phrase too long is cut at a word.
  const phrases=words.split(/(?<=[.!?。])\s/)[0].split(', ').filter(phrase=>phrase&&!QUALITY.test(phrase));
  let title='';
  for(const phrase of phrases){const next=title?title+', '+phrase:phrase;if(next.length>48&&title)break;title=next;}
  if(title.length>48){let cut='';for(const word of title.split(' ')){const next=cut?cut+' '+word:word;if(next.length>48&&cut)break;cut=next;}title=cut;}
  return title.slice(0,60).replace(/[\s,.;:·-]+$/,'');
}

export function savedWorkMatches(kind,value,query='') {
  const needle=text(query).toLocaleLowerCase();if(!needle)return true;
  const description=describeSavedWork(kind,value);
  return [value.title,value.name,description.metadata,description.searchText].map(text).join(' ').toLocaleLowerCase().includes(needle);
}
