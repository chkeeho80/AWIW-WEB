import {html,nothing} from 'lit';
import {enKo as tr,getLocale} from '../../../shared/i18n.js';
import {synaviqueProviderName as name} from '../../../shared/synavique-provider-ids.js';
import {accounts,talks} from '../../data/synavique.js';

// Display order is independent of provider selection in other workspaces.
const order=['codex','claude','gemini','grok'];
export const day=(date,time=false)=>date?new Intl.DateTimeFormat(getLocale()==='ko'?'ko-KR':'en-US',
  {month:'short',day:'numeric',...(time?{hour:'numeric',minute:'2-digit'}:{})}).format(new Date(date)):'';
const rules=()=>[
  ['ask',tr('Ask every time','매번 물어보기'),tr('Every use shows Allow once / Refuse.','쓸 때마다 이번만 허용 / 거절이 뜹니다.')],
  ['read',tr('Reading without asking','읽기는 묻지 않기'),tr('Looking things up and showing results just happens; making and changing is asked.','찾아보기·결과 보여 주기는 바로 하고, 만들기·바꾸기는 물어봅니다.')],
  ['actions',tr('Ordinary work without asking','보통 작업도 묻지 않기'),tr('Making and editing just happens too.','만들기·편집까지 바로 합니다.')],
];

export class Providers {
  rows=[];
  usageRows=[];
  config={};
  versions=[];
  notifications={};
  constructor(owner,selected){
    this.s=owner;
    this.id=order.includes(selected)?selected:'claude';
    this.off=[
      accounts.health.subscribe(v=>{
        this.healthError=!!v.error;
        this.rows=v.providers||[];
        if(!owner.busy&&this.ready(this.id)===false)this.select(order.find(id=>this.ready(id))||this.id);
        owner.update();
      }),
      accounts.config.subscribe(v=>{if(!v.error)this.config=v;owner.update()}),
    ];
  }
  dispose(){this.off.forEach(fn=>fn());this.unwatch?.();this.endUsage?.();this.endVersions?.()}
  select(id){
    if(id===this.id)return;
    this.id=id;this.s.invalidate();this.s.reference?.reset();this.s.save();this.s.update();
  }
  watchRoom(id){
    this.endUsage?.();this.usageRows=[];
    this.usage=accounts.usage(id);
    this.endUsage=this.usage.subscribe(v=>{this.usageRows=v.providers||[];this.s.update()});
  }
  inspect(){
    this.usage?.refresh();
    this.endVersions?.();
    this.endVersions=accounts.versions.subscribe(v=>{this.versions=v.providers||[];this.s.update()});
  }
  info(id){return this.rows.find(v=>v.id===id)}
  ready(id){
    const row=this.info(id);
    // Only a known negative should prevent sending. The server authenticates each request.
    return row?!!(row.installed&&row.authenticated&&row.authMode==='subscription'):undefined;
  }
  /** Who takes over from this one, in the app's own order. */
  after(from){return ['claude','gemini','codex'].find(id=>id!==from&&this.ready(id))||''}
  get unchecked(){return this.healthError?tr('Status unavailable','상태 확인 실패'):tr('Checking…','확인하는 중…')}
  get settings(){
    const defaults=this.config.defaults||{},local=this.s.room?.settings||this.s.draft?.settings||{};
    return Object.fromEntries(['permissions','models','reasoning'].map(k=>[k,{...defaults[k],...local[k]}]));
  }
  get approval(){
    return ({ask:tr('ask every time','매번 묻기'),read:tr('reading without asking','읽기는 바로'),actions:tr('work without asking','작업도 바로')})[this.settings.permissions.appApproval||'ask'];
  }
  meter(id,time=false){
    const info=this.info(id),row=this.usageRows.find(v=>v.provider===id),ready=this.ready(id);
    const range=row?.status==='ready'&&(row.windows?.find(v=>v.windowMinutes===10080)||row.windows?.at(-1));
    const pct=range?Math.max(0,Math.min(100,Math.round(range.remainingPercent??100-(range.usedPercent||0)))):null;
    const stamp=range?.resetsAt,reset=stamp?day(stamp<1e12?stamp*1000:stamp,time):'';
    const label=!info?this.unchecked:!info.installed?tr('CLI not installed','CLI가 설치되지 않았어요'):
      !ready?tr('Login needed','로그인이 필요해요'):pct==null?tr('Usage: check /usage in the CLI','사용량은 CLI에서 /usage로 확인'):
      tr(pct+'% left',pct+'% 남음')+(reset?' · '+tr('resets '+reset,reset+' 초기화'):'');
    return {info,ready,label,unknown:ready&&pct==null,fill:'--v:'+(pct??100)/100};
  }
  async save(patch,global=true){
    const s=this.s,draft=s.draft,id=draft.room,scope=s.scope;
    if(this.saving||s.busy||!s.ready)return;
    s.invalidate();this.saving=true;s.update();
    let saved=false;
    try{
      if(global){
        const result=await talks.defaults(patch);
        accounts.config.set({...this.config,defaults:result.defaults});
        saved=true;
      }
      if(id){
        const {room}=await talks.settings(id,patch);
        if(scope===s.scope&&room.id===id)s.room=room;
        else if(s.room?.id===id)s.timeline?.refresh();
      }else for(const [key,val] of Object.entries(patch))draft.settings[key]={...draft.settings[key],...val};
    }catch(error){
      s.problem(saved?tr('Defaults changed. Could not save this conversation’s settings.','기본값은 바뀌었지만 이 이야기의 설정은 저장하지 못했어요.'):error);
      if(s.room?.id===id)s.timeline?.refresh();
    }
    finally{this.saving=false;s.update()}
  }
  async login(id){
    if(this.waiting)return;
    const s=this.s;
    this.waiting=id;s.update();
    try{
      await accounts.login(id);
      if(!s.active)return;
      this.unwatch=accounts.watchLogin(id).subscribe(data=>{
        if(data.status==='waiting')return;
        this.unwatch();this.waiting='';s.update();
        if(data.error)s.problem(data.error);else accounts.refresh().then(()=>this.usage.refresh()).catch(s.problem);
      });
    }catch(error){this.waiting='';s.problem(error);s.update()}
  }
  async update(id){
    if(this.updating||!this.versions.some(v=>v.provider===id&&v.updateAvailable&&v.canUpdate))return;
    this.updating=id;this.s.update();
    try{
      const r=await accounts.update(id);
      this.notifications[id]=r.updated?tr('Updated the CLI','CLI를 업데이트했어요')+' '+r.before+' → '+r.after:
        r.status==='already_latest'?tr('Already up to date.','이미 최신 버전이에요.'):r.detail||tr('Update failed.','업데이트하지 못했어요.');
      await accounts.refresh();accounts.versions.refresh();
    }catch(error){this.s.problem(error)}
    finally{this.updating='';this.s.update()}
  }
  names(){
    return order.map(id=>{
      const m=this.meter(id);
      return html`<span class="syt-nm" data-ai=${id} ?data-on=${id===this.id} ?data-off=${!m.ready} ?data-unknown=${m.unknown}
        ?data-busy=${this.s.busyAI===id} style=${m.fill}><b>${name(id)}</b><i>${m.label}</i></span>`;
    });
  }
  row(id){
    const s=this.s,{info,ready,label,fill,unknown}=this.meter(id,true);
    const catalog=this.config.providers?.find(p=>p.id===id),settings=this.settings;
    const modelId=settings.models[id]||catalog?.defaultModel,model=catalog?.models?.find(m=>m.id===modelId)||catalog?.models?.find(m=>m.isDefault);
    const effort=settings.reasoning[id]||model?.defaultReasoningEffort;
    const words=[model?.name||modelId||tr('CLI default model','CLI 기본 모델'),model?.reasoningEfforts?.find(v=>v.id===effort)?.name||effort].filter(Boolean).join(' · ');
    const facts=[!info?'':!info.installed?tr('CLI not installed','CLI가 설치되지 않음'):ready?tr('Logged in','로그인됨'):info.authMode==='api'?tr('Subscription login needed','API 키로 로그인됨(구독 로그인이 필요해요)'):tr('Not logged in','로그인 안 됨'),info?.version?'CLI '+info.version:'',info?.plan].filter(Boolean).join(' · ');
    const version=this.versions.find(v=>v.provider===id),busy=s.busy||this.saving||!s.ready;
    return html`<div class="syt-who" ?data-on=${id===this.id} ?data-off=${!ready} ?data-unknown=${unknown} style=${fill}>
      <button class="syt-who-name" data-act="answer-with" data-ai=${id} ?disabled=${!ready||busy} @click=${()=>this.select(id)}><h3>${name(id)}</h3></button>
      <span>${label}</span><p>${id===this.id&&ready?html`<em>${tr('Answering now','지금 답하는 AI')}</em> · `:nothing}${facts}${ready?html` · <button data-act="models" data-ai=${id} @click=${()=>{this.expanded=this.expanded===id?'':id;s.update()}}>${words} ▾</button>`:info?.installed?html` · <button class="syt-login" data-act="login" data-ai=${id} ?disabled=${!!this.waiting} @click=${()=>this.login(id)}>${this.waiting===id?tr('Waiting for login…','열린 창에서 로그인을 기다리는 중…'):tr('Log in','로그인하기')}</button>`:nothing}</p>
      ${this.updating===id?html`<p class="syt-cli" data-busy>${tr('Updating the CLI…','CLI를 업데이트하는 중… 몇 분 걸릴 수 있어요.')}</p>`:
        html`${this.notifications[id]?html`<p class="syt-cli">${this.notifications[id]}</p>`:nothing}
        ${version?.updateAvailable?html`<p class="syt-cli">${tr(`New CLI version ${version.latest} (installed ${version.current})`,`새 CLI 버전 ${version.latest} (지금 ${version.current})`)} · <button class="syt-login" data-act="cli-update" data-ai=${id} ?disabled=${!!this.updating||!version.canUpdate} @click=${()=>this.update(id)}>${tr('Update','업데이트')}</button></p>`:nothing}`}
      ${this.expanded===id&&catalog?.models?.length?html`<div class="syt-models"><span>${catalog.models.map(m=>html`<button data-act="model" data-ai=${id} data-model=${m.id} ?disabled=${busy} ?data-on=${model?.id===m.id} @click=${()=>this.save({models:{[id]:m.id},reasoning:{[id]:''}})}>${m.name}</button>`)}</span>
      ${model?.reasoningEfforts?.length?html`<span>${model.reasoningEfforts.map(v=>html`<button data-act="effort" data-ai=${id} data-effort=${v.id} ?disabled=${busy} ?data-on=${effort===v.id} @click=${()=>this.save({reasoning:{[id]:v.id}})}>${v.name}</button>`)}</span>`:nothing}</div>`:nothing}</div>`;
  }
  panel(){
    const p=this.settings.permissions,busy=this.s.busy||this.saving||!this.s.ready;
    return html`<header><h2>${tr('Connected AIs','연결된 AI')}</h2><button class="syt-word" data-act="close" @click=${()=>this.s.panel('')}>${tr('Close','닫기')}</button></header>
      <p class="syt-sub">${tr('The CLIs installed and logged in on this computer are used as they are. Limits count everything on the account, also outside Synavique.','내 컴퓨터에 설치하고 로그인해 둔 CLI를 그대로 씁니다. 한도는 시나비크 밖에서 쓴 것까지 합친 계정 전체 기준입니다.')}</p>
      <div class="syt-whos">${order.map(id=>this.row(id))}</div>
      <p class="syt-hint">${tr('Press a name and that AI answers. The lit part of a name is how much is left.','이름을 누르면 그 AI가 답합니다. 글자가 밝게 찬 만큼이 남은 사용량입니다.')}</p>
      <div class="syt-perm"><h3>${tr('What the AI may do without asking','AI가 묻지 않고 해도 되는 일')}</h3>
      <p>${tr('When it uses AWIW features such as Create or the Library','만들기·라이브러리 같은 AWIW 기능을 쓸 때')}</p>
      <div class="syt-ways">${rules().map(([mode,title,desc])=>html`<button data-act="approval" data-mode=${mode} ?disabled=${busy} ?data-on=${(p.appApproval||'ask')===mode} @click=${()=>this.save({permissions:{appApproval:mode}})}><b>${title}</b><span>${desc}</span></button>`)}</div>
      <p class="syt-toggles">${tr('Web search','웹 검색')} <button data-act="web" ?disabled=${busy} @click=${()=>this.save({permissions:{web:p.web===false}},false)}>${p.web===false?tr('off','꺼짐'):tr('on','켜짐')}</button></p>
      <small>${tr('Deleting, installing and uploading outside are always asked separately, whatever is chosen here.','삭제·설치·외부 업로드는 여기서 무엇을 골라도 따로 확인합니다.')}</small></div>`;
  }
}
