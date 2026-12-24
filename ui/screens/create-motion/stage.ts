import {stageIcon} from '../../parts/create/stage.ts';
import {html,nothing} from 'lit';
import {styleMap} from 'lit/directives/style-map.js';
import {motionText as tr} from '../../../shared/locales/composer-motion.js';
import {BADGE,SHOWN,clock,estimateSeconds,estimateSwapSeconds} from '../../../shared/motion-authoring.js';
import {activeMotion} from '../../../shared/motion-project.js';
import type {MotionSession,Role,InputMethod} from '../../data/create-motion.ts';
import type {MotionStage} from './player.ts';
import {link} from './stock.ts';
import {elapsed} from './results.ts';

type Pick=(kind:Role,method:InputMethod)=>void;
const glyph={search:'search',assets:'folder-open',computer:'upload'};
const badge=(key:string)=>{
  const [label,tone]=BADGE[key as keyof typeof BADGE]||[key,''];
  return html`<span class="badge" data-tone=${tone}>${tr(label)}</span>`;
};
export function notice(s:MotionSession){
  const p=s.project,c=p.wayCat();
  if(!c)return s.state.env||!s.state.error?nothing:html`<div class="notice"><button data-act="recheck"
    @click=${()=>p.recheck().catch(s.fail)}>${tr('nCheck')}</button></div>`;
  if(c.ready||p.engineOff())return nothing;
  const rows:{label:string;bytes:number;component:string}[]=c.missingModels||[];
  const gb=(bytes:number)=>(bytes/1e9).toFixed(bytes>1e10?0:1)+' GB';
  return html`<div class="notice" role="status">${rows.length?html`
    <div><b>${tr('nModels')}</b> ${tr('nModelsHelp')}
      <small>${rows.map(row=>row.label+' '+gb(row.bytes||0)).join(' · ')}</small></div>
    <button data-act="hub" @click=${()=>p.hub(rows.map(r=>r.component).filter(Boolean))}>
      ${tr('nGet',{size:gb(rows.reduce((sum,row)=>sum+(row.bytes||0),0))})}</button>`:
    c.relay?html`<div><b>${tr('nRelay')}</b> ${tr('nRelayHelp')}</div>${link(c.relay.repository,tr('nRelayOpen'))}`:
    c.missingNodes?.length?html`<div><b>${tr('nNodes')}</b> ${tr('nNodesHelp',{nodes:c.missingNodes.join(', ')})}</div>
      <button data-act="updates" @click=${()=>s.ctx.navigate?.('comfy','updates')}>${tr('nUpdate')}</button>`:c.reason}
    <button data-act="recheck" @click=${()=>p.recheck().catch(s.fail)}>${tr('nCheck')}</button>
  </div>`;
}

function controls(s:MotionSession,kind:Role,pick:Pick,empty:boolean){
  const options:InputMethod[]=kind==='ref'?['search','assets','computer']:['assets','computer'];
  return html`<div class=${empty?'ways':'tools'}>
    ${options.map(method=>{
      const title=tr(method==='search'?'findOutside':empty?method:method==='assets'?'tAssets':'tComputer');
      return html`<button data-pick=${kind} data-tab=${method} ?disabled=${s.locked||!s.state.env} title=${title} aria-label=${title}
        @click=${()=>pick(kind,method)}>${stageIcon(glyph[method])}${empty?title:nothing}</button>`;
    })}
    ${empty?nothing:html`<button data-act=${'remove-'+kind} aria-label=${tr('remove')} @click=${()=>s.project.remove(kind)}>×</button>`}
  </div>`;
}
export function frame(s:MotionSession,kind:Role,pick:Pick,stage:MotionStage){
  const p=s.project,v=s.state,src=v[kind],ref=kind==='ref',swap=p.swapOn(),job=v.job;
  const result=p.stepNow()==='result'&&job;
  if(result&&!ref){
    if(job.status!=='done'){
      const stopped=job.status==='stopped';
      const picture=job.baseSourceId&&job.baseSourceId!==src?.id?p.file(job.baseSourceId):src?.url;
      return html`${picture?html`<img class="dim" src=${picture} alt="">`:nothing}
        <div class="failure" role="status"><b>${tr(stopped?'stopped':'failed')}</b>
          ${!stopped&&job.error?html`<p>${job.error}</p>`:nothing}</div>`;
    }
    return html`<video muted .muted=${true} playsinline data-player="result" data-aspect="result" src=${p.route('jobs/'+job.id+'/file')}
      @timeupdate=${(e:Event)=>stage.sync(e.currentTarget as HTMLVideoElement)} @ended=${()=>{v.playing=false;s.update()}}></video>
      <small class="caption">${tr('resultCaption',{s:job.result?.seconds??'',t:elapsed(job)})}</small>`;
  }
  if(result&&(job.prepared||job.status==='done'&&job.referenceSourceId)){
    const url=job.prepared?p.route('jobs/'+job.id+'/prepared'):p.file(job.referenceSourceId);
    return html`<video muted .muted=${true} playsinline data-player="ref" data-aspect="prepared"
      data-offset=${job.prepared?0:job.start||0} src=${url}></video>
      <small class="caption">${tr(job.prepared?'refCaptionDone':'refCaption')}</small>`;
  }
  if(!src){
    const title=ref?(swap?'refEmptySwap':'refEmpty'):(swap?'basePerson':'baseEmpty');
    return html`<div class="cmw-spotlabel">
      <h3>${tr(title)}</h3><p>${tr(ref?(swap?'refEmptySwapHelp':'refEmptyHelp'):(swap?'baseEmptySwapHelp':'baseEmptyHelp'))}</p>
      ${v.uploading===kind?tr('uploading'):controls(s,kind,pick,true)}
      <small>${tr(ref?'dropRef':'dropBase')}</small>
    </div>`;
  }
  const vw=src.width||0,vh=src.height||0,crop=ref&&job?.referenceSourceId===src.id&&vw&&vh?job.crop:null;
  return html`${ref?html`<video data-refvideo muted .muted=${true} playsinline preload="auto" data-aspect="ref"
      src=${src.url} @timeupdate=${stage.loop} @ended=${stage.loop}></video>`:
    html`<img data-aspect="base" src=${src.url} alt=${src.name||tr('base')}>`}
    ${crop?html`<div class="crop" style=${styleMap({left:crop.x/vw*100+'%',top:crop.y/vh*100+'%',width:crop.w/vw*100+'%',height:crop.h/vh*100+'%'})}><span>${tr('cropLabel')}</span></div>`:nothing}
    <span class="tag">${tr(ref?'ref':swap?'basePerson':'base')} · ${ref?[src.name,p.duration()?Number(p.duration()).toFixed(1)+tr('sec'):'',vw?vw+'×'+vh:''].filter(Boolean).join(' · '):v.look?.framing?tr(v.look.framing):src.name}</span>
    ${result||p.stepNow()==='running'?nothing:controls(s,kind,pick,false)}
    ${result&&ref?html`<small class="caption">${tr('refCaption')}</small>`:nothing}`;
}

export function trim(s:MotionSession,player:MotionStage){
  const v=s.state,p=s.project,ref=v.ref,d=v.draft,look=v.refLook,base=v.look;
  const duration=p.duration(),seconds=p.usedSeconds(d.seconds),end=Math.min(duration||Infinity,d.start+seconds);
  const width=duration?Math.max(.02,(end-d.start)/duration):1,left=duration?d.start/duration:0;
  const credit=ref?.source;
  return html`<div class="trim" data-cmw-box="trim" ?inert=${p.stepNow()==='running'}>${ref?html`
    <div class="strip" data-strip role="slider" aria-label=${tr('stretch')} aria-valuemin="0" tabindex="0"
      aria-valuemax=${Math.max(0,duration-seconds)} aria-valuenow=${d.start}
      @keydown=${player.key} @pointerdown=${player.start} @pointermove=${player.move} @lostpointercapture=${player.end}>
      <img src=${p.route('strip/'+encodeURIComponent(ref.id))} draggable="false" alt="">
      <span data-sel style=${styleMap({left:left*100+'%',width:width*100+'%'})}><i data-ph></i></span>
    </div>
    <div class="length"><span>${tr('stretch')} ${d.start.toFixed(1)} – ${end.toFixed(1)}${tr('sec')}</span>
      <span class="space"></span>${tr('length')}
      <button data-act="len" data-dir="-1" ?disabled=${!p.nextLength(-1)} aria-label=${tr('shorter')} @click=${()=>p.changeLength(-1)}>−</button>
      <b>${p.swapOn()?d.seconds:seconds.toFixed(1)}${tr('sec')}</b>
      <button data-act="len" data-dir="1" ?disabled=${!p.nextLength(1)} aria-label=${tr('longer')} @click=${()=>p.changeLength(1)}>+</button>
    </div>
    ${look?.loading?tr('lookingRef'):look?.error||look?.badges?.filter(key=>SHOWN.includes(key)).map(badge)}
    ${p.swapOn()&&look?.body?.h&&look.body.h<.75?tr('smallPerson',{p:Math.round(look.body.h*100)}):nothing}
    ${credit?html`<small>${[tr('sourceLine',{site:credit.site.charAt(0).toUpperCase()+credit.site.slice(1),id:credit.id}),credit.author&&tr('uploader',{name:credit.author}),credit.license].filter(Boolean).join(' · ')} ${link(credit.page,tr('page'))}</small>`:nothing}
  `:nothing}</div>
  ${base&&p.stepNow()!=='running'?html`<div data-cmw-box="facts">${base.loading?tr('looking'):base.error||base.badges?.map(badge)}
    ${base.badges?.includes('faceSmall')?html`<small>${tr(p.swapOn()?'basePersonNote':'baseNote')}</small>`:nothing}</div>`:nothing}`;
}

export function bottom(s:MotionSession,pick:Pick){
  const v=s.state,p=s.project,d=v.draft,running=v.takes.find(activeMotion);
  const estimate=p.swapOn()?estimateSwapSeconds(d.seconds,d.swapPace):estimateSeconds(d.seconds,d.quality);
  const summary=tr('estShort',{s:Math.round(p.usedSeconds(d.seconds)*10)/10+tr('sec'),m:clock(estimate)});
  const pill=(kind:Role)=>{
    const item=v[kind],ref=kind==='ref',title=ref?tr(p.swapOn()?'refEmptySwap':'refEmpty'):tr(p.swapOn()?'basePerson':'baseEmpty');
    if(!item)return html`<button data-pick=${kind} ?disabled=${s.locked||!v.env}
      @click=${()=>pick(kind,ref?'search':'assets')}>＋ ${title}</button>`;
    const end=Math.min(p.duration()||Infinity,d.start+p.usedSeconds(d.seconds));
    return html`<span ?data-base=${!ref}><button data-act="bench" title=${item.name||title} @click=${()=>{v.bench=true;v.showSteps=false;s.update()}}>
      <img src=${ref?p.route('strip/'+encodeURIComponent(item.id)):item.url} alt="">
      <b>${ref?item.name||tr('ref'):tr(p.swapOn()?'basePerson':'base')}</b>
      ${ref?d.start.toFixed(1)+'–'+end.toFixed(1)+tr('sec'):v.look?.framing?tr(v.look.framing):nothing}
    </button><button aria-label=${tr('remove')} data-act=${'remove-'+kind} @click=${()=>p.remove(kind)}>×</button></span>`;
  };
  return html`<div class="pair">${pill('ref')} → ${pill('base')}</div>
    <footer><span role="status" ?data-error=${!!v.error}>${v.error||(running?'':v.base&&v.ref?summary:tr('footEmpty'))}</span>
      ${running?html`<button data-act="stop" ?disabled=${v.stopping} @click=${()=>p.stop(running.id)}>${tr('stop')}</button>`:nothing}
      <button class="run" data-act="make" ?disabled=${s.locked||!!running||!p.wayCat()?.ready||!v.base||!v.ref}
        @click=${()=>p.make()}>${tr(running?'makingShort':'make')}</button>
    </footer>`;
}
