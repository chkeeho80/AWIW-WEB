import { randomUUID } from 'node:crypto';
import { audio, duration, shape, skipsMemory, relevant } from './reminique-context.mjs';
import { isWorkspaceRequest } from './reminique-assist.mjs';

const invalid=()=>Object.assign(new Error('This question is no longer available.'),{statusCode:409});
const veto=/[?？\n"“”]|기억하지|묻지|물어보지|질문|말\s*걸지|조용히|말없이|바빠|바쁘|급해|급히|급한|빨리|시간이? 없|지금 당장|답만|결과만|짜증|힘들|기분이? 안 좋|그만|분석|검수|번역|오류|디버그|개발|코드|다르게|실험|테스트|의뢰|납품|때문|이라서|쇼츠|릴스|\b(?:busy|urgent|quietly|silently|just|stop|questions?|ask|quickly|review|translate|debug|test|experiment|client|because|shorts|reels)\b/i;
const creativeRequest=/만들어|만들자|그려|짜\s*줘|해\s*줘|해보자|해\s*보자|뽑아|써\s*줘|기획해|추천해|제안해|디자인해|작곡해|생성해|연출해|\b(?:make|create|draw|compose|plan|generate|suggest|render|design)\b/i;
const report=/^(?:(?:내가|나는|난|제가|저는|아까|방금|어제) )?(?:(?:그|이|아까 만든|방금 만든) )?(영상|비디오|이미지|사진|그림|노래|음악|작품|결과물)(?:은|는|을|를)?\s*(지웠어|지웠어요|삭제했어|삭제했어요|다시 만들었어|다시 만들었어요|다시 뽑았어|재생성했어)$/;
const inEnglish=/^i (deleted|removed|remade|redid) (?:the|that|this|my) (video|image|picture|photo|song|track|work)$/i;
const domains={
  direction:['portrait','landscape','square'],imageShape:['portrait','landscape','square'],
  tempo:['fast','slow'],duration:['short'],sound:['silent'],
};
const specified={direction:shape,imageShape:shape,tempo:/템포|박자|빠른|빠르게|느린|느리게|속도|bpm|\b(?:tempo|fast|slow)\b/i,duration,sound:audio};
const priorValues={...domains,tempo:['fast','moderate','slow'],duration:['short','mediumLength','long'],sound:['silent','withAudio']};
function known(items,row) {
  return items.some(v=>row.topic?v.topic===row.topic && v.value===row.value:v.action===row.action);
}

// Only an unambiguous first-person report, or a measured change already used
// on this exact turn. Never look through trash or use assistant text as evidence.
export function questionFor(input,items=[],reasons=[]) {
  if (typeof input!=='string' || !input.trim() || input.length>220 || skipsMemory(input) || veto.test(input)) return;
  const text=input.trim().replace(/[.!~ㅋㅎ ]+$/,'').normalize('NFKC').replace(/\s+/g,' ');
  const verb=report.exec(text)?.[2]||inEnglish.exec(text)?.[1];
  if (verb) {
    const action=/지웠|삭제|deleted|removed/i.test(verb)?'delete':'retry';
    const row={action,topic:'',value:'',options:action==='delete'?['space','duplicate','finished','defect']:['defect','trial','brief']};
    if (!known(reasons,row)) return row;
    return;
  }
  if (!creativeRequest.test(text)) return;
  for (const source of ['pickedVideo','pickedImage','direction','imageShape','tempo','duration','sound']) {
    const topic=({pickedVideo:'direction',pickedImage:'imageShape'})[source]||source;
    const item=items.find(x=>x.topic===source);
    if (!item?.previous || item.deferred || !domains[topic].includes(item.current?.value) ||
        !priorValues[topic].includes(item.previous.value) || !/^[a-f0-9]{64}$/.test(item.key) ||
        item.previous.value===item.current.value || specified[topic].test(text)) continue;
    if (![item.previous,item.current].every(p=>Number.isInteger(p.days)&&p.days<=7&&Number.isInteger(p.count)&&p.count>=3&&p.count<=p.days&&p.count>p.days/2)) continue;
    const options=['trial','brief','personal'];
    if (['direction','duration','sound'].includes(topic)) options.unshift('shorts');
    const row={action:'choose',topic,value:item.current.value,source,previous:item.previous.value,options};
    if (!known(reasons,row)) return {...row,key:item.key};
  }
}

// Tickets belong only to the tab that started the turn. They never become
// messages or provider context and expire on navigation, inactivity or restart.
export function createQuestions({store,history,runs,readCreativeBrief}) {
  const pending=new Map();
  const allowed=(q,topic='')=>history?.allowsReason?.(q.revision,topic,true);
  function begin(run,user) {
    const choice=run.reminique;
    if (!isWorkspaceRequest() || choice?.mode!=='auto' || choice.topics || user.attachments.length ||
        !Number.isSafeInteger(choice.revision) || !allowed(choice) || !user.content || user.content.length>220 ||
        veto.test(user.content) || skipsMemory(user.content)) return;
    const state=store.reasons.read();
    if (!state.enabled || !state.questions.enabled || state.questions.nextAt>Date.now()) return;
    const direct=questionFor(user.content,[],state.items);
    if (direct && ['told','skipped'].includes(state.relationship.mode)) return;
    if (!direct && !(creativeRequest.test(user.content) && relevant(user.content).size)) return;
    return {ticket:randomUUID(),revision:choice.revision,timeZone:choice.timeZone,
      behavior:state.relationship.mode,relationshipRevision:state.relationship.revision,
      reasonRevision:state.revision,serial:state.questions.revision,user:{id:user.id,createdAt:user.createdAt}};
  }
  function finish(run,user,reply) {
    const q=run.question;
    if (!q || !reply || reply.status!=='complete' || reply.mediaPreviews?.length || /[?？]|까요[.!~ ]*$/.test(reply.content) ||
        reply.execution?.context?.deliveryState!=='returned' || run.controller.signal.aborted) return;
    const row=questionFor(user.content,q.evidence,store.reasons.read().items);
    if (!row || (row.action!=='choose' && ['told','skipped'].includes(q.behavior))) return;
    for (const [key,value] of pending) if (value.expiry<=Date.now()) pending.delete(key);
    if (pending.size>=32) pending.delete(pending.keys().next().value);
    pending.set(user.roomId,{...q,evidence:undefined,reply:reply.id,row,expiry:Date.now()+60000});
  }
  function current(room,q) {
    if (pending.get(room)!==q || q.expiry<=Date.now() || runs.has(room) || !allowed(q,q.row.topic) ||
        (q.row.source && !allowed(q,q.row.source)) || !store.reasons.latest(room,q.user.id,q.reply)) return false;
    const state=store.reasons.read();
    return state.enabled && state.revision===q.reasonRevision && state.questions.enabled &&
      state.relationship.revision===q.relationshipRevision && state.relationship.mode===q.behavior &&
      (q.shown || state.questions.nextAt<=Date.now()) &&
      state.questions.revision===q.serial && !known(state.items,q.row);
  }
  async function handle(room,body,signal) {
    if (!isWorkspaceRequest()) throw Object.assign(new Error('Use Synavique chat.'),{statusCode:403});
    const {ticket,action,cause}=body||{},q=pending.get(room);
    const showing=action==='show';
    if (showing && !q) return {question:null};
    if (!q || q.ticket!==ticket || !['show','answer','skip','mute'].includes(action) ||
        Object.keys(body).length!==(action==='answer'?3:2) ||
        (action==='answer' && !q.row.options.includes(cause)) || showing===!!q.shown || !current(room,q)) throw invalid();
    const {key,...view}=q.row;
    if (key && (showing || action==='answer')) {
      const timeout=AbortSignal.timeout(3000);
      const bound=signal?AbortSignal.any([signal,timeout]):timeout;
      const brief=await readCreativeBrief(q.timeZone,bound);
      if (bound.aborted || !brief?.recording || brief.unavailable || !brief.items.some(item=>item.key===key && item.topic===view.source && !item.deferred) ||
          !current(room,q) || showing===!!q.shown) throw invalid();
    }
    if (signal?.aborted) throw invalid();
    if (showing) {
      if (!store.reasons.claim(q.serial)) throw invalid();
      q.serial++;q.shown=true;q.expiry=Date.now()+10*60000;
      return {question:{...view,voice:q.behavior}};
    }
    const reply=store.reasons.respond(q.serial,q.user,action,{...view,cause});
    pending.delete(room);
    return reply;
  }
  return {begin,finish,handle,drop:room=>pending.delete(room),close:()=>pending.clear()};
}
