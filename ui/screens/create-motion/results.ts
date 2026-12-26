import {html,nothing} from 'lit';
import {motionText as tr,lang} from '../../../shared/locales/composer-motion.js';
import {activeMotion} from '../../../shared/motion-project.js';
import {clock,timeText,motionSteps} from '../../../shared/motion-authoring.js';
import {motionFrames,FPS} from '../../../shared/motion-time.js';
import {stageText} from '../../parts/create/settings-deck.ts';
import type {Recent} from '../../parts/create/recent.ts';
import type {MotionSession,Take} from '../../data/create-motion.ts';

const stamp=(value:string,detail=false)=>new Date(value).toLocaleString(lang()==='ko'?'ko-KR':'en-US',
  {month:'numeric',day:'numeric',...detail?{hour:'2-digit',minute:'2-digit',hourCycle:'h23'}:{}});
const elapsed=(job:Take)=>job.startedAt&&job.finishedAt?clock((Date.parse(job.finishedAt)-Date.parse(job.startedAt))/1000):'';
type Earlier={id:string;title:string;updatedAt:string;createdAt:string;snapshot?:{jobId:string}};
export function takes(s:MotionSession,recent:Recent){
  const {state,project:p,works}=s;
  if(!state.takes.length){
    const others:Earlier[]=state.env?works.getRecentItems().filter((item:Earlier)=>item.id!==works.getActiveId()&&item.snapshot?.jobId):[];
    if(!others.length)return nothing;
    return html`<aside class="rail">
      ${recent.view(others.map(item=>({id:item.id,title:tr('othersOpen',{title:item.title,date:stamp(item.updatedAt||item.createdAt)}),open:()=>works.action('choose',item.id),
        art:html`<img loading="lazy" alt="" src=${p.route('jobs/'+encodeURIComponent(item.snapshot!.jobId!)+'/thumb')}>`})))}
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
export function actions(s:MotionSession,job:Take){
  const done=job.status==='done',v=s.state;
  return html`<div class="then" data-cmw-box="acts">
    ${done&&job.result?.assetId&&s.ctx.sendVideo?html`<button class="next" data-act="send-video" @click=${()=>s.send()}>${tr('sendVideo')}</button>`:nothing}
    ${done?html`<button data-act="save-asset" title=${tr('savedNote')} @click=${()=>s.ctx.navigate?.('assets','videos')}>${tr('savedOpen')}</button>`:nothing}
    <button data-act="reuse" @click=${()=>s.project.reuse(job)}>${tr('useSettings')}</button>
    <button data-act="steps" aria-expanded=${v.showSteps} @click=${()=>{v.showSteps=!v.showSteps;s.update()}}>${tr('steps')}</button>
  </div>
  ${v.showSteps?html`<div class="steps" data-cmw-box="steps">${motionSteps(v).map(row=>html`<div data-status=${row.status}><b title=${row.ai?tr('localAi'):nothing}>${row.label}</b><span>${row.time}</span>
    ${row.note?html`<small>${row.note}</small>`:nothing}</div>`)}</div>`:nothing}`;
}
export function transport(s:MotionSession,job:Take,seek:(t:number)=>void){
  const v=s.state,single=v.view==='single';
  return html`<div class="transport" data-cmw-box="transport">
    <button data-act="play" aria-label=${tr(v.playing?'pause':'play')} @click=${()=>{v.playing=!v.playing;s.update()}}><svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d=${v.playing?'M6 5h4v14H6zM14 5h4v14h-4z':'M8 5.5v13l11-6.5z'}></path></svg></button>
    <span data-time>0:00.0 / ${timeText(job.result?.seconds)}</span>
    <input type="range" min="0" max=${job.result?.seconds||job.seconds} step="0.01" value="0" data-scrub
      aria-label=${tr('seek')} @input=${(e:Event)=>seek((e.currentTarget as HTMLInputElement).valueAsNumber)}
      @keydown=${(e:KeyboardEvent)=>{
        if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();seek((e.currentTarget as HTMLInputElement).valueAsNumber+(e.key==='ArrowLeft'?-.5:.5))}
      }}>
    <button data-act="single" aria-pressed=${single} @click=${()=>{v.view=single?'pair':'single';s.changed()}}>${tr('single')}</button>
    <button data-act="loop" aria-pressed=${v.loop} @click=${()=>{v.loop=!v.loop;s.update()}}>${tr('loop')}</button>
  </div>`;
}
