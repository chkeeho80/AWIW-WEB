import { AsyncLocalStorage } from 'node:async_hooks';
import { mentionedTopics, relevant, skipsMemory, workspaceHint, shape, duration, audio } from './reminique-context.mjs';

// Only interactive requests from the app receive this capability. MCP calls,
// background jobs and ordinary programmatic callers do not inherit it.
const scope=new AsyncLocalStorage();
export const isWorkspaceRequest=()=>typeof scope.getStore()==='function';
export function withWorkspaceReferences(headers,read,work) {
  const local=headers.origin && headers.origin==='http://'+headers.host && headers['x-awiw-request']==='1' && !headers['x-awiw-mcp-actor'];
  return scope.run(local?read:null,work);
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
const tempo=/\bbpm\b|\d+\s*bpm|템포|박자|빠르|빠른|느리|느린|속도|\b(?:tempo|slow|fast|upbeat|uptempo|downtempo|allegro|adagio)\b/i;
const hair=/머리색|머리\s*색|헤어\s*컬러|염색|[금흑백갈적은]발|(?:검|검정|검은|갈색|금색|붉은|빨간|은색|색)\s*(?:머리|헤어)|\b(?:hair|blonde?|brunette|redhead|bald|haired)\b/i;
const nonCreative=/디버그|오류|번역|검수|분석|검사|평가|확인만|설명만|\b(?:debug|error|translate|review|evaluate|analy[sz]e|inspect|diagnose)\b/i;
const creative=/만들|만드|그려|그리|생성|기획|제안|추천|제작|편집|연출|계획|프롬프트|디자인|구상|작곡|뽑아|짜\s*줘|구성|해\s*줘|써\s*줘|바꿔|촬영|찍어|\b(?:make|create|draw|design|compose|plan|suggest|recommend|generate|render|edit|prompt|direct|write|shoot)\b/i;

export function workspaceTopics({task,text='',preset=false,cards=[]}) {
  const words=text.normalize('NFKC').replace(/\s+/g,' ');
  if (skipsMemory(words) || /새롭게만|완전히 새롭게|평소(?:와|랑|하고) 다르게|색다르게|기억하지 말|\b(?:start fresh|from scratch|without personalization|no memory|no preferences)\b/i.test(words))
    return new Set();
  const named=mentionedTopics(words);
  let allowed=[];
  switch (task) {
    case 'companion': allowed=nonCreative.test(words)?[]:[...relevant(words)];break;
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
  const topics=new Set(allowed);
  if (shape.test(words)) for (const key of [...framing,...image]) topics.delete(key);
  if (duration.test(words)) topics.delete('duration');
  if (audio.test(words)) topics.delete('sound');
  if (tempo.test(words)) topics.delete('tempo');
  if (hair.test(words)) topics.delete('hair');
  return topics;
}

export async function referenceFor(input,context,signal) {
  signal?.throwIfAborted();
  const read=scope.getStore();
  if (!read || !context) return input;
  const topics=workspaceTopics(context);
  if (!topics.size) return input;
  const timeout=AbortSignal.timeout(3000);
  const bound=signal?AbortSignal.any([signal,timeout]):timeout;
  let stop;
  try {
    const interrupted=new Promise(resolve=>{
      stop=()=>resolve(null);
      bound.addEventListener('abort',stop,{once:true});
    });
    const brief=await Promise.race([read(bound),interrupted]);
    if (bound.aborted || !brief) return input;
    const personal=context.task==='companion' && brief.recording && brief.reference?.enabled && !brief.unavailable
      ? context.preferences?.(topics) : '';
    const hint=[personal,workspaceHint(brief,topics,context.task,context.text)].filter(Boolean).join('\n');
    if (!hint) return input;
    if (typeof input==='string') return hint+'\n\n'+input;
    if (input[0]?.role!=='system' || typeof input[0].content!=='string') return input;
    return [{...input[0],content:input[0].content+'\n\n'+hint},...input.slice(1)];
  } catch {return input;}
  finally {bound.removeEventListener('abort',stop);signal?.throwIfAborted();}
}
