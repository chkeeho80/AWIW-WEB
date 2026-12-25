import {html,nothing} from 'lit';
import {styleMap} from 'lit/directives/style-map.js';
import {koEn as k} from '../../../shared/i18n.js';
import {motionText as tr} from '../../../shared/locales/composer-motion.js';
import {BADGE,SHOWN,clock,motionSteps,estimateSeconds,estimateSwapSeconds} from '../../../shared/motion-authoring.js';
import {stageIcon} from '../../parts/create/stage.ts';
import type {MotionSession,Role,InputMethod,Take} from '../../data/create-motion.ts';
import type {MotionStage} from './player.ts';
import {WAYS,glyph,wayName} from './words.ts';

type Pick=(role:Role,method:InputMethod)=>void;
const badge=(key:string)=>{
  const [label,tone]=BADGE[key as keyof typeof BADGE]||[key,''];
  return html`<span class="badge" data-tone=${tone}>${tr(label)}</span>`;
};
/** What stands in the way, said under the words of the composer. */
export function link(url?:string,label?:string){
  return url&&/^https?:\/\//i.test(url)?html`<a target="_blank" rel="noopener noreferrer" href=${url}>${label}</a>`:nothing;
}
export function notice(s:MotionSession){
  const p=s.project,c=p.wayCat(),v=s.state,off=p.engineOff();
  const rows:{label:string;bytes:number;component:string}[]=c?.missingModels||[];
  const gb=(bytes:number)=>(bytes/1e9).toFixed(bytes>1e10?0:1)+' GB';
  const wrong=!!c&&!c.ready&&!off,say=v.error||(!wrong?'':rows.length?tr('nModels')+'. '+tr('nModelsHelp'):c.relay?tr('nRelay')+'. '+tr('nRelayHelp'):
    c.missingNodes?.length?tr('nNodes')+'. '+tr('nNodesHelp',{nodes:c.missingNodes.join(', ')}):c.reason);
  if(!say)return nothing;
  return html`<div class="notice" role="status" ?data-error=${!!v.error}><span title=${rows.map(row=>row.label+' '+gb(row.bytes||0)).join(' · ')||say}>${say}</span>
    ${!wrong?nothing:rows.length?html`<button data-act="hub" @click=${()=>p.hub(rows.map(r=>r.component).filter(Boolean))}>${tr('nGet',{size:gb(rows.reduce((sum,row)=>sum+(row.bytes||0),0))})}</button>`:
      c.relay?link(c.relay.repository,tr('nRelayOpen')):
      c.missingNodes?.length?html`<button data-act="updates" @click=${()=>s.ctx.navigate?.('comfy','updates')}>${tr('nUpdate')}</button>`:nothing}
    ${wrong||!c&&!off?html`<button data-act="recheck" @click=${()=>p.recheck().catch(s.fail)}>${tr('nCheck')}</button>`:nothing}</div>`;
}
/** One thing it is doing now, how long it still takes, and how far along it is. */
function making(s:MotionSession,job:Take){
  const rows=motionSteps(s.state),busy=rows.filter(row=>row.status==='running'),row=busy.find(row=>row.main)||busy[0],at=row?rows.indexOf(row):-1;
  const total=job.engine==='swap'?estimateSwapSeconds(job.seconds,job.options?.tune?.windowFrames?'fast':'detail'):estimateSeconds(job.seconds,job.quality);
  const left=total-(job.startedAt?(Date.now()-Date.parse(job.startedAt))/1000:0),say=row?.doing||tr('inLine');
  return html`<i class="sweep"></i><div class="now" aria-live="polite"><b>${say}</b><span>${left>5?tr('timeLeft',{t:clock(left)}):tr('almostDone')}</span>
    <div class="beads" role="progressbar" aria-label=${say} aria-valuemin="0" aria-valuemax=${rows.length} aria-valuenow=${Math.max(0,at)}>
      ${rows.map((one,i)=>html`<i ?data-main=${one.main} ?data-past=${i<at||['done','skip','skipped'].includes(one.status)} ?data-now=${i===at}></i>`)}</div></div>`;
}
export function frame(s:MotionSession,role:Role,pick:Pick,stage:MotionStage,change:(role:Role)=>void){
  const p=s.project,v=s.state,src=v[role],ref=role==='ref',swap=p.swapOn(),job=v.job,step=p.stepNow();
  const result=step==='result'&&job;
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
      ${job.warnings?.length?html`<small class="caption" role="alert">${job.warnings.map(key=>tr('w'+key[0].toUpperCase()+key.slice(1))).join(' · ')}</small>`:nothing}`;
  }
  const followed=html`<small class="caption">${job?.engine==='swap'?k('바꾸기 전 영상','The video before'):k('따라 한 동작','The movement it followed')}</small>`;
  if(result&&(job.prepared||job.status==='done'&&job.referenceSourceId))return html`<video muted .muted=${true} playsinline data-player="ref" data-aspect="prepared"
    data-offset=${job.prepared?0:job.start||0} src=${job.prepared?p.route('jobs/'+job.id+'/prepared'):p.file(job.referenceSourceId)}></video>${followed}`;
  if(!src)return html`<div class="cmw-spotlabel">
      <h3>${tr(ref?swap?'refEmptySwap':'refEmpty':swap?'basePerson':'baseEmpty')}</h3><p>${tr(ref?swap?'refEmptySwapHelp':'refEmptyHelp':swap?'baseEmptySwapHelp':'baseEmptyHelp')}</p>
      ${v.uploading===role?tr('uploading'):html`<div class="ways">${WAYS[role].map(method=>html`<button data-pick=${role} data-tab=${method} ?disabled=${s.locked||!v.env}
        @click=${()=>pick(role,method)}>${stageIcon(glyph[method])}${wayName(method)}</button>`)}</div>`}
      <small>${tr(ref?'dropRef':'dropBase')}</small>
    </div>`;
  const vw=src.width||0,vh=src.height||0,crop=ref&&job?.referenceSourceId===src.id&&vw&&vh?job.crop:null;
  const about=ref?[src.name,p.duration()?Number(p.duration()).toFixed(1)+tr('sec'):'',vw?vw+' × '+vh:''].filter(Boolean).join(' · '):src.name||tr('base');
  return html`${ref?html`<video data-refvideo muted .muted=${true} playsinline preload="auto" data-aspect="ref" title=${about}
      src=${src.url} @timeupdate=${stage.loop} @ended=${stage.loop}></video>`:
    html`<img data-aspect="base" src=${src.url} alt=${about} title=${about}>`}
    ${crop?html`<div class="crop" style=${styleMap({left:crop.x/vw*100+'%',top:crop.y/vh*100+'%',width:crop.w/vw*100+'%',height:crop.h/vh*100+'%'})}><span>${tr('cropLabel')}</span></div>`:nothing}
    ${result?followed:step==='running'?!ref&&job?making(s,job):nothing:html`<div class="again"><button data-act=${'change-'+role} ?disabled=${s.locked} @click=${()=>change(role)}>${k('바꾸기','Change')}</button>
      <button data-act=${'remove-'+role} ?disabled=${s.locked} @click=${()=>p.remove(role)}>${tr('remove')}</button></div>`}`;
}
/** The film under the video: the lit part is used. It is slid along, and its end is pulled to change the length. */
export function trim(s:MotionSession,player:MotionStage){
  const v=s.state,p=s.project,ref=v.ref,d=v.draft,look=v.refLook,base=v.look,ready=p.wayCat()?.ready,running=p.stepNow()==='running';
  const duration=p.duration(),seconds=p.usedSeconds(d.seconds),end=Math.min(duration||Infinity,d.start+seconds);
  const wide=duration?Math.max(.02,(end-d.start)/duration):1,left=duration?d.start/duration:0,strip=ref&&p.route('strip/'+encodeURIComponent(ref.id)),credit=ref?.source;
  const small=p.swapOn()&&look?.body?.h&&look.body.h<.75;
  return html`<div class="trim" data-cmw-box="trim" ?inert=${running}>${ref?html`
    <div class="strip" data-strip role="slider" aria-label=${tr('stretch')} aria-valuemin="0" tabindex="0"
      aria-valuemax=${Math.max(0,duration-seconds)} aria-valuenow=${d.start}
      @keydown=${player.key} @pointerdown=${player.start} @pointermove=${player.move} @lostpointercapture=${player.end}>
      <img src=${strip} draggable="false" alt="">
      <span data-sel style=${styleMap({left:left*100+'%',width:wide*100+'%'})}><i class="lit" style=${styleMap({backgroundImage:`url("${strip}")`,backgroundSize:100/wide+'% 100%',backgroundPosition:(wide<1?left/(1-wide)*100:0)+'% 0'})}></i><i data-ph></i></span>
      ${duration?html`<i class="edge" data-edge role="slider" tabindex="0" aria-label=${tr('length')} aria-valuemin="0" aria-valuemax=${duration} aria-valuenow=${d.seconds} style=${styleMap({left:(left+wide)*100+'%'})}></i>`:nothing}
    </div>
    <div class="under"><b>${d.start.toFixed(1)} – ${end.toFixed(1)}${tr('sec')}</b><span>${k('밀어서 옮기고, 끝을 당겨 길이를 바꿔요','Slide it along; pull its end to change the length')}</span></div>
    <div class="about">${look?.loading?tr('lookingRef'):look?.error?ready?html`<span title=${look.error}>${look.error}</span>`:nothing:look?.badges?.filter(key=>SHOWN.includes(key)).map(badge)}
      ${small?html`<span data-tone="warn">${tr('smallPerson',{p:Math.round(look!.body!.h*100)})}</span>`:nothing}
      ${credit?html`<span title=${[credit.author&&tr('uploader',{name:credit.author}),credit.license].filter(Boolean).join(' · ')}>${tr('sourceLine',{site:credit.site.charAt(0).toUpperCase()+credit.site.slice(1),id:credit.id})} ${link(credit.page,tr('page'))}</span>`:nothing}</div>
  `:nothing}</div>
  ${base&&v.base&&!running?html`<div class="about" data-cmw-box="facts">${base.loading?tr('looking'):base.error?ready?html`<span title=${base.error}>${base.error}</span>`:nothing:base.badges?.map(badge)}
    ${base.badges?.includes('faceSmall')?html`<span>${tr(p.swapOn()?'basePersonNote':'baseNote')}</span>`:nothing}</div>`:nothing}`;
}
