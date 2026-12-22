import {html,nothing} from 'lit';
import {motionText as tr,lang} from '../../../shared/locales/composer-motion.js';
import {activeMotion} from '../../../shared/motion-project.js';
import {clock,timeText,motionSteps,motionFrames,FPS,estimateSeconds,estimateSwapSeconds} from '../../../shared/motion-authoring.js';
import {stageText} from '../../parts/create/settings-deck.ts';
import type {MotionSession,Take} from '../../data/create-motion.ts';

const stamp=(value:string,detail=false)=>new Date(value).toLocaleString(lang()==='ko'?'ko-KR':'en-US',
  {month:'numeric',day:'numeric',...detail?{hour:'2-digit',minute:'2-digit',hourCycle:'h23'}:{}});
export const elapsed=(job:Take)=>job.startedAt&&job.finishedAt?clock((Date.parse(job.finishedAt)-Date.parse(job.startedAt))/1000):'';
type Earlier={id:string;title:string;updatedAt:string;createdAt:string;snapshot?:{jobId:string}};
export function takes(s:MotionSession){
  const {state,project:p,works}=s;
  if(!state.takes.length){
    const others:Earlier[]=state.env?works.getRecentItems().filter((item:Earlier)=>item.id!==works.getActiveId()&&item.snapshot?.jobId).slice(0,8):[];
    if(!others.length)return nothing;
    return html`<aside class="rail">
      <small class="other-title">${tr('others')}</small>
      ${others.map(item=>html`<button data-work-id=${item.id}
        title=${tr('othersOpen',{title:item.title,date:stamp(item.updatedAt||item.createdAt)})}
        @click=${()=>works.action('choose',item.id)}><img loading="lazy" alt=${item.title}
          src=${p.route('jobs/'+encodeURIComponent(item.snapshot!.jobId!)+'/thumb')}></button>`)}
    </aside>`;
  }
  return html`<aside class="rail" ?data-full=${p.stepNow()==='result'}>
    <small class="take-title"><b>${tr('takes')}</b><span>${tr('takesHint',{n:state.takes.length})}</span></small>
    ${state.takes.map((job,i)=>{
      const name=stageText('take',{number:state.takes.length-i}),swap=job.engine==='swap';
      const seconds=job.result?.seconds??(swap?job.seconds:Math.round(motionFrames(job.seconds)/FPS*10)/10);
      const mode=tr(swap?'h3Short':job.quality==='quality'?'qualityShort':'fastShort');
      return html`<article>
        <button data-take=${job.id} aria-pressed=${state.job===job} title=${job.error||name+' · '+seconds+tr('sec')}
          @click=${()=>{p.selectTake(job);s.changed()}}>
          ${job.status==='done'?html`<img loading="lazy" src=${p.route('jobs/'+job.id+'/thumb')} alt=${name}>`:
            html`<em>${tr(activeMotion(job)?'takeRunning':job.status==='stopped'?'takeStopped':'takeFailed')}</em>`}
          <span><b>${name} · ${tr('takeLine',{s:seconds,mode})}</b><small>${stamp(job.createdAt,true)} ${elapsed(job)}</small></span>
        </button>
        ${p.stepNow()==='result'&&!activeMotion(job)?html`<button data-remove-take=${job.id} title=${tr('removeTake')} aria-label=${tr('removeTake')}
          @click=${()=>p.removeTake(job.id)}>×</button>`:nothing}
      </article>`;
    })}
  </aside>`;
}
export function steps(s:MotionSession,job:Take,making=false){
  const rows=motionSteps(s.state);
  const total=job.engine==='swap'?estimateSwapSeconds(job.seconds,job.options?.tune?.windowFrames?'fast':'detail'):estimateSeconds(job.seconds,job.quality);
  const left=total-(job.startedAt?(Date.now()-Date.parse(job.startedAt))/1000:0);
  return html`<div class="steps">
    ${making?html`<b>${tr('makingTitle')}<small>${left>5?tr('timeLeft',{t:clock(left)}):tr('almostDone')}</small></b>
      <progress aria-label=${tr('makingTitle')} max=${rows.length} value=${rows.filter(row=>['done','skip','skipped'].includes(row.status)).length}></progress>`:nothing}
    ${making?nothing:html`<strong>${tr('steps')}</strong><small>${tr('stepsHint',{ai:tr('localAi')})}</small>`}
    ${rows.map(row=>html`<div data-status=${row.status}><i></i><span>${row.label}
      ${row.ai&&!making?html`<em>${tr('localAi')}</em>`:nothing}${making?nothing:html`<small>${row.note}</small>`}</span>${making?nothing:html`<span>${row.time}</span>`}</div>`)}
  </div>`;
}
export function actions(s:MotionSession,job:Take,paint:()=>void){
  const done=job.status==='done',v=s.state;
  return html`<div class="actions" data-cmw-box="acts">
    ${done?html`<button data-act="save-asset" @click=${()=>{s.ctx.toast(tr('savedNote'));s.ctx.navigate?.('assets','videos')}}><img src="/public/icons/check.svg" width="16" height="16" alt="">${tr('savedOpen')}</button>`:nothing}
    ${done&&job.result?.assetId&&s.ctx.sendVideo?html`<button data-act="send-video" @click=${()=>s.send()}><img src="/public/icons/video.svg" width="16" height="16" alt="">${tr('sendVideo')}</button>`:nothing}
    <button data-act="reuse" @click=${()=>s.project.reuse(job)}><img src="/public/icons/rotate-ccw.svg" width="16" height="16" alt="">${tr('useSettings')}</button>
    <button data-act="bench" @click=${()=>{v.bench=true;v.showSteps=false;paint()}}><img src="/public/icons/pencil.svg" width="16" height="16" alt="">${tr('editInputs')}</button><hr>
    <button data-act="steps" aria-expanded=${v.showSteps} @click=${()=>{v.showSteps=!v.showSteps;paint()}}><img src="/public/icons/list.svg" width="16" height="16" alt="">${tr('steps')}</button>
    ${job.warnings?.map(key=>html`<small role="alert">${tr('w'+key[0].toUpperCase()+key.slice(1))}</small>`)}
    ${v.showSteps?steps(s,job):nothing}
  </div>`;
}
export function transport(s:MotionSession,job:Take,paint:()=>void,seek:(t:number)=>void){
  const v=s.state;
  return html`<div class="transport" data-cmw-box="transport">
    <button data-act="play" aria-label=${tr(v.playing?'pause':'play')} @click=${()=>{v.playing=!v.playing;paint()}}><svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d=${v.playing?'M6 5h4v14H6zM14 5h4v14h-4z':'M8 5.5v13l11-6.5z'}></path></svg></button>
    <span data-time>0:00.0 / ${timeText(job.result?.seconds)}</span>
    <input type="range" min="0" max=${job.result?.seconds||job.seconds} step="0.01" value="0" data-scrub
      aria-label=${tr('seek')} @input=${(e:Event)=>seek((e.currentTarget as HTMLInputElement).valueAsNumber)}
      @keydown=${(e:KeyboardEvent)=>{
        if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();seek((e.currentTarget as HTMLInputElement).valueAsNumber+(e.key==='ArrowLeft'?-.5:.5))}
      }}>
    ${['pair','single'].map(mode=>html`<button data-view=${mode} aria-pressed=${v.view===mode}
      @click=${()=>{v.view=mode;s.changed()}}>${tr(mode)}</button>`)}
    <button data-act="loop" aria-pressed=${v.loop} @click=${()=>{v.loop=!v.loop;paint()}}>${tr('loop')}</button>
  </div>`;
}
