import { enKo as tr } from '../../../shared/i18n.js';
import { failureOf, unread } from '../../data/live.ts';
import {
  boards, dispatch, historyOf, issues, locate, paused, readEntry, recordQuery,
  type Choice, type Detail, type Entry, type Film, type Page
} from '../../data/records.ts';
import { activeWork, type Work } from '../../data/active-work.ts';
import { blockSize, refreshPage, timeline, type Group, type View } from './timeline.ts';

type Slot = { controller: AbortController; version: string; updatedAt: string; item?: Detail; failed?: string };

const invalid = () => tr('Check the record filters.','기록 조회 조건을 확인해 주세요.');

export class Session {
  view: View = 'all';
  text = '';
  scoped = false;
  params: URLSearchParams;
  tasks: boolean;
  work: Work | null = null;
  page: Page | null = null;
  historyError = '';
  moreError = '';
  gap = false;
  adding = false;
  needs = unread<Page>();
  waiting = unread<Page>();
  films = unread<{items: Film[]}>();
  list = timeline([],[],'all','',false);
  pinned?: Entry;
  linkError = '';
  finding = false;
  linkId = '';
  opened = new Set<string>();
  selected = new Set<string>();
  slots = new Map<string,Slot>();
  busy = new Set<string>();
  notice = '';
  focus = '';
  rise = true;
  lastFilms = 0;
  lastNeeds = 0;
  private paint: () => void;
  private subscriptions: (()=>void)[] = [];
  private reader?: ReturnType<typeof historyOf>;
  private stopList?: () => void;
  private stopPaused?: () => void;
  private query?: URLSearchParams;
  private readonly initialView: View;
  lastHistory = 0;
  private findAbort?: AbortController;
  private alive = true;
  private attention = issues();
  private holds = paused();
  private movies = boards();

  constructor(params: URLSearchParams, tasks: boolean, paint: () => void) {
    this.params=params;
    this.tasks=tasks;
    const scope=params.get('scope');
    if(scope==='mcp-calls')this.view='ai';
    if(scope==='folder-sync-failures')this.view='bad';
    this.initialView=this.view;
    this.text=params.get('q') || '';
    this.paint=paint;
  }

  start() {
    this.search(this.text);
  }
  private watchOverview() {
    if (this.scoped || this.subscriptions.length) return;
    const working=(value: Work | null)=>{
      if (!value) return;
      const before=this.current;
      this.work=value;
      if (!value.primary && !value.stale && !this.stopPaused) {
        this.stopPaused=this.holds.subscribe(data=>{this.waiting=data;this.sync();});
      } else if (value.primary && this.stopPaused) {
        this.stopPaused();this.stopPaused=undefined;this.waiting=unread();
      }
      const row=this.current;
      if (row && (before?.id!==row.id || before.status!==row.status)) this.drop(row.id);
      this.sync();
    };
    this.subscriptions.push(this.movies.subscribe(value=>{if(!value.error)this.lastFilms=Date.now();this.films=value;this.regroup();}),
      this.attention.subscribe(value=>{if(!value.error)this.lastNeeds=Date.now();this.needs=value;this.paint();}),
      activeWork.subscribe(working));
    working(activeWork.get());
  }

  get current() { return this.work?.primary || this.waiting.data?.items[0]; }
  get showNow() { return !this.scoped && this.view==='all' && !this.text.trim() && !!this.query; }
  get withFilms() { return !this.scoped && (this.view==='all'||this.view==='mine'); }
  /** The list and the films are shown together, once both have answered. */
  get ready() { return !!this.historyError || (!!this.page && (!this.withFilms || !!this.films.data || !!this.films.error)); }
  get stale() { return !!this.historyError || this.gap; }

  private regroup() {
    this.list=timeline(this.page?.items || [],this.films.data?.items || [],this.view,this.text,!!this.page?.nextCursor);
    const id=this.pinned?.id;
    const group=id&&this.list.groups.find(g=>g.rows.some(r=>r.id===id));
    if (group) {
      for(const row of group.rows)this.opened.delete(row.id);
      this.focus=id;
      this.opened.add(id);
      this.selected.add(id);
      this.pinned=undefined;
    }
    this.sync();
  }
  private resetFocus() {
    this.findAbort?.abort();this.findAbort=undefined;this.finding=false;this.pinned=undefined;this.linkError='';this.focus='';
  }
  search(text: string) {
    this.text=text;this.notice='';
    this.stopList?.();this.reader=undefined;this.lastHistory=0;this.adding=false;
    // Keep expansion by id within this screen. Regroup drops details outside the new results.
    this.resetFocus();
    this.page=null;this.gap=false;this.moreError='';this.historyError='';
    const parsed=recordQuery(this.params,this.tasks,text);
    this.query=parsed?.query;
    this.scoped=!!parsed?.scoped;
    if (!parsed) { this.historyError=invalid();this.regroup();return; }
    this.regroup();
    this.watchOverview();
    const live=this.reader=historyOf(parsed.query);
    let refresh=false;
    this.stopList=live.subscribe(({data,error,before})=>{
      if(this.gap)return;
      const previous=this.page;
      if(before){
        this.adding=false;
        this.moreError=error?.message || '';
        if(data && this.page) {
          const unique=new Map(this.page.items.map(r=>[r.id,r]));
          for(const row of data.items)unique.set(row.id,row);
          this.page={...data,items:[...unique.values()]};
        }
        if(refresh){refresh=false;live.nudge();}
      }else{
        if(this.adding){refresh=true;return;}
        this.historyError=error?.message || '';
        if(data && !error){
          const next=refreshPage(previous,data,this.opened);
          if(next){this.page=next;this.lastHistory=Date.now();}
          else this.gap=true;
        }
      }
      this.regroup();
      // A direct link can be much older than the loaded history. Recheck it in the same scope.
      if(previous && !before && !this.stale && this.pinned && !this.findAbort)void this.find(this.linkId,this.pinned);
    });
    this.restoreLink();
  }
  private restoreLink() {
    const id=this.params.get('id');
    if(id && this.view===this.initialView && this.text===(this.params.get('q') || ''))void this.find(id);
  }
  choose(view: View) {
    const changed=view!==this.view;
    if(changed)this.resetFocus();
    this.view=view;this.notice='';this.rise=true;this.regroup();
    if(changed)this.restoreLink();
  }
  async find(id: string, previous?: Entry) {
    if(!this.query)return;
    if(!previous){
      this.resetFocus();
      this.linkId=id;this.finding=true;this.paint();
    }
    const request=this.findAbort=new AbortController();
    const current=()=>!request.signal.aborted && (!previous || previous===this.pinned);
    try{
      const row=await locate(this.query,id,request.signal);
      if(!current())return;
      this.pinned=row;
      if(row) {
        this.selected.add(row.id);
        if(!previous)this.focus=row.id;
      }else this.linkError=tr('Record not found in this selection.','이 범위에서 기록을 찾을 수 없어요.');
    }catch(e){
      if(current()){this.pinned=undefined;this.linkError=failureOf(e).message;}
    }finally{
      if(!request.signal.aborted){this.findAbort=undefined;this.finding=false;this.regroup();}
    }
  }
  more() {
    if(!this.reader || !this.page?.nextCursor || this.adding || this.stale)return;
    this.adding=true;this.moreError='';this.paint();
    this.reader.more(this.page.nextCursor);
  }
  anchor(g: Group) {
    return g.film ? (this.opened.has(g.key)?g.key:'') : g.rows.find(r=>this.opened.has(r.id))?.id || '';
  }
  offset(g: Group) {
    const i=g.rows.findIndex(r=>this.opened.has(r.id));
    return i<0 ? 0 : Math.floor(i/blockSize)*blockSize;
  }
  toggle(g: Group, index?: number) {
    const close=this.anchor(g) && index===undefined;
    for(const r of g.rows)this.opened.delete(r.id);
    if(g.film)this.opened.delete(g.key);
    if(!close){
      const key=g.film?g.key:g.rows[index??0].id;
      this.opened.add(key);
      if(g.rows.length===1)this.selected.add(key);
    }
    if(index!==undefined)this.focus=g.rows[index].id;
    this.sync();
  }
  toggleRow(g: Group,id: string) {
    if(this.selected.has(id))this.selected.delete(id);
    else {
      for(const row of g.rows)this.opened.delete(row.id);
      this.opened.add(id);
      this.selected.add(id);
    }
    this.sync();
  }

  private drop(id: string) { this.slots.get(id)?.controller.abort();this.slots.delete(id); }
  private sync() {
    if(!this.alive)return;
    const visible=new Map<string,Entry>();
    for(const g of this.list.groups){
      if(g.film || !this.anchor(g))continue;
      const i=this.offset(g);
      for(const row of g.rows.slice(i,i+blockSize))if(g.rows.length===1 || this.selected.has(row.id))visible.set(row.id,row);
    }
    if(this.pinned)visible.set(this.pinned.id,this.pinned);
    const work=this.showNow&&!this.work?.stale ? this.current : undefined;
    if(work&&!visible.has(work.id))visible.set(work.id,work);
    for(const id of this.slots.keys())if(!visible.has(id))this.drop(id);
    for(const row of visible.values()){
      const slot=this.slots.get(row.id);
      // Use the six-second list for open details. Work ticks only change the bar and clock.
      const changed=slot && row!==this.work?.primary && slot.updatedAt!==row.updatedAt;
      if(!this.busy.has(row.id) && (!slot || changed || slot.version!==this.version(row)))this.load(row);
    }
    this.paint();
  }
  private version(r: Entry) {
    const active=this.work?.primary;
    const state=active?.id===r.id ? active : r;
    return [state.status,state.phase,state.observationStatus].join('/');
  }
  warn(text: string) { this.notice=text;this.paint(); }
  load(row: Entry) {
    this.drop(row.id);
    const slot: Slot={controller:new AbortController(),version:this.version(row),updatedAt:row.updatedAt};
    this.slots.set(row.id,slot);
    const signal=slot.controller.signal;
    void readEntry(row.id,signal).then(item=>{
      if(signal.aborted)return;
      if(item.id!==row.id){slot.failed=tr('This record has moved. Refresh the list.','기록 연결이 바뀌었어요. 다시 불러와 주세요.');this.reader?.nudge();}
      else if(!Array.isArray(item.controls)||item.controls.some(c=>!/^[a-f0-9]{24}$/.test(c.revision))){
        slot.failed=tr('The available actions could not be verified.','동작을 확인할 수 없어요. 다시 불러와 주세요.');
      } else slot.item=item;
    }).catch(e=>{if(!signal.aborted)slot.failed=failureOf(e).message;}).finally(()=>{if(!signal.aborted)this.paint();});
    this.paint();
  }
  async act(item: Detail, choice: Choice) {
    if(!this.alive || this.busy.has(item.id) || this.slots.get(item.id)?.item!==item || this.disabled(item))return;
    const command=dispatch(item.id,choice);
    if(!command)return;
    this.busy.add(item.id);this.notice='';this.paint();
    try{
      const reply=await command;
      if(reply?.requested===false)this.notice=tr('No action was requested. Check the current state.','요청이 실행되지 않았어요. 현재 상태를 확인해 주세요.');
    }catch(e){
      this.notice=failureOf(e).status===409 ? tr('This task changed. Check the new action.','작업 상태가 바뀌었어요. 다시 확인해 주세요.')
        : tr('Check the task before trying again. ','다시 시도하기 전에 작업을 확인해 주세요. ')+failureOf(e).message;
    }finally{
      this.busy.delete(item.id);
      if(this.alive){this.drop(item.id);this.retry();this.sync();}
    }
  }
  disabled(item: Detail) {
    const current=this.current?.id===item.id;
    if(this.work?.stale && ['running','queued','paused'].includes(item.status))return true;
    return this.busy.has(item.id)||item.observationStatus==='disconnected'||
      (current ? !!this.work?.stale || (!this.work?.primary && !!this.waiting.error) || this.current?.status!==item.status : this.stale);
  }
  retry() {
    if(this.gap || !this.query)this.search(this.text);
    else this.reader?.nudge();
    this.attention.nudge();this.holds.nudge();activeWork.nudge();
    if(this.films.error)this.movies.nudge();
  }
  dispose() {
    this.alive=false;this.stopList?.();this.stopPaused?.();
    for(const stop of this.subscriptions)stop();
    this.resetFocus();
    for(const id of this.slots.keys())this.drop(id);
  }
}
