import { inferPurpose, moveTo, useCue } from './reminique-choice-goal.mjs';
import { requestIntent, requestWords } from './reminique-intent.mjs';

// Explicit requests take precedence over inferred work and return cues.
const quoted=/"[^"]*"|“[^”]*”|‘[^’]*’|「[^」]*」|『[^』]*』|(?<!\w)'[^']*'(?!\w)|\x60[^\x60]*\x60/g;
// requestWords uses NFKC, which converts ㅋ and ㅎ to leading jamo.
const lead=/^(?:(?:좋아|자|그럼|(?:이제|지금)(?:부터)?(?:는)?|이번엔|이번에는|다음은|우선|다시|그러면|알겠어|ok(?:ay)?|now|please|let's)[\s,.!~]+)*/i;
const finish=/^(?:(?:기존|이전|지금|하던)?\s*(?:작업|작품|프로젝트|이거|이건|그건)(?:은|는)?)?\s*(?:여기까지(?:\s*하고)?|끝내고|마치고|접어\s*두고)[\s,.!~]+/;
const next=/^(?:완전히|아예)?(?:새(?:로운)?|다른|별도(?:의)?)(?:작품|프로젝트|작업)(?:으로|로|을|를)?(.+)$/;
const back=/^(원래|처음|첫번째|이전|직전|아까|기존|지난번)(?:의|에)?(?:(?:하던|했던|진행하던|만들던)?(?:작품|프로젝트|작업)|하던(?:거|걸|것))(?:으로|로|을|를)?(?:다시)?(.+)$/;
// Require the entire first directive. "새 프로젝트 시작 버튼" describes
// a button, and "시작해 봤어" describes the past.
const request=/^(?:하자|할게|할래|하겠습니다|해(?:보자|볼게|줘|주세요|요)?)$/;
const switchWork=/^(?:(?:넘어가|들어가|가|바꿔|만들어)(?:자|보자|볼게|줘|주세요|요)?|(?:넘어갈|갈|바꿀|만들)(?:게|래)|(?:바꾸|만들|옮기)자|이?야|입니다)$/;
const resume=/^(?:돌아가(?:자|보자|줘|주세요|요)?|돌아와(?:줘|주세요)?|돌아갈(?:게|래)|이어가(?:자|보자|줘|요)?|이어서|마저)$/;
const beginEnglish=/^(?:start|begin|switch to|move (?:on )?to)\s+(?:(?:a|the)\s+)?(?:new|different|another|separate)\s+(?:project|work)(?:\s+(?:about|for|with)\s+.+)?$/i;
const resumeEnglish=/^(?:go back to|return to|switch back to|resume)\s+(?:(?:the|our|my)\s+)?(original|first|previous|earlier|last)\s+(?:project|work)$/i;

function transition(words){
  const clean=words.replace(quoted,' ').replace(/[\u110f\u1112]+/g,' ').trim();
  const start=clean.replace(lead,'').replace(finish,'').replace(lead,'');
  if(/[,!.~]\s*(?:라(?:고|는)|하(?:고|는)\s*대사)/.test(start))return;
  const line=start.split(/[.!~,。！]/,1)[0].trim();
  if(/[?？]/.test(line))return;
  if(beginEnglish.test(line))return 'new';
  const en=resumeEnglish.exec(line);
  if(en)return /original|first/i.test(en[1])?'first':'back';
  const command=line.replace(/\s+/g,'').replace(/^(?:이건|이번건은|이번거는)/,'');
  const change=next.exec(command)?.[1];
  if(change&&(switchWork.test(change)||/^(?:시작|진행|전환)$/.test(change)||
      request.test(change.replace(/^(?:시작|진행|전환)/,''))))return 'new';
  // Without an earlier-work qualifier, "하던 작업 이어서" just
  // means continue here. Only an explicit return points to another work.
  const returning=/^하던(?:프로젝트|작품|작업)(?:으로|로)(?:다시)?(돌아.+)$/.exec(command);
  if(returning&&resume.test(returning[1]))return 'back';
  const prior=back.exec(command);
  if(prior&&(resume.test(prior[2])||request.test(prior[2].replace(/^(?:복귀|재개|이어서|계속|마저)/,'')))){
    return /^(?:원래|처음|첫번째)$/.test(prior[1])?'first':'back';
  }
}

export function purposeAction(text){
  const words=requestWords(text);
  const intent=requestIntent(words);
  if(intent==='ignore'||intent==='experiment')return 'skip';
  // A following line often contains the actual scene description.
  const firstLine=/[\r\n]/.test(text)?requestWords(text.trimStart().split(/[\r\n]/,1)[0]):words;
  return transition(firstLine)??(intent==='fresh'?'skip':'stay');
}

// Anchor every comparison to its original user turn, including old replies.
// On a backwards seek replay only through that parent, never use future cues.
export function createChoicePurposeReader(db,history){
  const parent=db.prepare("SELECT seq FROM messages WHERE room_id=? AND id=? AND role='user' AND status='complete' AND seq<?");
  const fields=history?.choiceReferences?',id,attachments':'';
  const turns=db.prepare(`SELECT seq,content${fields} FROM messages WHERE room_id=? AND role='user' AND status='complete' AND seq>? AND seq<=? ORDER BY seq`);
  const cache=new Map();
  function advance(state,turn,target,room){
    const {seq,content}=turn;
    const words=requestWords(content);
    const use=useCue(words.replace(quoted,' '));
    const materials=turn.attachments&&turn.attachments!=='[]';
    const relevant=seq===target||use!==undefined||materials||/작업|작품|프로젝트|하던|project|work/i.test(words.replace(/\s+/g,''));
    const action=relevant?purposeAction(content):'stay';
    if(action==='stay'){
      const refs=materials?history.choiceReferences(room,turn.id,JSON.parse(turn.attachments)):undefined;
      return inferPurpose(state,seq,{use,refs:refs?.length>=2?refs:undefined});
    }
    state.pending=undefined;
    if(action==='skip')return null;
    if(action==='new'){
      if(!state.seq)state.first=state.previous=seq;
      else state.previous=state.current;
      state.current=seq;
    }else moveTo(state,action==='first'?(state.first??0):state.previous);
    return state.current;
  }
  function read(message){
    if(!message.parentId)return 0; // Legacy previews without a user turn.
    const id=message.roomId;
    const target=parent.get(id,message.parentId,message.seq)?.seq;
    if(!target)return null;
    const saved=cache.get(id);
    const version=history?.choiceReferenceVersion?.();
    const state=saved&&saved.version===version&&saved.seq<=target?saved:
      {seq:0,current:0,previous:0,known:new Map(),version};
    cache.delete(id);
    for(const turn of turns.iterate(id,state.seq,target)){
      state.result=advance(state,turn,target,id);
      state.seq=turn.seq;
    }
    if(cache.size>=16)cache.delete(cache.keys().next().value);
    cache.set(id,state);
    return state.result;
  }
  return {
    read(message){try{return read(message);}catch{return null;}},
    forget:id=>cache.delete(id),
  };
}
