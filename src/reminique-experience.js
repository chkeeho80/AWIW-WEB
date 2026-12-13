import { request } from './reminique-connections.js';

const kinds={image:['이미지','Image'],character:['캐릭터','Character'],music:['음악','Music'],audio:['소리','Audio'],
  video:['영상','Video'],canvas:['필름','Film'],motion:['모션','Motion'],edit:['편집','Edit'],voice:['음성','Voice']};

export function mountExperience({L,box,log,menu,options}){
  function add(parent,tag,text,cls){
    const el=document.createElement(tag);
    if(cls)el.className=cls;
    if(text)el.textContent=text;
    parent.append(el);
    return el;
  }
  function button(parent,text,click,cls){
    const el=add(parent,'button',text,cls);
    el.type='button';el.onclick=click;
    return el;
  }
  const panel=add(box,'section','','rmc-experience');
  let serial=0;
  function hide(){serial++;panel.hidden=true;panel.replaceChildren();}
  hide();
  const date=at=>new Date(at).toLocaleDateString(L('ko-KR','en-US'),{month:'short',day:'numeric'});
  function summary(row){
    if(row.pausedUntil>Date.now())return L(date(row.pausedUntil)+'까지 쉬는 중','Paused until '+date(row.pausedUntil));
    if(row.rating==='helpful')return L('도움이 됐어','Helpful');
    if(row.pausedUntil)return L('쉬는 기간이 끝났어','Pause ended');
    return L('함께 이야기했어','Discussed');
  }
  function receipt(row){
    const el=button(log,L(...row.technique)+' · '+summary(row),()=>open(row.id),'rmc-experience-link');
    el.dataset.proposal=row.id;
    el.title=L('제안 경험 보기','View proposal history');
  }
  async function open(id){
    menu(true);options.hidden=true;panel.hidden=false;
    const current=++serial;
    const header=add(panel,'div','','rmc-experience-head');
    button(header,L('‹ 이전','‹ Back'),()=>menu(true));
    const title=add(header,'h2',L('제안 경험','Proposal history'));
    title.tabIndex=-1;title.focus({preventScroll:true});
    const status=add(panel,'p',L('기억을 살펴보고 있어…','Looking back…'));
    status.setAttribute('role','status');
    let busy=false;
    async function update(body){
      if(busy)return;
      busy=true;
      try{
        await request(body);
        if(body.action==='clearExperience'||body.rating==='forget')for(const el of log.querySelectorAll('[data-proposal]')){
          if(body.id&&body.id!==el.dataset.proposal)continue;
          el.remove();
        }
        if(current===serial)await open(body.id);
      }catch{
        if(current===serial){
          status.textContent=L('기록이 달라졌거나 저장할 수 없어. 다시 확인해 줘.','Unable to update this entry. Check again.');
          button(status,L('새로고침','Refresh'),()=>open(id)).focus();
        }
      }finally{busy=false;}
    }
    try{
      const data=await request({action:'experience'});
      if(current!==serial)return;
      const toggle=button(header,data.recording?L('기록 켜짐','On'):L('기록 꺼짐','Off'),
        ()=>update({action:'experienceRecording',enabled:!data.recording,revision:data.revision}),'rmc-experience-toggle');
      toggle.setAttribute('role','switch');toggle.setAttribute('aria-checked',String(data.recording));
      toggle.setAttribute('aria-label',L('제안 경험 기록하고 참고하기','Record and use proposal history'));
      status.textContent=!data.enabled||!data.recording?L('지금은 제안 경험을 기록하거나 참고하지 않아.','Proposal history is inactive.'):
        !data.items.length?L('제안을 초안에 담아 그대로 이야기하면 여기에 남겨 둘게.','Add a proposal to your draft and discuss it unchanged to see it here.'):
        L('같은 기법을 서로 다른 두 연결에서 이야기하면 다음 제안에 참고해. 시간이 지나면 영향이 줄어들어.','After we discuss a technique across two different pairs it can guide future ideas. Its influence fades with time.');
      const byId=new Map(data.items.map(row=>[row.id,row]));
      for(const link of log.querySelectorAll('[data-proposal]')){
        const row=byId.get(link.dataset.proposal);
        if(row)link.textContent=L(...row.technique)+' · '+summary(row);
        else link.remove();
      }
      if(id&&byId.has(id))data.items.unshift(...data.items.splice(data.items.findIndex(row=>row.id===id),1));
      for(const row of data.items){
        const article=add(panel,'article');
        const top=add(article,'div',date(row.at)+'  ·  '+L(...kinds[row.kind]),'rmc-experience-meta');
        add(top,'span',summary(row));
        add(article,'h3',L(...row.technique));
        add(article,'div',row.name+'  ×  '+row.other,'rmc-experience-pair');
        const bar=add(article,'div','','rmc-experience-actions');
        const rate=rating=>update({action:'rateProposal',id:row.id,revision:row.revision,rating});
        const helpful=row.rating==='helpful',paused=row.pausedUntil>Date.now();
        const like=button(bar,L('도움 됐어','Helpful'),()=>rate(helpful?'discussed':'helpful'));
        like.setAttribute('aria-label',like.textContent);
        like.setAttribute('aria-pressed',String(helpful));
        button(bar,paused?L('다시 제안하기','Resume'):L('이 기법 7일 쉬기','Pause for 7 days'),()=>rate(paused?'resume':'pause'));
        button(bar,L('잊기','Forget'),()=>rate('forget'),'rmc-experience-forget');
      }
      add(panel,'p',L('이 기기에 최근 90일간 최대 90개를 남겨. 기법을 쉬면 같은 종류의 작품에만 적용돼.',
        'Up to 90 experiences from the last 90 days stay on this device. Pauses apply to the same medium only.'));
      if(data.any){
        const clear=button(panel,L('제안 경험 모두 지우기','Clear proposal history'),()=>{
          clear.hidden=true;
          const ask=add(panel,'div',L('숨겨진 기록까지 모두 지울까?','Clear all entries, including hidden ones?'),'rmc-experience-actions');
          button(ask,L('취소','Cancel'),()=>{ask.remove();clear.hidden=false;clear.focus();}).focus();
          button(ask,L('모두 지우기','Clear all'),()=>update({action:'clearExperience',revision:data.revision}),'rmc-experience-forget');
        },'rmc-experience-forget');
      }
      panel.scrollTop=0;
    }catch{
      if(current===serial){
        status.textContent=L('경험을 불러오지 못했어.','Could not read proposal history.');
        button(panel,L('다시 보기','Try again'),()=>open(id));
      }
    }
  }
  return {hide,open,receipt};
}
