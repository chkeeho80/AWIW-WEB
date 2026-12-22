import {html,nothing} from 'lit';
import {repeat} from 'lit/directives/repeat.js';
import {enKo as tr} from '../../../shared/i18n.js';
import {synaviqueProviderName as name} from '../../../shared/synavique-provider-ids.js';
import {thumbnail,mediaFile} from '../../data/reminique.js';
import {synaviquePreviewItem} from '../../data/synavique-previews.js';
import {request} from '../../data/synavique.js';
import {createImageSuggestion} from './suggestion.js';
import {createRequestReview} from './review.js';
import {short} from './chat.js';

export function versions(s){
  const list=[];
  let prompt='';
  function seed(a){
    const id=a.assetId;
    const chosen={id:'asset:'+id,assetId:id,title:a.name||'',thumb:thumbnail(id),src:mediaFile(id),
      mediaType:(a.kind||a.mediaType)==='video'?'video':'image',width:a.width,height:a.height};
    list.push({key:chosen.id,items:[chosen],chosen,words:tr('Picked up to continue','집어 든 것')});
  }
  if(s.draft.seed)seed(s.draft.seed);
  for(const m of s.timeline?.messages||[]){
    if(m.role==='user'){
      prompt=m.content||prompt;
      const ref=!list.length&&m.attachments?.find(a=>a.origin==='asset'&&a.assetId);
      if(ref)seed(ref);
      continue;
    }
    if(m.role!=='assistant'||!m.mediaPreviews?.length)continue;
    const items=[];
    for(const item of m.mediaPreviews){
      const v=synaviquePreviewItem(item,{roomId:s.id,messageId:m.id});
      if(!v||v.unavailable)continue;
      const image=v.mediaType==='image';
      items.push({...v,assetId:item.source==='asset'?item.assetId:'',src:image?v.previewUrl:v.fileUrl,thumb:image?v.previewUrl:''});
    }
    if(!items.length)continue;
    const selectable=items.length>1&&m.status==='complete'&&items.every(item=>item.mediaType===items[0].mediaType);
    const passed=s.draft.passed.get(m.id);
    const chosen=items.find(v=>v.id===(passed?.id||s.picks[s.id+':'+m.id]||s.picks[m.id]))||(selectable?null:items[0]);
    list.push({key:m.id,messageId:m.id,items,chosen,passed,words:short(prompt,40)||tr('Made','만든 것')});
  }
  for(const v of list.slice(0,-1))v.chosen??=v.items[0];
  return list;
}

export class Comparison {
  seen=new Set();
  constructor(s,frame,box,button){
    this.s=s;this.frame=frame;
    this.review=createRequestReview({button,request,tr,finished:view=>this.hint.refresh(view.id)});
    this.hint=createImageSuggestion({box,frame,request,tr,onReview:data=>this.review.update(data)});
    const events=this.events=new AbortController();
    for(const type of ['playing','timeupdate','volumechange','load','pause']){
      frame.addEventListener(type,event=>this.inspect(event),{capture:true,signal:events.signal});
    }
    document.addEventListener('visibilitychange',()=>{this.player=null;this.inspect()},{signal:events.signal});
  }
  dispose(){this.events.abort();this.hint.reset();this.review.dispose()}
  inspect(event){
    const s=this.s,c=s.choosing,option=s.reference?.current();
    if(!c||!s.id||s.sheet||s.busy||document.hidden||(s.modal()&&!s.find('.syt-review[open]'))){
      this.player=null;this.hint.update(null);this.review.update(null);return;
    }
    const {items,messageId}=c,kind=items[0].mediaType;
    const key=JSON.stringify([s.id,messageId,items.map(v=>[v.id,v.revision])]);
    if(key!==this.key){this.key=key;this.seen.clear();this.player=null;this.started=false;this.canReview=false;this.hint.reset()}
    const ids=items.map(v=>v.id);
    const eligible=option?.mode==='auto'&&!option.topics&&items.length<=6&&items.every(v=>v.assetId);
    if(kind==='image'){
      for(const pic of this.frame.querySelectorAll('img.syt-pic')){
        const parent=pic.parentElement;
        if(pic.complete&&pic.naturalWidth&&parent.dataset.pos!=='out'&&pic.getClientRects().length)this.seen.add(ids[+parent.dataset.i]);
      }
    }else{
      const player=this.frame.querySelector('[data-pos=centre] :is(audio,video)');
      if(event?.type==='volumechange'&&event.target===player&&kind==='audio')this.player=null;
      if(!player||player.error||!player.getClientRects().length||(kind==='audio'?player.muted||!player.volume:!player.videoWidth)){
        this.player=null;this.review.update(null);return;
      }
      let played=0;
      for(let i=0;i<player.played.length;i++)played+=player.played.end(i)-player.played.start(i);
      if(this.player!==player){this.player=player;this.start=played}
      if(played-this.start>=(kind==='audio'?1:.25))this.seen.add(ids[+player.closest('[data-i]').dataset.i]);
      if(!this.started&&event?.isTrusted&&event.target===player&&!player.paused&&
        ['playing','timeupdate','volumechange'].includes(event.type)&&items.length<=6&&items.every(v=>v.assetId)){
        this.started=true;
        // A remount needs fresh playback evidence, but must not start a second comparison.
        if(s.draft.comparison?.key!==key){
          const review=request('/rooms/'+s.id+'/messages/'+messageId+'/'+kind+'-comparison',{body:{shown:ids,review:true}})
            .then(data=>!!data.review,()=>false);
          s.draft.comparison={key,review};
        }
        s.draft.comparison.review.then(allowed=>{
          if(allowed&&!this.events.signal.aborted&&key===this.key){this.canReview=true;this.inspect()}
        });
      }
    }
    const data=eligible&&this.shown()?{room:s.id,message:messageId,shown:ids,revision:option.revision}:null;
    if(kind==='image'){
      if(!data)this.review.update(null);
      this.hint.update(data);
    }else{this.hint.update(null);this.review.update(data&&this.canReview?{...data,id:key}:null)}
  }
  shown(){
    const items=this.s.choosing?.items;
    if(items&&!document.hidden&&(items[0].mediaType==='image'||this.started)&&items.every(x=>this.seen.has(x.id)))return items.map(x=>x.id);
  }
}

function media(item,main){
  const cls='syt-pic'+(main?' syt-main':'');
  if(item.mediaType==='video')return html`<video class=${cls} src=${item.src} ?controls=${main} .muted=${!main} playsinline preload="metadata"></video>`;
  if(item.mediaType==='audio')return html`<div class="${cls} syt-audio"><b>${item.title||tr('Sound','소리')}</b>${main?html`<audio src=${item.src} controls preload="metadata"></audio>`:nothing}</div>`;
  return html`<img class=${cls} src=${item.src} alt=${item.title||''}>`;
}
function details(s,item){
  if(!item)return nothing;
  if(s.boardPick===item.assetId&&s.boardPick)return html`<span class="syt-ask-where">${tr('Which canvas?','어느 캔버스에 놓을까요?')}</span>
    <span class="syt-boards" @wheel=${e=>{if(!e.shiftKey&&Math.abs(e.deltaY)>Math.abs(e.deltaX)){e.currentTarget.scrollLeft+=e.deltaY;e.preventDefault()}}}>
    <button data-act="canvas-new" @click=${()=>s.place(item)}>+ ${tr('New canvas','새 캔버스')}</button>
    ${s.boards?s.boards.map(b=>html`<button data-act="canvas-put" data-id=${b.id} @click=${()=>s.place(item,b)}>${short(b.name,28)}</button>`):tr('Looking…','찾는 중…')}</span>
    <span class="syt-acts"><button data-act="canvas-cancel" @click=${()=>s.closeBoards()}>${tr('Not now','그만두기')}</button></span>`;
  return html`<span>${short(item.title,60)}${item.width&&item.height?' · '+item.width+'×'+item.height:''}${item.assetId?html` · <em>${tr('In the library','라이브러리에 있음')}</em>`:nothing}</span>
    <span class="syt-acts"><button data-act="big" @click=${()=>s.zoom()}>${s.big?tr('Back to the talk','이야기로 돌아가기'):tr('See it large','크게 보기')}</button>
    ${!s.big&&item.assetId&&item.mediaType==='image'?html`<button data-act="to-video" @click=${()=>s.prepareVideo(item)}>${tr('Make it a video','영상으로 만들기')}</button>`:nothing}
    ${!s.big&&item.assetId?s.unconfirmed?.assetId===item.assetId?
      html`<button data-act="canvas-open" @click=${()=>s.openCanvas(s.unconfirmed)}>${tr('Check the Canvas','캔버스에서 확인')}</button>`:
      s.placed?.assetId===item.assetId?
      html`<button data-act="canvas-open" @click=${()=>s.openCanvas()}>${tr('Open the Canvas','“'+short(s.placed.name,18)+'”에 놓았어요 · 캔버스 열기')}</button>`:
      html`<button data-act="to-canvas" ?disabled=${s.placing} @click=${()=>s.listBoards(item)}>${tr('Send to the Canvas','캔버스로 보내기')}</button>`:nothing}</span>`;
}
export function stage(s){
  const c=s.choosing,current=s.current?.chosen,items=c?.items||[],steps=s.results.filter(v=>v.chosen);
  if(!current&&!c)return nothing;
  return html`<section class="syt-stage" ?data-making=${!!s.busyAI}>
    <div class="syt-frame">${c?repeat(items,v=>v.id,(v,i)=>{
      const k=(i-s.centre+items.length)%items.length,pos=k===0?'centre':k===1?'right':k===items.length-1?'left':'out';
      if(!k&&v.mediaType!=='image')return html`<div class="syt-shot" data-pos="centre" data-i=${i}>${media(v,true)}</div>`;
      return html`<button class="syt-shot" data-act="turn" data-i=${i} data-pos=${pos} ?inert=${pos==='out'} @click=${()=>s.turn(i)}>${media(v,false)}</button>`;
    }):html`<div class="syt-shot" data-pos="centre" data-act=${current.mediaType==='image'?'big':''}
      @click=${()=>{if(current.mediaType==='image')s.zoom()}}>${media(current,true)}</div>`}
      <div class="syt-sweep"><b><span>${s.busyAI?tr(name(s.busyAI)+' is working',name(s.busyAI)+' 작업 중'):''}</span><span class="timer"></span><small class="activity"></small></b></div>
    </div>
    <div class="syt-below"><div class="syt-suggestion" role="status"><div class="syt-forecast" @click=${e=>{const btn=e.target.closest('button');if(!btn||!e.isTrusted)return;if(btn.dataset.act==='turn')s.turn(+btn.dataset.i);else s.comparison?.hint.reveal()}}></div><button hidden class="syt-review-trigger"></button></div>
      <div class="syt-pickbar">${c?html`<span>${tr((s.centre+1)+' of '+items.length,items.length+'개 가운데 '+(s.centre+1)+'번째')}</span>
        <button class="syt-yes" data-act="choose" @click=${e=>s.choose(e)}>${tr('This one','이걸로')}</button><button class="syt-no" data-act="none" @click=${()=>s.reject()}>${tr('None of these','다 아니에요')}</button>`:nothing}</div>
      <div class="syt-facts">${details(s,current)}</div>
      <div class="syt-line">${steps.length>1||steps.length===1&&s.results.length===1&&steps[0].items.length>1?steps.map(v=>html`<div class="syt-step" ?data-now=${v===s.current}><button data-act="goto" @click=${()=>s.goto(v.key)}>
        ${v.chosen.thumb?html`<img src=${v.chosen.thumb} alt="">`:html`<i>${v.chosen.mediaType==='video'?tr('Video','영상'):tr('Sound','소리')}</i>`}
        <span>${v.words}</span>${v.items.length>1?html`<span class="syt-rest">${v.passed?(v.passed.declined?tr('Declined','모두 거절'):tr('Skipped','선택 보류')):tr((v.items.length-1)+' not chosen','안 고른 '+(v.items.length-1)+'개')}</span>`:nothing}</button></div>`):nothing}</div>
    </div></section>`;
}
