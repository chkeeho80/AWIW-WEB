import { randomUUID } from 'node:crypto';
import { sanitizeActivityText } from './synavique-activity.mjs';
import { synaviqueError } from './synavique-store.mjs';

const text=(value,limit)=>sanitizeActivityText(typeof value==='string'?value:'',limit);
const identifier=value=>typeof value==='string'&&/^[A-Za-z0-9_.:-]{1,160}$/.test(value);

function displayRequest(request) {
  if (!request || !['permission','question'].includes(request.kind)) throw synaviqueError('지원하지 않는 사용자 입력 요청입니다.',400,'UNSUPPORTED_INTERACTION');
  const value={kind:request.kind,title:text(request.title,160)||'CLI 사용자 확인',detail:text(request.detail,2000),
    toolName:text(request.toolName,160)};
  if(request.kind==='question') {
    if(!Array.isArray(request.questions)||!request.questions.length||request.questions.length>4)throw synaviqueError('지원하지 않는 질문 형식입니다.',400,'UNSUPPORTED_INTERACTION');
    const ids=new Set();
    value.questions=request.questions.map(q=>{
      if(!identifier(q.id)||ids.has(q.id)||q.isSecret===true)throw synaviqueError('비밀정보 또는 지원하지 않는 질문은 원본 CLI에서 확인하세요.',400,'UNSUPPORTED_INTERACTION');
      ids.add(q.id);
      const options=Array.isArray(q.options)?q.options.slice(0,12).map(o=>({label:text(o.label,500),description:text(o.description,800)})).filter(o=>o.label):[];
      // Never change a native option label and send that changed value back.
      if(options.some((o,i)=>o.label!==q.options[i]?.label)||new Set(options.map(o=>o.label)).size!==options.length)throw synaviqueError('질문 선택지에 표시할 수 없는 정보가 있습니다.',400,'UNSUPPORTED_INTERACTION');
      return {id:q.id,header:text(q.header,100),question:text(q.question,2000),options,allowFreeText:q.allowFreeText!==false};
    });
  }
  return value;
}

/** Ephemeral one-shot native replies; raw tool input and answers never enter DB. */
export function createSynaviqueInteractions({runId,signal,onChange=()=>{},onRecord=()=>{}}) {
  const pending=new Map();
  const list=()=>[...pending.values()].map(item=>item.display);
  const record=(item,label,status)=>onRecord(item.display.messageId,{id:'interaction:'+item.display.id,kind:'status',label,
    detail:[item.display.provider,item.display.toolName,item.display.kind==='question'?'사용자 답변 내용은 저장하지 않습니다.':'이번 호출에만 적용하며 실제 도구 실행 결과는 별도입니다.'].filter(Boolean).join(' · '),status});
  const cancel=messageId=>{for(const item of [...pending.values()])if(!messageId||item.display.messageId===messageId)item.finish({decision:'deny'},'사용자 확인 종료','cancelled');};
  signal?.addEventListener('abort',()=>cancel(),{once:true});
  return {
    list,cancel,
    ask({provider,messageId,request,signal:requestSignal}) {
      if(signal?.aborted||requestSignal?.aborted)return Promise.resolve({decision:'deny'});
      if(pending.size>=8)return Promise.resolve({decision:'deny'});
      let value;try{value=displayRequest(request);}catch(error){onRecord(messageId,{id:'unsupported-interaction:'+randomUUID(),kind:'status',label:'사용자 확인 미지원',detail:text(error.message,500),status:'error'});return Promise.resolve({decision:'deny'});}
      return new Promise(resolve=>{
        const id=randomUUID(),display={...value,id,runId,provider,messageId};
        const abort=()=>item.finish({decision:'deny'},'사용자 확인 취소','cancelled');
        const item={display,finish(result,label,status){if(!pending.delete(id))return;requestSignal?.removeEventListener('abort',abort);record(item,label,status);onChange();resolve(result);}};
        pending.set(id,item);requestSignal?.addEventListener('abort',abort,{once:true});
        if(signal?.aborted||requestSignal?.aborted){abort();return;}
        record(item,display.kind==='permission'?'도구 승인 대기':'사용자 답변 대기','running');onChange();
      });
    },
    answer(id,body={}) {
      const item=pending.get(id);
      if(!item||body.runId!==runId||signal?.aborted)throw synaviqueError('이미 종료되었거나 다른 실행의 확인 요청입니다.',409,'INTERACTION_EXPIRED');
      const {display}=item;
      if(body.decision==='deny'){item.finish({decision:'deny'},'사용자 응답: 거부','info');return;}
      if(display.kind==='permission'&&body.decision==='allow'){item.finish({decision:'allow'},'사용자 응답: 이번 호출 허용','info');return;}
      if(display.kind==='question'&&body.decision==='answer'){
        const answers=body.answers;
        if(!answers||typeof answers!=='object'||Array.isArray(answers)||Object.keys(answers).length!==display.questions.length)throw synaviqueError('모든 질문의 답변을 확인하세요.',400,'INVALID_INTERACTION_ANSWER');
        const clean=Object.create(null);
        for(const q of display.questions){const answer=Object.hasOwn(answers,q.id)?answers[q.id]:null;if(typeof answer!=='string'||!answer.trim()||answer.length>4000||answer.includes('\0')||q.allowFreeText===false&&!q.options.some(o=>o.label===answer))throw synaviqueError('질문 답변을 확인하세요.',400,'INVALID_INTERACTION_ANSWER');clean[q.id]=answer;}
        item.finish({decision:'answer',answers:clean},'사용자 답변 전달','info');return;
      }
      throw synaviqueError('확인 요청의 응답 방식을 확인하세요.',400,'INVALID_INTERACTION_ANSWER');
    },
  };
}
