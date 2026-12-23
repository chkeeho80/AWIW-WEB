import { AsyncLocalStorage } from 'node:async_hooks';
import { mentionedTopics, relevant, workspaceHint } from './reminique-context.mjs';
import { automaticTopics, requestWords, recommendationMode, skipsMemory } from './reminique-intent.mjs';

// Only interactive requests from the app receive this capability. MCP calls,
// background jobs and ordinary programmatic callers do not inherit it.
const scope=new AsyncLocalStorage();
const workControls=new AsyncLocalStorage();
export const isGesture=id=>/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id);
export const workControlTokens=()=>isWorkspaceRequest()?workControls.getStore()?.tokens||[]:[];
export const canvasUndoRevision=()=>isWorkspaceRequest()?workControls.getStore()?.undoTo:undefined;
export const isWorkspaceRequest=()=>typeof scope.getStore()==='function';
export function withWorkspaceReferences(headers,read,work) {
  const local=headers.origin && headers.origin==='http://'+headers.host && headers['x-awiw-request']==='1' && !headers['x-awiw-mcp-actor'];
  const tokens=local&&headers['x-awiw-work-controls'];
  const ids=typeof tokens==='string'&&tokens.length<=512?tokens.split(','):[];
  const valid=ids.length<=12&&ids.every(id=>isGesture(id.startsWith('~')?id.slice(1):id));
  const revision=headers['x-awiw-canvas-undo'];
  const undoTo=local&&typeof revision==='string'&&/^[1-9]\d{0,14}$/.test(revision)?Number(revision):undefined;
  return workControls.run({tokens:valid?ids:[],undoTo},()=>scope.run(local?read:null,work));
}

// A queue may drain several submissions in the async context of its first
// caller. Retain only each submitter's reader in memory, never a saved brief.
export function queuedReferences() {
  const readers=new Map();
  return {
    capture(id){const read=scope.getStore();if (read) readers.set(id,read);},
    forget(id){readers.delete(id);},
    run(id,work){
      const read=readers.get(id);
      readers.delete(id);
      return scope.run(read??null,work);
    },
  };
}

const image=['imageShape','pickedImage'],framing=['direction','pickedVideo'],video=[...framing,'duration','sound'];

const nonCreative=/디버그|오류|번역|검수|분석|검사|평가|확인만|설명만|\b(?:debug|error|translate|review|evaluate|analy[sz]e|inspect|diagnose)\b/i;
const creative=/만들|만드|그려|그리|생성|기획|제안|추천|제작|편집|연출|계획|프롬프트|디자인|구상|작곡|뽑아|짜\s*줘|구성|해\s*줘|써\s*줘|바꿔|촬영|찍어|\b(?:make|create|draw|design|compose|plan|suggest|recommend|generate|render|edit|prompt|direct|write|shoot)\b/i;

export function workspaceTopics({task,text='',preset=false,cards=[]},includeStyle=false) {
  const words=requestWords(text);
  const named=mentionedTopics(words);
  let allowed=[];
  switch (task) {
    case 'companion': return nonCreative.test(words)?new Set():relevant(words,includeStyle);
    case 'home': {
      if (/효과음|나레이션|내레이션|음성|낭독|\b(?:sfx|voice|narration|sound effect)\b/i.test(words) && !named.has('direction')) break;
      if (named.has('direction')) allowed=[...framing,'duration'];
      else if (named.has('tempo')) allowed=['tempo'];
      else if (named.has('imageShape') || named.has('hair')) allowed=image;
      else allowed=['medium'];
      break;
    }
    case 'home-video': allowed=[...framing,'duration'];break;
    case 'picture': allowed=image;break;
    case 'music': allowed=['tempo'];break;
    case 'video': allowed=framing;break; // duration and sound are already set
    case 'cast': allowed=['hair'];break;
    case 'story':
    case 'direction':
    case 'film': {
      if (nonCreative.test(words)) break;
      if (task==='film' && !preset && !creative.test(words)) break;
      if (named.has('direction')) allowed.push(...video);
      if (named.has('imageShape')) allowed.push(...image);
      if (named.has('tempo')) allowed.push('tempo');
      if (named.has('hair')) allowed.push('hair');
      if (!allowed.length && task!=='story' && !/음성|낭독|효과음|대사|자막|\b(?:voice|speech|subtitles?|dialogue|sfx)\b/i.test(words)) {
        if (cards.length) {
          if (cards.includes('video')) allowed.push(...video);
          if (cards.includes('image')) allowed.push(...image);
          if (cards.includes('music')) allowed.push('tempo');
        } else allowed=video;
      }
      if (preset) allowed=allowed.filter(topic=>!video.includes(topic));
      break;
    }
  }
  return automaticTopics(allowed,words,includeStyle);
}

export async function referenceFor(input,context,signal) {
  signal?.throwIfAborted();
  const read=scope.getStore();
  if (!read || !context || recommendationMode(context.text??'')==='off' || (context.readPairHint && skipsMemory(context.text??''))) return input;
  const topics=workspaceTopics(context,true);
  const localSound=context.onVideoSound && automaticTopics(['sound'],context.text).has('sound');
  const remedy=context.task==='companion'&&context.readExperience;
  if (!topics.size && !localSound && !context.readPairHint && !remedy) return input;
  const timeout=AbortSignal.timeout(3000);
  const bound=signal?AbortSignal.any([signal,timeout]):timeout;
  let stop;
  try {
    const interrupted=new Promise(resolve=>{
      stop=()=>resolve(null);
      bound.addEventListener('abort',stop,{once:true});
    });
    const source=await Promise.race([read(bound),interrupted]);
    if (bound.aborted || !source) return input;
    // Filter only this request's copy. The shared summary is still valid
    // for other scenes, other media and conversations.
    const brief=context.selectObservations && source.items?.length
      ? {...source,items:context.selectObservations(source.items,topics)} : source;
    // This output switch is applied locally. Do not include it in the writer's brief.
    if (localSound) workspaceHint(brief,new Set(['sound']),context.task,context.text,values=>context.onVideoSound(values.sound));
    const personal=context.task==='companion' && brief.recording && brief.reference?.enabled && !brief.unavailable
      ? context.preferences?.(workspaceTopics(context),brief.items) : '';
    const usual=workspaceHint(brief,topics,context.task,context.text,context.onDefaults);
    const pair=brief.recording && brief.reference?.enabled && !brief.unavailable && context.readPairHint
      ? await Promise.race([context.readPairHint(brief.reference.revision,bound),interrupted]) : '';
    if (bound.aborted) return input;
    const method=remedy && brief.recording && brief.reference?.enabled && !brief.unavailable
      ? await Promise.race([remedy(brief.reference.revision,bound),interrupted]) : '';
    if (bound.aborted) return input;
    const hint=[personal,usual,pair,method].filter(Boolean).join('\n');
    if (!hint) return input;
    if (typeof input==='string' && context.task==='companion') return input+'\n\n'+hint;
    if (typeof input==='string') return hint+'\n\n'+input;
    if (input[0]?.role!=='system' || typeof input[0].content!=='string') return input;
    return [{...input[0],content:input[0].content+'\n\n'+hint},...input.slice(1)];
  } catch {return input;}
  finally {bound.removeEventListener('abort',stop);signal?.throwIfAborted();}
}
