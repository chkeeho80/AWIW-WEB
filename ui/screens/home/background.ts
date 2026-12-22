import {html,nothing} from 'lit';
import type {BringProgress,Engine,LocalAi,WelcomeData} from '../../data/first-run.ts';
import {count,tr} from './first-run-text.ts';

const sum=<T>(rows:T[],of:(row:T)=>number|undefined)=>rows.reduce((total,row)=>total+(of(row)||0),0);
const pill=(running:boolean,label:string,amount='',done=false)=>
  html`<span class="pill"><i class=${running?'running':done?'done':''}></i>${label}${amount?html` <b>${amount}</b>`:nothing}</span>`;
const share=(done=0,total=0)=>total>0?Math.min(99,Math.floor(done/total*100))+'%':'';

/** What goes on behind the conversation: folders coming in, the engine and the small AI being prepared. Seen in the top bar. */
export class Background {
  readonly sources=new Set<string>();
  engine:Engine|null=null;
  private progress:BringProgress[]=[];
  private localAi:LocalAi|null=null;
  private watching=new Set<'engine'|'ai'>();
  private timer=0;
  private ticks=0;
  private readonly data:WelcomeData;
  private readonly changed:()=>void;
  constructor(data:WelcomeData,changed:()=>void,signal:AbortSignal){
    this.data=data;this.changed=changed;
    signal.addEventListener('abort',()=>clearInterval(this.timer),{once:true});
  }
  watch(what?:'engine'|'ai'){
    if(what){this.watching.add(what);this.ticks=0;void this.read();}
    this.timer||=window.setInterval(()=>{if(!document.hidden)void this.read();},900);
  }
  /** The folders being brought in now. */
  get mine(){return this.progress.filter(row=>this.sources.has(row.sourceId))}
  /** A failed read keeps the last answer; the next one tries again. The engine and the AI change slowly: every third read. */
  async read(){
    const {data,watching}=this,slow=this.ticks++%3===0;
    await Promise.allSettled([
      data.bringing().then(rows=>{this.progress=rows}),
      slow&&watching.has('engine')&&data.engine().then(engine=>{this.engine=engine}),
      slow&&watching.has('ai')&&data.localAi().then(ai=>{this.localAi=ai}),
    ]);
    this.changed();
  }
  private bringing(){
    const rows=this.mine.filter(row=>row.status==='running'||row.phase&&row.phase!=='complete'&&row.phase!=='idle');
    if(!rows.length)return nothing;
    const done=sum(rows,row=>row.indexed),total=sum(rows,row=>row.total||row.discovered),listed=total>0&&done>=total;
    return listed?pill(true,tr('preparing')):pill(true,tr('indexing'),count(done)+(total?' / '+count(total):''));
  }
  private matching(){
    const rows=this.mine.flatMap(row=>row.civitaiSync?.enabled?row.civitaiSync:[]);
    if(!rows.length)return nothing;
    const total=sum(rows,row=>row.total),done=sum(rows,row=>row.completed);
    if(total&&done>=total)return pill(false,tr('synced'),'',true);
    return pill(true,tr('syncing'),total?`${count(Math.max(done,sum(rows,row=>row.quickChecked)))} / ${count(total)}`:'');
  }
  private preparingEngine(){
    const {status='',progress}=this.watching.has('engine')&&this.engine||{};
    if(status==='complete')return pill(false,tr('engineDone'),'',true);
    if(isPreparing(status))return pill(true,tr('engineRun'),progress?.mode==='determinate'?share(progress.receivedBytes,progress.totalBytes):'');
    return hasStopped(status)?pill(false,tr('engineStop')):nothing;
  }
  private preparingAi(){
    const {localAi:ai}=this,{status,downloadedBytes,totalBytes}=ai?.preparation||{};
    if(ai?.ready)return pill(false,tr('aiDone'),'',true);
    return ai?.status==='preparing'||status==='running'?pill(true,tr('aiRun'),share(downloadedBytes,totalBytes)):nothing;
  }
  render(){return html`${this.bringing()}${this.matching()}${this.preparingEngine()}${this.preparingAi()}`}
}
export const isPreparing=(status='')=>status==='queued'||status==='running';
export const hasStopped=(status='')=>['failed','canceled','interrupted'].includes(status);
