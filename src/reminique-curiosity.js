import { element as add, button } from '../ui/parts/element.ts';

export function curiosityPanel({panel,cache,L,lang,art,go,choose,change,run,cancel,message,view}){
  const {questions}=cache;
  const page=add(panel,'article','','rmc-wonder');
  const item=p=>cache.items.find(i=>i.id===p.id&&i.stamp===p.stamp);
  const date=p=>new Date(p.when).toLocaleDateString(lang(),{month:'short',day:'numeric'});
  if(!questions.length){
    add(page,'p',L('어떤 작품이 내 생각을 바꿀까?','Which work will change my mind?'),'rmc-idea');
    add(page,'p',L('내 취향도 아닌데 끌리는 작품이 나오면 여기서 그 이유를 생각해 볼게.','When a work draws me in although it is not my taste, I’ll wonder why here.'));
    button(page,L('작품 고르기','Choose a work'),choose,'rmc-blue');
    return;
  }
  const body=add(page,'div');
  const status=add(page,'div');status.setAttribute('role','status');
  function render(t,focus=false){
    body.replaceChildren();status.replaceChildren();panel.scrollTop=0;
    const {start,exception,strong,later,question,thought,outlook}=t;
    const context=exception?strong?L('두 번째는 내 취향도 아닌데 마음이 갔어.','The second is not my taste, yet it drew me in.'):
      L('서로 달라 보이는 두 작품에 마음이 갔어.','Two works unlike each other drew me in.'):
      L('이 작품에 마음이 갔어.','I was drawn to this work.');
    const line=exception?L('이 둘에서 난 뭘 본 걸까?','What did I see in these two?'):
      L('이 작품에서 왜 그게 좋았을까?','What did I like about this piece?');
    add(body,'p',question||line,'rmc-idea');
    if(!thought)add(body,'small',context);
    const sources=add(body,'div','','rmc-wonder-sources');
    function source(p,caption){
      if(sources.childElementCount){
        const link=add(sources,'i','','rmc-wonder-arc');
        link.setAttribute('aria-hidden','true');
      }
      const work=item(p),b=button(sources,'',()=>go(work.id));
      b.title=work.name;
      art(b,work);add(b,'small',caption+' · '+date(p));add(b,'span',work.name);
    }
    source(start,L('처음','First'));
    if(exception)source(exception,L('반전','Surprise'));
    if(later)source(later,L('다시','Later'));
    const request={thread:t.id,version:t.version};
    async function ask(action,reply){
      const scroll=panel.scrollTop;
      body.hidden=true;panel.scrollTop=0;status.replaceChildren();
      add(status,'div','','rmc-echo').setAttribute('aria-hidden','true');
      add(status,'p',reply?L('네 얘기를 곱씹고 있어.','Thinking about what you said.'):
        L('그때 눈길이 간 이유를 생각하고 있어.','Thinking about what drew me in.'));
      button(status,L('멈추기','Stop'),cancel,'rmc-blue').focus();
      const data=await run({action,...request,...(reply?{reply}:{})});
      if(!page.isConnected)return;
      status.replaceChildren();
      if(['pondered','cached'].includes(data.result))return change(undefined,t.id);
      body.hidden=false;panel.scrollTop=scroll;
      if(data.result==='answered'){
        answer.replaceChildren();
        add(answer,'p',data.answer);input.value='';input.oninput();
        answer.scrollIntoView({block:'nearest'});input.focus({preventScroll:true});return;
      }
      add(status,'p',message(data.result)||message('failed'));
      button(status,L('다시 열기','Refresh'),()=>change(undefined,t.id),'rmc-blue').focus();
    }
    if(thought){
      add(body,'small',outlook==='clue'?L('단서가 보였어','A possible clue'):L('아직 궁금해','Still wondering'),'rmc-trace');
      add(body,'p',thought);
    }else if(!question||later){
      button(body,question?L('새 단서로 다시 생각해 봐','Consider the new detail'):L('뭐가 궁금해?','What are you curious about?'),()=>void ask('ponder'),'rmc-blue');
    }else add(body,'p',L('다른 작품에서 단서를 찾으면 이 질문을 다시 꺼내 볼게.','I’ll revisit this question when I find another work to compare.'));
    const evidence=add(body,'details');
    add(evidence,'summary',L('왜 끌렸는지 보기','What drew me in'));
    if(thought)add(evidence,'p',context);
    for(const p of [start,exception,later].filter(Boolean)){
      add(evidence,'small',item(p).name);
      add(evidence,'p',p.reason);
    }
    let answer,input;
    if(question){
      const talk=add(body,'details');
      add(talk,'summary',L('내 생각 들려주기','Share my thoughts'));
      add(talk,'p',L('이 컴퓨터에서만 대화해. 네 말은 저장하거나 취향에 더하지 않아.','This stays local. I won’t save your comment or count it as a preference.'));
      answer=add(talk,'div');answer.setAttribute('role','status');
      input=add(talk,'input');input.maxLength=420;
      input.placeholder=L('내 생각에는…','I think…');input.setAttribute('aria-label',L('내 생각','My thoughts'));
      const send=button(talk,L('들려주기','Share'),()=>{if(input.value.trim())void ask('wonderReply',input.value.trim());},'rmc-blue');
      send.disabled=true;input.oninput=()=>{send.disabled=!input.value.trim();};
      input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();send.click();}};
    }
    const about=add(body,'details');
    add(about,'summary',L('질문이 이어지는 방식','How I follow a question'));
    add(about,'p',L('자동 감상이 켜져 있으면 한가할 때 한 가지씩 생각해. 취향도 아닌데 끌린 작품이 나오면 새로 궁금해하고, 다음에 본 작품에서 단서를 찾아 봐.',
      'With automatic impressions on, I explore one question at a time while idle. A work that draws me in although it is not my taste starts a new one, and I look for a clue in the next work I see.'));
    const forget=button(about,L('이 질문 잊기','Forget this question'),()=>{
      forget.hidden=true;
      const confirm=add(about,'div');
      add(confirm,'p',L('질문과 그 뒤의 생각만 잊을까? 작품과 감상은 남아.','Forget this question and my thoughts about it? Works and impressions will stay.'));
      button(confirm,L('잊기','Forget'),()=>change({action:'forgetWonder',...request},'wonder'));
      button(confirm,L('취소','Cancel'),()=>{confirm.remove();forget.hidden=false;forget.focus();}).focus();
    });
    if(questions.length>1){
      const more=add(body,'details');
      add(more,'summary',L('다른 질문','Other questions'));
      for(const other of questions)if(other!==t)button(more,other.question||L('아직 말로 못 한 질문','A question I have no words for yet'),()=>render(other,true),'rmc-moment');
    }
    if(focus)sources.querySelector('button').focus({preventScroll:true});
  }
  render(questions.find(t=>t.id===view)||questions[0]);
}
