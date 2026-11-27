import {getLocale} from './i18n.js';

// Works: one library of everything made in Director — Canvas boards, films, AI influencer
// shorts, music videos and radio dramas. Making happens on the Canvas; this page finds a work
// and opens it in the workspace that owns it.
const t=(ko,en)=>getLocale()==='ko'?ko:en;
const KINDS=[
  ['canvas',['캔버스','Canvas']],['film',['영화','Film']],['influencer',['AI 인플루언서','AI influencer']],
  ['mv',['뮤직비디오','Music video']],['radio',['라디오 드라마','Radio drama']],
];
const PRESET={drama:['드라마','Drama'],shorts:['쇼츠','Shorts'],mv:['뮤직비디오','Music video'],film:['영화','Film']};
const assetThumb=id=>'/api/gallery/images/'+encodeURIComponent(id)+'/thumbnail';
async function get(path,signal){
  const response=await fetch(path,{signal});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw Error(data.error?.message||String(response.status));
  return data.data??data;
}
function composerItems(data){
  const state=data.state||{},gone=new Set(state.tombstones||[]);
  return (state.items||[]).filter(item=>!item.deletedAt&&!gone.has(item.id));
}

// Each source becomes {id, kind, title, sub, updated, cover, finished, open()}.
const SOURCES={
  async canvas(signal){
    const data=await get('/api/canvas/boards',signal);
    return (data.items||[]).map(b=>({id:b.id,kind:'canvas',title:b.name||t('이름 없는 캔버스','Untitled canvas'),
      sub:[b.preset&&PRESET[b.preset]?t(...PRESET[b.preset]):'',t('카드 '+b.cards,b.cards+' cards')].filter(Boolean).join(' · '),
      updated:b.updatedAt,finished:Boolean(b.film),
      cover:b.cover&&b.environmentId?'/api/comfy/environments/'+encodeURIComponent(b.environmentId)+'/output?'+new URLSearchParams({promptId:b.cover.promptId,index:String(b.cover.index)}):'',
      open(){try{localStorage.setItem('awiw.director.canvas.v1',b.id);}catch{}location.hash='#director/canvas';}}));
  },
  async film(signal){
    const [works,projects]=await Promise.all([get('/api/film/works',signal).catch(()=>({items:[]})),get('/api/director/projects',signal).catch(()=>({items:[]}))]);
    const composed=(works.items||[]).map(w=>({id:w.id,kind:'film',title:w.name||t('이름 없는 영화','Untitled film'),sub:[w.logline,w.scenes?t('장면 '+w.scenes,w.scenes+' scenes'):''].filter(Boolean).join(' · '),
      updated:w.updatedAt,finished:false,cover:'',open(){try{localStorage.setItem('awiw.composer.film.v1',w.id);}catch{}location.hash='#director/film';}}));
    const directed=(projects.items||[]).filter(p=>!p.deletedAt).map(p=>{
      const film=(p.execution?.exports||[]).filter(x=>x.status==='complete'&&x.saveStatus==='saved'&&!x.deletedAt&&x.assetId).at(-1);
      return {id:p.id,kind:'film',title:p.name||t('이름 없는 영화','Untitled film'),sub:t('AI 디렉터 프로젝트','AI Director project'),updated:p.updatedAt||p.savedAt,
        finished:Boolean(film),cover:film?assetThumb(film.assetId):'',open(){location.hash='#director/film?project='+encodeURIComponent(p.id);}};
    });
    return [...composed,...directed];
  },
  async influencer(signal){
    return composerItems(await get('/api/composer/works/ai-influencer',signal)).map(w=>{
      const snap=w.snapshot||{},result=snap.influencerAssembly?.assetId||snap.resultAssetId;
      return {id:w.id,kind:'influencer',title:w.title||t('이름 없는 작업','Untitled work'),sub:'',updated:w.updatedAt,finished:Boolean(result),
        cover:snap.thumbnailAssetId?assetThumb(snap.thumbnailAssetId):result?assetThumb(result):'',open(){location.hash='#director/ai-influencer?work='+encodeURIComponent(w.id);}};
    });
  },
  async mv(signal){
    const data=await get('/api/music-video/works',signal);
    return (data.items||[]).map(w=>({id:w.id,kind:'mv',title:w.name||t('이름 없는 뮤직비디오','Untitled music video'),sub:w.source?.name||'',updated:w.updatedAt,
      finished:Boolean(w.preview?.assetId),cover:w.preview?.assetId?assetThumb(w.preview.assetId):'',
      open(){let saved={};try{saved=JSON.parse(localStorage.getItem('awiw.composer.music-video.v1')||'{}')||{};}catch{}
        const openIds=[...new Set([...(saved.openIds||[]),w.id])];try{localStorage.setItem('awiw.composer.music-video.v1',JSON.stringify({...saved,openIds,activeId:w.id}));}catch{}
        location.hash='#director/music-video';}}));
  },
  async radio(signal){
    return composerItems(await get('/api/composer/works/radio',signal)).map(w=>({id:w.id,kind:'radio',title:w.title||t('이름 없는 라디오 드라마','Untitled radio drama'),
      sub:t('대사 '+(w.snapshot?.draft?.lines?.length||0)+'줄',(w.snapshot?.draft?.lines?.length||0)+' lines'),updated:w.updatedAt,finished:false,cover:'',
      open(){location.hash='#director/radio?work='+encodeURIComponent(w.id);}}));
  },
};

export function createDirectorWorks({escapeHtml:e}){
  let host,life,works=[],failed=[],kind='all',query='',finishedOnly=false,loading=true;
  const label=k=>t(...(KINDS.find(([id])=>id===k)?.[1]||['','']));
  function visible(){
    const words=query.trim().toLowerCase();
    return works.filter(w=>(kind==='all'||w.kind===kind)&&(!finishedOnly||w.finished)&&(!words||w.title.toLowerCase().includes(words)))
      .sort((a,b)=>String(b.updated||'').localeCompare(String(a.updated||'')));
  }
  function card(w){
    const date=w.updated?new Date(w.updated).toLocaleDateString(getLocale()):'';
    return '<button type="button" class="dw-card" data-open="'+e(w.kind+':'+w.id)+'"><span class="dw-cover'+(w.cover?'':' is-empty')+'" data-kind="'+w.kind+'">'+
      (w.cover?'<img loading="lazy" alt="" src="'+e(w.cover)+'"><span class="dw-fallback">'+e(t('미리보기 없음','No preview'))+'</span>':'<span>'+e(label(w.kind))+'</span>')+
      '<span class="dw-kind">'+e(label(w.kind))+'</span>'+(w.finished?'<span class="dw-done">'+e(t('완성본 있음','Finished'))+'</span>':'')+'</span>'+
      '<span class="dw-meta"><strong>'+e(w.title)+'</strong><span>'+e([w.sub,date].filter(Boolean).join(' · '))+'</span></span></button>';
  }
  function paint(){
    if(!host)return;
    const rows=visible(),count=k=>works.filter(w=>k==='all'||w.kind===k).length;
    host.innerHTML='<div class="dw"><div class="dw-head"><p>'+e(t('디렉터에서 만든 작품을 한곳에서 찾아요. 만들기와 편집은 캔버스에서, 열면 원래 작업 화면으로 이어져요.','Everything made in Director, in one place. Make and edit on the Canvas; opening a work takes you to its workspace.'))+'</p>'+
      '<a class="button is-primary" href="#director/canvas">'+t('캔버스에서 새로 만들기','Make something on the Canvas')+'</a></div>'+
      '<div class="dw-bar"><input class="dw-search" type="search" data-query value="'+e(query)+'" placeholder="'+e(t('작품 이름으로 찾기','Find by title'))+'">'+
      [['all',t('전체','All')],...KINDS.map(([k,l])=>[k,t(...l)])].map(([k,l])=>'<button type="button" class="dw-chip'+(kind===k?' is-on':'')+'" data-kind-filter="'+k+'">'+e(l)+' <b>'+count(k)+'</b></button>').join('')+
      '<label class="dw-check"><input type="checkbox" data-finished'+(finishedOnly?' checked':'')+'> '+t('완성본 있는 것만','Finished only')+'</label></div>'+
      (failed.length?'<p class="dw-warn">'+e(t('일부를 불러오지 못했어요: ','Some sources could not be read: ')+failed.map(label).join(', '))+'</p>':'')+
      (loading?'<p class="dw-empty">'+t('작품을 모으는 중…','Gathering works…')+'</p>':rows.length?'<div class="dw-grid">'+rows.map(card).join('')+'</div>':'<p class="dw-empty">'+t('조건에 맞는 작품이 없어요.','No works match.')+'</p>')+'</div>';
  }
  async function load(){
    loading=true;paint();
    const results=await Promise.allSettled(Object.entries(SOURCES).map(([k,read])=>read(life.signal).then(list=>({k,list}))));
    if(life.signal.aborted)return;
    works=results.filter(r=>r.status==='fulfilled').flatMap(r=>r.value.list);
    failed=results.map((r,i)=>r.status==='rejected'?Object.keys(SOURCES)[i]:null).filter(Boolean);
    loading=false;paint();
  }
  function mount(target){
    unmount();host=target;life=new AbortController();const opts={signal:life.signal};
    const params=new URLSearchParams(location.hash.split('?')[1]);if(KINDS.some(([k])=>k===params.get('kind')))kind=params.get('kind');
    host.addEventListener('click',ev=>{
      const el=ev.target.closest('button');if(!el)return;
      if(el.dataset.kindFilter){kind=el.dataset.kindFilter;paint();return;}
      if(el.dataset.open){const w=works.find(x=>x.kind+':'+x.id===el.dataset.open);w?.open();}
    },opts);
    // A cover that cannot load (for example a Canvas picture while ComfyUI is offline) shows a placeholder.
    host.addEventListener('error',ev=>{if(ev.target.tagName==='IMG')ev.target.closest('.dw-cover')?.classList.add('is-broken');},{...opts,capture:true});
    host.addEventListener('input',ev=>{if(ev.target.matches('[data-query]')){query=ev.target.value;const pos=ev.target.selectionStart;paint();const i=host.querySelector('[data-query]');i?.focus();i?.setSelectionRange(pos,pos);}},opts);
    host.addEventListener('change',ev=>{if(ev.target.matches('[data-finished]')){finishedOnly=ev.target.checked;paint();}},opts);
    load().catch(err=>{if(!life?.signal.aborted){loading=false;failed=Object.keys(SOURCES);paint();console.warn(err);}});
  }
  function unmount(){life?.abort();life=null;if(host)host.innerHTML='';host=null;}
  return {mount,unmount};
}
