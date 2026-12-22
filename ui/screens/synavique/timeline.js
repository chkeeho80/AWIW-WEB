import {talks,listen} from '../../data/synavique.js';
import {enKo as tr} from '../../../shared/i18n.js';

// One reader per route. Keep the old window when a newer reply arrives.
// The server's fromSeq range is unbounded without toSeq.
export class Timeline {
  messages=[];
  page={};
  olderPending=false;
  current=null;
  generation=0;
  runVersion=0;
  versions=new Map();
  constructor(owner,id,anchor,signal){
    this.owner=owner;this.id=id;this.anchor=anchor;this.signal=signal;
    this.close=listen(id,(event,data)=>{if(!signal.aborted)this.event(event,data)});
    signal.addEventListener('abort',this.close,{once:true});
  }
  async read(range){
    const reply=await talks.read(this.id,range,this.signal);
    this.signal.throwIfAborted();
    if(reply.room?.id!==this.id)throw new Error(tr('Unexpected conversation','확인한 이야기와 요청한 방이 달라요.'));
    return reply;
  }
  refresh(){
    if(this.current){this.again=true;return this.current}
    this.current=this.load().finally(()=>{
      this.current=null;
      if(this.again&&!this.signal.aborted){this.again=false;void this.refresh()}
    });
    return this.current;
  }
  async load(){
    const s=this.owner,stamp=this.generation,runVersion=this.runVersion,first=!s.room;
    try{
      const data=await this.read(this.anchor?{aroundId:this.anchor}:{});
      if(this.signal.aborted)return;
      const {messages,page}=data;
      if(this.anchor&&!messages.some(m=>m.id===this.anchor))throw new Error(tr('Message unavailable','원문을 찾지 못했어요.'));
      const prev=this.messages,head=messages[0]?.seq;
      // When missing more than a page, reconnect by cursor, never by seq arithmetic.
      const priorLast=prev.findLast(m=>m.seq)?.seq;
      const fresh=[...messages];
      let cursor=head,more=page.hasMoreBefore;
      while(!this.anchor&&priorLast&&cursor>priorLast&&more){
        const batch=await this.read({beforeSeq:cursor});
        if(!batch.messages.length||batch.page.firstSeq>=cursor)break;
        fresh.unshift(...batch.messages);cursor=batch.page.firstSeq;more=batch.page.hasMoreBefore;
      }
      if(this.signal.aborted)return;
      const incoming=new Map(fresh.map(m=>[m.id,m]));
      const retained=this.messages.filter(m=>m.seq<cursor&&!incoming.has(m.id));
      if(stamp!==this.generation){
        for(const m of this.messages){
          if(this.versions.get(m.id)>stamp)incoming.set(m.id,{...incoming.get(m.id),...m});
        }
      }
      this.messages=[...retained,...incoming.values()];
      this.page={...page,firstSeq:this.messages[0]?.seq,hasMoreBefore:retained.length?this.page.hasMoreBefore:more};
      s.room=data.room;
      if(runVersion===this.runVersion)s.setRunning(data.running);
      if(first){s.ready=true;s.unavailable=false}
      s.update();
      if(first)await s.scrollToMessage(this.anchor);
    }catch(error){if(!this.signal.aborted){s.problem(error);if(first)s.unavailable=true;s.update()}}
  }
  async older(){
    if(this.olderPending||!this.page.hasMoreBefore||!this.page.firstSeq)return;
    this.olderPending=true;
    const s=this.owner,beforeSeq=this.page.firstSeq;
    s.update();
    try{
      const {messages,page}=await this.read({beforeSeq});
      if(this.signal.aborted||beforeSeq!==this.page.firstSeq)return;
      const ids=new Set(this.messages.map(m=>m.id)),el=s.talk;
      const visible=[...el.querySelectorAll('[data-id]')].find(n=>n.getBoundingClientRect().bottom>el.getBoundingClientRect().top);
      const offset=visible?.getBoundingClientRect().top;
      this.messages=[...messages.filter(m=>!ids.has(m.id)),...this.messages];
      this.page={...this.page,firstSeq:page.firstSeq,hasMoreBefore:page.hasMoreBefore};
      s.update();
      await s.element.updateComplete;
      if(!this.signal.aborted&&visible?.isConnected)el.scrollTop+=visible.getBoundingClientRect().top-offset;
    }catch(error){if(!this.signal.aborted)s.problem(error)}
    finally{this.olderPending=false;if(!this.signal.aborted)s.update()}
  }
  async reconnect(){
    if(this.recovering)return;
    this.recovering=true;
    try{
      const seq=this.owner.visibleSeq();
      if(seq.length){
        const stamp=this.generation;
        const result=await this.read({fromSeq:seq[0],toSeq:seq.at(-1)});
        if(this.signal.aborted)return;
        const fresh=new Map(result.messages.map(m=>[m.id,m]));
        this.messages=this.messages.map(m=>this.versions.get(m.id)>stamp?m:fresh.get(m.id)||m);
      }
      await this.refresh();
    }catch(error){if(!this.signal.aborted)this.owner.problem(error)}
    finally{this.recovering=false}
  }
  event(name,data){
    const s=this.owner;
    if(name==='deleted'){s.removed(this.id);return}
    if(name==='refresh'){void this.reconnect();return}
    if(name==='changed'){void this.refresh();return}
    if(name==='done'){
      if(data.runId&&s.running?.runId&&s.running.runId!==data.runId)return;
      this.runVersion++;s.setRunning(null);this.versions.clear();s.update();
      if(!this.anchor)s.selected='';
      void this.refresh();s.loadList();s.providers.usage?.refresh();return;
    }
    if(name==='running'){
      this.runVersion++;s.setRunning(data);s.update();
      if(!this.anchor&&data?.interactions?.some(i=>!this.messages.some(m=>m.id===i.messageId)))void this.refresh();
      return;
    }
    if(name==='activity'){s.activity=data.activity?.label||data.activity?.detail||'';return}
    if(!data.messageId)return;
    if(this.anchor){this.page.hasMoreAfter=true;s.update();return}
    const old=this.messages.find(m=>m.id===data.messageId);
    if(!old&&name==='media-preview'){void this.refresh();return}
    const text=old?.content||'';
    if(data.content==null&&data.offset>text.length){void this.refresh();return}
    const message={...old,id:data.messageId,role:'assistant',provider:data.provider||old?.provider,
      status:data.status||old?.status||'streaming',content:data.content??(text.slice(0,data.offset??text.length)+(data.text||'')),
      mediaPreviews:data.mediaPreviews||old?.mediaPreviews||[],execution:data.execution||old?.execution};
    this.versions.set(message.id,++this.generation);
    if(!old)this.messages.push(message);
    else this.messages[this.messages.indexOf(old)]=message;
    if(name==='media-preview')s.selected='';
    s.update();
  }
}
