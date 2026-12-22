import { stepLabel } from '../../../shared/reminique-work-steps.js';
import { activityLabel } from '../../../shared/reminique-work-activity.js';
import { getLocale, koEn as L } from '../../../shared/i18n.js';

const icon='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M5 17C5 9 19 15 19 7M5 17C5 9 8 6 12 6"/><circle cx="5" cy="18" r="2"/><circle cx="19" cy="6" r="2"/><circle cx="12" cy="6" r="1" fill="currentColor"/></svg>';
const kindName=kind=>({
  canvas:L('필름','Film'),edit:L('영상 편집','Video edit'),image:L('이미지','Image'),video:L('영상','Video'),
  character:L('캐릭터','Character'),motion:L('모션','Motion'),music:L('음악','Music'),voice:L('음성','Voice'),
})[kind];
const titleOf=work=>work.title||L('제목 없는 작품','Untitled');
function progress(work){
  if(work.cards!=null)return L('완료 결과가 있는 카드 '+work.done+' / '+work.cards,'Cards with completed results '+work.done+' / '+work.cards);
  if(work.clips!=null)return L('클립 '+work.clips+'개 · 타임라인 '+work.timeline+'개',work.clips+' clips · '+work.timeline+' timeline entries');
  if(work.references!=null)return L('참조 이미지 '+work.references+'개',work.references+' reference images');
  if(work.jobs!=null)return L('연결된 생성 작업 '+work.jobs+'건',work.jobs+' linked generation jobs');
  return '';
}

export function handoffReceipt(context,esc){
  const info=context?.workMemory;
  if(!info)return '';
  const sent=['submitted','returned'].includes(context.deliveryState);
  const text={
    saved:L('작품 기억에 기록했어요','Saved to work memory'),
    full:L('기억 공간이 가득 차서 기록하지 못했어요','Work memory is full. This choice was not saved.'),
    empty:L('참고할 작품 기록이 없어요','No matching work records'),
    missing:L('작품을 찾지 못해 참고하지 않았어요','Work unavailable. Skipped.'),
    paused:L('작품 기억이 멈춰 있어요','Work memory paused'),
    unavailable:L('작품 기록을 확인하지 못했어요','Could not check work memory'),
    included:sent?(info.count?L('작품 기록 '+info.count+'개 전달',info.count+' work records sent'):L('저장된 작업 수량 전달','Work counts sent')):L('작품 기록 전달 미확인','Delivery unconfirmed'),
  }[info.state];
  return text?'<small class="syt-remembered">'+icon+esc(text)+'</small>':'';
}

export function createWorkChoice({root,trigger,request,room,auto,ensure,openRoom,hasDraft,esc,fail}){
  let link=null,active=true,dialog=null,epoch=0,busy=false,loading=false;
  const ask=(action,extra={},roomId=room()||null)=>request('/work-memory',{method:'POST',body:{action,roomId,...extra}});
  function paint(running=busy){
    busy=running;
    const on=link?.enabled&&active&&auto();
    const name=link?.enabled?(on&&link.work?titleOf(link.work):L('작품 기억 멈춤','Work paused')):L('작품 이어가기','Continue work');
    trigger.disabled=busy||loading;
    trigger.toggleAttribute('data-linked',!!on&&!!link.work);
    trigger.innerHTML=icon+'<span>'+esc(name)+'</span>';
    trigger.title=name;
  }
  function reset(){
    epoch++;link=null;active=true;loading=false;
    dialog?.close();dialog?.remove();dialog=null;
  }
  async function load(){
    if(!room())return;
    const id=room(),version=++epoch;
    loading=true;paint();
    try{
      const data=await ask('status');
      if(version===epoch&&room()===id){link=data.link;active=data.active!==false;}
    }catch(error){if(version===epoch){link=null;fail(error);}}
    finally{if(version===epoch){loading=false;paint();}}
  }
  async function open(){
    if(dialog||trigger.disabled)return;
    const box=dialog=document.createElement('dialog');
    box.className='sy-memory sy-work';
    box.setAttribute('aria-labelledby','syw-title');
    box.innerHTML=`<div class="sym-head"><h2 id="syw-title">${icon}${L('작품 이어가기','Continue work')}</h2>
      <button type="button" data-close aria-label="${L('닫기','Close')}">×</button></div>
      <div class="sym-body"><div class="syw-stage"></div><p class="syw-alert" role="status"></p></div>
      <div class="sym-actions" hidden></div>`;
    const $=s=>box.querySelector(s),stage=$('.syw-stage'),actions=$('.sym-actions'),alert=$('.syw-alert');
    let items=[],selected=null,saving=false,filter='',version=0;
    const alive=()=>dialog===box&&box.open;
    const label=type=>stepLabel(type,L)??L('결정','Decision');
    const waiting=L('작품을 확인하고 있어요…','Checking saved work…');
    const paused=L('기록과 자동 참고, 레미니크 대화 기억이 모두 켜져 있어야 이어갈 수 있어요.','Enable recording, automatic references and conversation memory to continue.');
    const details=w=>[kindName(w.kind),w.at?new Date(w.at).toLocaleString(getLocale(),{dateStyle:'medium',timeStyle:'short'}):'',w.key.slice(0,6)].filter(Boolean).join(' · ');
    function list(){
      selected=null;actions.hidden=true;alert.textContent='';
      stage.innerHTML=`<p>${L('이 대화에서 이어갈 작품을 골라 주세요.','Choose a saved work for this conversation.')}</p>
        <input class="syw-search" type="search" aria-label="${L('작품 검색','Search works')}" placeholder="${L('작품명이나 종류로 검색','Search by name or type')}">
        <div class="syw-list"></div>`;
      const search=$('.syw-search'),results=$('.syw-list');
      const show=()=>{
        filter=search.value;
        const query=filter.trim().toLocaleLowerCase();
        results.innerHTML=items.map((w,i)=>(titleOf(w)+' '+details(w)).toLocaleLowerCase().includes(query)?
          `<button type="button" data-item="${i}"><strong>${esc(titleOf(w))}</strong><small>${esc(details(w))}</small></button>`:'').join('');
        if(!results.childElementCount)results.textContent=items.length?L('검색 결과가 없어요.','No matching works.'):L('작품을 먼저 저장하면 여기에 표시돼요.','Save a work to see it here.');
      };
      search.value=filter;search.oninput=show;show();search.focus();
    }
    async function preview(w){
      const n=++version;
      stage.replaceChildren();actions.hidden=true;alert.textContent=waiting;
      const data=w?await ask('preview',{key:w.key}):null;
      if(!alive()||n!==version)return;
      if(data)link=data.link;
      selected=data?.work;
      alert.textContent='';
      const enabled=link?.enabled,active=auto()&&data?.active;
      const rows=data?.rows||[];
      const changes=(data?.activity||[]).map(item=>
        `<div data-type="activity"><b>${L('변경','Edit')}</b><span>${esc(activityLabel(item,L))}</span></div>`).join('');
      const back=link?'':`<button type="button" data-back>‹ ${L('작품 목록','All works')}</button>`;
      stage.innerHTML=back+(selected?`
        <header><small>${esc(details(selected))}</small><h3>${esc(titleOf(selected))}</h3><small>${esc(progress(selected))}</small></header>
        <div class="syw-track">${changes+rows.map(row=>`<div data-type="${row.type}"><b>${label(row.type)}</b><span>${esc(row.text)}</span></div>`).join('')||
         (active?L('아직 기록이 없어요. 연결한 뒤 “엔딩 음악은 빼자”처럼 정한 내용을 말해 보세요.','No decisions yet. Once connected, try “We decided to remove the ending music.”'):'')}</div>
        <p class="syw-note">${active?L('관련 요청 때 이 방의 AI에 작품의 결정과 작업 수량을 보내요. 작업을 이어가거나 변경 내역을 물으면 저장된 변경도 오래된 순으로 요약해 보내요. 요약에는 파일명과 초안 원문이 들어가지 않아요. 비슷한 문제에는 다른 작품에서 도움이 됐던 방법 하나와 이번에 피할 방법을 원문 없이 보낼 수 있어요. 제안 직후 알려 준 실패는 이 작품에만 기억해요. 모든 작품에서 빼 달라고 하면 전체에 적용해요.',
          'Relevant requests share decisions and counts with this chat’s AI. Resuming work or asking about edits also shares a summary of saved changes, oldest first, without filenames or draft text. For similar problems this can include one technique that helped across works and methods to avoid, without quotes. Feedback on the last suggestion stays with this work unless you explicitly rule it out for all works.'):paused}</p>`:
        `<p>${L('연결했던 작품이 없거나 읽을 수 없어요.','The linked work is missing or unavailable.')}</p>`)+
        `<small>${L('다른 작품은 새 방에서 연결해 주세요. 연결을 끊어도 저장된 기억과 이미 보낸 대화는 남아요.','Start a new conversation for a different work. Disconnecting keeps saved memories and earlier messages.')}</small>`;
      actions.hidden=false;
      actions.innerHTML=enabled?
        `<button type="button" data-off>${L('연결 끊기','Disconnect')}</button>
         <button type="button" data-apply data-new ${!active||!selected||hasDraft()?'disabled':''}>${L('새 방에서 잇기','Continue in new chat')}</button>`:
        `<button type="button" data-apply ${!active||!selected?'disabled':''}>${L('이 방에 연결','Connect to chat')}</button>`;
      if(enabled&&hasDraft())alert.textContent=L('입력 중인 글이나 첨부를 먼저 확인해 주세요.','Finish your draft before starting a new chat.');
      $('.sym-body').scrollTop=0;$('.sym-head button').focus();
    }
    async function act(button){
      if(!button||saving)return;
      if(button.hasAttribute('data-close'))return box.close();
      if(button.hasAttribute('data-back'))return list();
      if(button.hasAttribute('data-item'))return preview(items[Number(button.dataset.item)]);
      if(!button.matches('[data-apply],[data-off]'))return;
      const fresh=button.hasAttribute('data-new'),disconnect=button.hasAttribute('data-off');
      if(fresh&&hasDraft())return;
      saving=true;box.inert=true;
      try{
        const id=fresh?(await request('/rooms',{method:'POST',body:{}})).room.id:await ensure();
        if(!alive()||!id)return;
        const data=await ask(disconnect?'disconnect':'connect',{key:link?.key??selected.key,token:fresh?null:link?.token??null},id);
        if(!alive())return;
        if(fresh){box.close();await openRoom(id);return;}
        link=data.link;active=data.active!==false;paint();box.close();
      }finally{saving=false;box.inert=false;}
    }
    function failed(error){
      if(!alive())return;
      alert.textContent=error.message||L('닫고 다시 열어 주세요.','Close and reopen to try again.');
    }
    box.addEventListener('click',e=>void act(e.target.closest('button')).catch(failed));
    box.addEventListener('cancel',e=>{if(saving)e.preventDefault();});
    box.addEventListener('close',()=>{box.remove();if(dialog===box)dialog=null;});
    root.append(box);box.showModal();alert.textContent=waiting;
    try{
      const data=await ask('list');
      if(!alive())return;
      link=data.link;active=data.active!==false;paint();
      if(link)await preview(link.work);
      else{items=data.works;list();}
    }catch(error){failed(error);}
  }
  return {open,reset,load,paint,token:()=>link?.enabled&&active&&auto()?link.token:null};
}
