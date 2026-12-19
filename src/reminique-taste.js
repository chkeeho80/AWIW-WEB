import { element as add, button } from '../ui/parts/element.ts';
export const words={
  spare:['여백이 많은 구도','Open space'],layered:['겹이 많은 구도','Layers'],
  softLight:['부드럽게 번지는 빛','Soft light'],hardLight:['또렷한 명암','Strong contrast'],
  muted:['차분한 색','Muted colors'],saturated:['선명한 색','Vivid colors'],
  lingering:['길게 머무는 장면','Long takes'],quick:['빠른 장면 전환','Quick cuts'],
  steady:['규칙적인 박자','Steady rhythm'],syncopated:['엇갈리는 박자','Offbeat accents'],
  intimate:['가까이 들리는 소리','Intimate sound'],spacious:['넓게 퍼지는 소리','Spacious sound'],
};
export const subjects={spare:['구도','Composition'],softLight:['빛','Light'],muted:['색','Color'],
  lingering:['호흡','Pacing'],steady:['리듬','Rhythm'],intimate:['울림','Sound']};

function orbit(parent,track,{label,date,L},select){
  const {points,options}=track;
  const view=add(parent,'div','','rmc-taste-orbit');
  const axes=add(view,'div','','rmc-taste-axes');
  for(const key of options)add(axes,'small',label(key));
  const plot=add(view,'div','','rmc-taste-plot');
  const nodes=points.map((p,i)=>[points.length===1?50:8+i*84/(points.length-1),
    (p.lean===options[0]?23:77)+4*Math.sin(i*2.5)]);
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 100 100');svg.setAttribute('preserveAspectRatio','none');
  svg.setAttribute('aria-hidden','true');
  const path=document.createElementNS(svg.namespaceURI,'path');
  let line='M'+nodes[0].join(' ');
  for(let i=1;i<nodes.length;i++){
    const [x,y]=nodes[i],[u,v]=nodes[i-1],h=(u+x)/2;
    line+=' C'+h+' '+v+' '+h+' '+y+' '+x+' '+y;
  }
  path.setAttribute('d',line);svg.append(path);plot.append(svg);
  function focus(index){
    markers.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===index)));
    select(points[index]);
  }
  const markers=points.map((p,i)=>{
    const b=button(plot,'',()=>focus(i),'rmc-taste-star');
    b.style.left=nodes[i][0]+'%';b.style.top=nodes[i][1]+'%';
    b.dataset.side=String(options.indexOf(p.lean));
    b.title=date(p.when)+' · '+label(p.lean);
    b.setAttribute('aria-label',L('선택 ','Choice ')+(i+1)+' · '+b.title);
    b.onkeydown=e=>{
      if(e.key!=='ArrowRight'&&e.key!=='ArrowLeft')return;
      e.preventDefault();
      const j=(i+(e.key==='ArrowRight'?1:-1)+points.length)%points.length;
      focus(j);markers[j].focus();
    };
    return b;
  });
  focus(points.length-1);
}

export function tastePanel({panel,cache,L,lang,art,entry,go,choose,run,change,cancel,message}){
  const {taste,items}=cache;
  const {enabled,tracks,judged,revision}=taste;
  const word=k=>L(...words[k]);
  const subject=t=>L(...subjects[t.options[0]]);
  const date=when=>new Date(when).toLocaleDateString(lang(),{year:'numeric',month:'short',day:'numeric'});
  const page=add(panel,'article','','rmc-taste');
  const row=add(page,'div');
  const status=add(page,'div');status.setAttribute('role','status');
  const actions=add(page,'div','','rmc-taste-actions');
  const see=item=>go(item.id);
  function track(index){
    row.replaceChildren();
    const t=tracks[index];
    if(tracks.length>1){
      const tabs=add(row,'div','','rmc-taste-tabs');
      tracks.forEach((v,i)=>{
        const tab=button(tabs,subject(v),()=>{track(i);row.querySelector('[aria-pressed=true]').focus();});
        tab.setAttribute('aria-pressed',String(i===index));
      });
    }
    const lead=t.current?L('요즘은 ‘'+word(t.current)+'’ 쪽이 좋아.','Lately I lean toward '+word(t.current).toLowerCase()+'.'):
      t.phase==='past'?L('한동안 이쪽은 생각해 볼 기회가 없었어.','It’s been a while since I explored this.'):
      t.phase==='mixed'?L('작품에 따라 마음이 달라져.','It depends on the piece.'):
      L('아직은 하나씩 알아가는 중이야.','I’m still finding out what I like.');
    add(row,'p',lead,'rmc-idea');
    if(t.previous&&t.current)add(row,'small',L('전에는 ‘'+word(t.previous)+'’ 쪽으로 마음이 기울었어.','Before, I preferred '+word(t.previous).toLowerCase()+'.'));
    const scene=add(row,'div'),evidence=add(row,'div','','rmc-taste-reason');
    evidence.setAttribute('aria-live','polite');
    orbit(scene,t,{label:word,date,L},p=>{
      const source=items.find(it=>it.id===p.id&&it.stamp===p.stamp);
      evidence.replaceChildren();
      entry(evidence,source,()=>see(source),date(p.when)+(p.revisited?L(' · 다시 보니',' · Revisited'):''));
      add(evidence,'small',word(p.lean),'rmc-trace');
      add(evidence,'p',p.reason);
    });
    if(t.points.length>1)add(scene,'small',L('왼쪽부터 시간순이야. 별을 눌러 봐.','Oldest on the left. Pick a star.'),'rmc-star-tip');
  }
  if(!enabled){
    add(row,'p',L('지금은 내 취향을 쌓거나 참고하지 않아. 켜면 전에 남긴 선택을 다시 볼 수 있어.',
      'I’m not recording or using my taste. Turn it on to revisit earlier choices.'));
  }else if(tracks.length)track(0);
  else{
    add(row,'p',L('난 어떤 표현에 끌릴까?','What will I be drawn to?'),'rmc-idea');
    add(row,'p',items.length&&judged.length===items.length?
      L('아직 마음이 기운 쪽은 없어. 다음 작품도 같이 볼까?','I haven’t chosen a direction yet. Shall we look at another work?'):
      L('작품을 감상하며 마음에 든 표현과 그 이유를 여기에 남길게.','I’ll keep the choices that speak to me here, along with the reasons.'));
  }
  async function send(body,done){
    row.replaceChildren();actions.replaceChildren();status.replaceChildren();panel.scrollTop=0;
    add(status,'div','','rmc-echo').setAttribute('aria-hidden','true');
    add(status,'p',L('살펴본 장면과 소리를 떠올리고 있어.','I’m revisiting what I saw and heard.'));
    button(status,L('멈추기','Stop'),cancel,'rmc-blue');
    const response=await run(body);
    if(!page.isConnected)return;
    status.replaceChildren();
    if(['compared','considered','cached'].includes(response.result))return done(response);
    add(status,'p',message(response.result)||message('failed'));
    button(status,L('취향으로 돌아가기','Back to taste'),()=>change(),'rmc-blue');
  }
  function pair(first){
    row.replaceChildren();actions.replaceChildren();panel.scrollTop=0;
    if(first)entry(row,first,()=>pair(),L('첫 번째 · 다시 고르기','First · Change'));
    add(row,'p',first?L('두 번째 작품을 골라 줘.','Pick the second piece.'):L('어떤 두 작품을 비교해 볼까?','Which two works should I compare?'),'rmc-idea');
    if(!first)add(row,'p',L('두 번째 작품을 고르면 바로 비교할게. 이 답은 취향에 더하지 않아.','I’ll compare when you pick the second piece. This answer won’t count as another choice.'));
    for(const item of items)if(first?.id!==item.id)entry(row,item,()=>{
      if(!first)return pair(item);
      void send({action:'compare',id:first.id,stamp:first.stamp,other:item.id,otherStamp:item.stamp},data=>{
        const set=add(row,'div','','rmc-taste-pair');
        [first,item].forEach((v,i)=>{
          const b=button(set,'',()=>see(v));art(b,v);
          add(b,'small',L(i?'두 번째':'첫 번째',i?'Second':'First'));
          add(b,'span',v.name);
          if(data.pick===(i?'second':'first'))b.classList.add('rmc-favored');
        });
        const title=data.pick==='undecided'?L('하나만 고르기 어려워.','I’m torn.'):
          data.pick==='first'?L('나라면 첫 번째.','I’d pick the first.'):L('나라면 두 번째.','I’d pick the second.');
        add(row,'p',title,'rmc-idea');add(row,'p',data.reason);
        button(actions,L('다른 두 작품 고르기','Compare another pair'),()=>pair(),'rmc-blue');
        button(actions,L('내 취향으로','My taste'),()=>change());
      });
    });
    button(actions,L('취소','Cancel'),()=>change());
  }
  if(items.length>=2)button(actions,L('두 작품 중에 고른다면?','Which would I choose?'),()=>pair(),'rmc-blue');
  if(items.length<2)button(actions,L('작품 고르기','Choose a work'),choose,'rmc-blue');
  const pending=items.filter(item=>!judged.includes(item.id));
  if(enabled&&pending.length){
    const old=add(actions,'details');
    add(old,'summary',L('지난 감상에서 골라 보기','Revisit earlier impressions'));
    add(old,'p',L('하나를 고르면 저장한 감상을 읽고 어떤 표현이 끌리는지 생각해 볼게.','Pick a work and I’ll consider the details I already observed.'));
    for(const item of pending)entry(old,item,()=>void send({action:'consider',id:item.id,stamp:item.stamp},()=>change()),date(item.stamp));
  }
  const about=add(actions,'details','','rmc-about-dream');
  add(about,'summary',L('취향이 생기는 과정','How my taste takes shape'));
  add(about,'p',L('내가 이유를 댄 선택만 모아. 같은 작품을 다시 생각하면 새 판단으로 바꾸고, 너의 취향에는 보태지 않아.',
    'Only my own reasoned choices count. A new judgment replaces the old one. These never define your taste.'));
  add(about,'p',L('주제별 최근 일곱 작품 중 적어도 세 작품에서 같은 쪽으로 마음이 기울고, 최근 선택도 뒷받침할 때 대화와 꿈에 참고해. 90일 넘게 새 선택이 없으면 쉬어 가.',
    'I look at up to seven recent works per theme. It takes three consistent choices and recent support to inform a discussion or dream. After 90 quiet days I set it aside.'));
  const forget=button(about,L('취향 기록 지우기','Clear my taste'),()=>{
    forget.hidden=true;
    const confirm=add(about,'section');
    add(confirm,'p',L('내 선택과 이유, 거기서 생긴 질문과 생각을 지울까? 작품과 감상, 꿈은 남아.','Clear my choices, reasons and the questions they inspired? Works, impressions and dreams stay.'));
    button(confirm,L('지우기','Clear'),()=>change({action:'clearTaste',revision}));
    button(confirm,L('취소','Cancel'),()=>{confirm.remove();forget.hidden=false;forget.focus();}).focus();
  });
}
