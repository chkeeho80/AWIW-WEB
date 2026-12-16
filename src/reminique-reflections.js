// Lives inside the dream journal. Reading an entry never starts an AI job.
export function mountReflections({panel,L,lang,post,add,button,clearPanel,readDream,openImpressions,wake}){
  let request,interrupt;
  function stop(){
    interrupt=null;
    request?.abort();request=null;
  }
  const photo=id=>'/api/gallery/images/'+encodeURIComponent(id)+'/thumbnail';
  function show(dream,back){
    clearPanel();
    const task=request=new AbortController();
    const here=()=>request===task&&!task.signal.aborted;
    panel.scrollTop=0;
    const head=add(panel,'div','','rmc-dream-head rmc-review-head');
    const exit=button(head,L('‹ 꿈 일지','‹ Journal'),back);
    add(head,'h2',L('다시 보니','Looking back'));
    exit.focus({preventScroll:true});
    const page=add(panel,'article','','rmc-revisit');
    const note=(text,cls='')=>add(page,'p',text,cls);
    const fail=()=>{if(here()){
      page.replaceChildren();
      note(L('이 꿈이나 감상이 달라졌어. 일지에서 다시 확인해 줘.','The dream or impression changed. Reopen the journal.'));
      button(page,L('일지로','Journal'),back,'rmc-blue');
    }};
    function tile(parent,item,open,detail){
      const line=button(parent,'',open,'rmc-look');
      if(item.kind==='audio')add(line,'i','♫','rmc-revisit-audio');
      else {const img=add(line,'img');img.src=photo(item.id);img.alt='';img.loading='lazy';}
      const text=add(line,'span');
      add(text,'strong',item.name);add(text,'small',detail);
    }
    function evidence(item){
      const {scene,timeline,sound}=item.content;
      const group=add(page,'details');
      add(group,'summary',L('그때 살펴본 부분','What I observed'));
      for(const text of new Set([scene,...(timeline||[]).map(f=>f.scene),sound].filter(Boolean)))add(group,'div',text);
      if(item.sample.silent)add(group,'div',L('들어본 구간은 거의 무음이었어.','The sampled excerpt was almost silent.'));
    }
    function title(item,connected){
      const banner=add(page,'div','','rmc-return-title');
      if(item.kind==='audio')add(banner,'i','♫','rmc-revisit-audio');
      else {const img=add(banner,'img');img.src=photo(item.id);img.alt='';}
      const text=add(banner,'div');add(text,'strong',item.name);
      add(text,'small',connected?L('필름 카드에 연결된 결과','Linked film result'):L('네가 고른 비교 작품','Your comparison'));
    }
    function section(name,value,cls=''){
      const row=add(page,'section');
      add(row,'small',name);add(row,'p',value,cls);
    }
    function display(item,reflection){
      page.replaceChildren();panel.scrollTop=0;
      title(item,reflection.connected);
      section(L('처음에 내가 한 제안','My first idea'),dream.idea);
      evidence(item);
      section(L('지금은 이렇게 생각해','What I think now'),reflection.opinion,'rmc-idea');
      section(L('다음에 해 보고 싶은 것','What I would try next'),reflection.next,'rmc-question');
      const info=add(page,'small',L('이 결과를 다시 이야기할 때 참고할게. 네 취향으로 기억하진 않아.','I’ll revisit this when discussing this result. It won’t count as your preference.'));
      info.className='rmc-review-help';
      const remove=button(page,L('돌아본 생각 잊기','Forget reflection'),()=>{
        remove.hidden=true;
        const confirm=add(page,'div');
        add(confirm,'p',L('이 생각만 잊을까? 꿈과 작품 감상, 원본은 남아.','Forget only this reflection? Keep the dream, impression and original.'));
        button(confirm,L('잊기','Forget'),async()=>{
          try{await post({action:'unreflect',id:dream.id,when:reflection.when},task.signal);if(here())back();}catch{fail();}
        });
        button(confirm,L('취소','Cancel'),()=>{confirm.remove();remove.hidden=false;remove.focus();}).focus();
      });
    }
    async function compare(item,link){
      interrupt=back;
      page.replaceChildren();panel.scrollTop=0;
      const orbit=add(page,'div','','rmc-echo');
      orbit.setAttribute('aria-hidden','true');wake();
      note(L('그때 했던 내 제안을 다시 생각해 볼게.','I’m reconsidering my earlier idea.'),'rmc-idea').setAttribute('role','status');
      note(L('살펴본 부분과 제안을 이 컴퓨터에서 비교하고 있어.','Comparing my idea with the sampled details on this computer.'));
      button(page,L('멈추기','Stop'),back,'rmc-blue');
      try{
        const {result}=await post({action:'reflect',language:lang(),id:dream.id,
          asset:item.id,stamp:item.stamp,...(link?{link}:{})},task.signal);
        if(!here())return;
        if(result==='changed')return fail();
        if(result!=='reflected'){
          page.replaceChildren();
          note(result==='unavailable'?L('로컬 AI를 준비하면 같이 돌아볼 수 있어.','Prepare local AI to reflect on this.'):
            result==='busy'?L('다른 작업이 끝나면 다시 보자.','Let’s try after the other task finishes.'):
            result==='paused'?L('기억 기록과 자동 참고, 대화 기억을 확인해 줘.','Check recording, automatic references and chat memory.'):
            result==='stopped'?L('잠깐 멈췄어.','I stopped.'):L('이번에는 생각을 정리하지 못했어.','I couldn’t finish this time.'));
          button(page,L('다시 시도','Try again'),()=>compare(item,link),'rmc-blue');return;
        }
        const current=await readDream(dream.id,task.signal);
        if(!here())return;
        if(current?.reflection?.stamp!==item.stamp||current.reflection.asset!==item.id)return fail();
        display(item,current.reflection);
      }catch{fail();}finally{if(here())interrupt=null;}
    }
    async function load(){
      const progress=note(L('감상을 찾고 있어…','Finding impressions…'));
      try{
        const r=await fetch('/api/reminique/impressions',{method:'POST',cache:'no-store',signal:task.signal,
          headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:JSON.stringify({action:'read'})});
        if(!r.ok)throw new Error();
        const {items,enabled}=await r.json();
        const current=await readDream(dream.id,task.signal);
        if(!here())return;
        if(!current||!enabled)return fail();
        progress.remove();
        const {outcome,reflection}=current;
        if(reflection){
          const selected=items.find(i=>i.id===reflection.asset&&i.stamp===reflection.stamp);
          if(!selected)return fail();
          display(selected,reflection);return;
        }
        section(L('처음에 내가 한 제안','My first idea'),dream.idea);
        const choices=items.filter(i=>!current.sources.some(s=>s.assetId===i.id));
        if(!choices.length){
          note(L('결과를 먼저 감상하고 여기서 다시 만나자. 이 꿈의 재료로 쓴 작품은 뺐어.','Observe a result first. The original sources of this dream are excluded.'));
          button(page,L('작품 감상 열기','Open impressions'),openImpressions,'rmc-blue');return;
        }
        const list=add(page,'div');
        const choose=item=>{
          const link=outcome?.asset===item.id&&outcome.stamp===item.stamp?outcome.link:'';
          page.replaceChildren();panel.scrollTop=0;
          title(item,!!link);section(L('처음에 내가 한 제안','My first idea'),dream.idea);
          evidence(item);
          note(L('이 감상과 제안을 비교해서 내 생각을 꿈 일지에 남길게.','I’ll compare this impression with my idea and save my thoughts here.'));
          button(page,L('함께 돌아보기','Reflect together'),()=>compare(item,link),'rmc-blue').focus({preventScroll:true});
          button(page,L('다시 고르기','Choose again'),()=>show(dream,back));
        };
        add(list,'p',L('어떤 결과와 함께 돌아볼까?','Which result should we revisit?'),'rmc-idea');
        const linked=choices.find(i=>i.id===outcome?.asset&&i.stamp===outcome.stamp);
        if(linked)tile(list,linked,()=>choose(linked),L('필름 카드에 연결된 결과','Linked film result'));
        for(const item of choices)if(item!==linked)tile(list,item,()=>choose(item),new Date(item.stamp).toLocaleDateString(lang()));
        button(page,L('다른 작품 감상하기','Observe another work'),openImpressions,'rmc-blue');
      }catch{fail();}
    }
    void load();
  }
  return {show,stop,interrupt:()=>interrupt?.()};
}
