import {html,nothing} from 'lit';
import {keyed} from 'lit/directives/keyed.js';
import {styleMap} from 'lit/directives/style-map.js';
import {motionText as tr} from '../../../shared/locales/composer-motion.js';
import {STOCK_LENGTHS,STOCK_IDEAS} from '../../../shared/motion-authoring.js';
import {stockKey} from '../../../shared/motion-stock.js';
import type {Hit,Stock,MotionSession,InputMethod} from '../../data/create-motion.ts';

export function link(url?:string,label?:string){
  return url&&/^https?:\/\//i.test(url)?html`<a target="_blank" rel="noopener noreferrer" href=${url}>${label}</a>`:nothing;
}

function siteKeys(s:MotionSession,p:Stock){
  const busy=!!p.keyBusy;
  return html`<section class="keys">
    <p>${tr('keysNote')}</p>
    ${p.sites?.map(site=>{
      const status=site.manual?'stManual':site.business?'stBusiness':site.configured?'stConnected':'stNoKey';
      const keyLink=link(site.keyUrl,tr('keyGet'));
      const submit=(e:SubmitEvent)=>{
        e.preventDefault();
        const input=(e.currentTarget as HTMLFormElement).querySelector('input')!;
        const value=input.value;input.value='';void s.project.saveKey(site.id,false,value);
      };
      return keyed(site.id,html`<form @submit=${submit}>
        <b>${site.label} · ${tr(status)}</b><small>${site.license}</small>
        ${site.manual?html`${tr('manualNote')} ${link(site.home,tr('openSite'))}`:
          site.business?html`${tr('business',{site:site.label})} ${keyLink}`:
          site.keySource==='environment'?tr('keyEnv'):html`
          <input data-key=${site.id} aria-label=${site.label} type="password" autocomplete="off" spellcheck="false"
            placeholder=${site.configured?tr('keyReplace'):'API key'} ?disabled=${busy}>
          <button type="submit" data-key-site=${site.id} data-act="save-key" ?disabled=${busy}>${tr(p.keyBusy===site.id?'keyChecking':'keySave')}</button>
          ${site.configured?html`<button type="button" data-key-site=${site.id} data-act="remove-key" ?disabled=${busy} @click=${()=>s.project.saveKey(site.id,true)}>${tr('keyRemove')}</button>`:nothing}
          ${keyLink}`}
      </form>`);
    })}
  </section>`;
}

export class FilmSearch{
  private timer?:number;
  private hover='';
  reset(){clearTimeout(this.timer);this.hover=''}
  view(s:MotionSession,p:Stock,pick:(type:InputMethod)=>void,refresh:()=>Promise<unknown>){
    const project=s.project,items=project.stockShown() as Hit[],sites=p.sites||[];
    const choose=(item:Hit)=>{p.chosen=stockKey(item);this.reset();void refresh()};
    const selected=items.find(row=>stockKey(row)===p.chosen);
    const current=items.find(row=>stockKey(row)===this.hover)||selected||items[0];
    const site=sites.find(row=>row.id===current?.site)?.label||current?.site;
    const url=(item:Hit)=>project.route('stock/'+encodeURIComponent(item.site)+'/'+encodeURIComponent(item.id));
    const search=(query:string)=>{this.reset();p.query=query;void project.stockSearch()};
    const filter=(key:'orientation'|'length',v:string,label:string)=>html`<button data-orient=${key==='orientation'?v:nothing} data-len=${key==='length'?v:nothing} aria-pressed=${p[key]===v}
      @click=${()=>{p[key]=p[key]===v?'':v;this.reset();void refresh()}}>${tr(label)}</button>`;
    const siteToggle=async(id:string,configured:boolean,root:HTMLDialogElement|null)=>{
      if(!configured){
        p.keys=true;await refresh();
        const el=root?.querySelector<HTMLInputElement>('[data-key="'+CSS.escape(id)+'"]');el?.focus();return;
      }
      p.selected=p.selected.includes(id)?p.selected.filter(x=>x!==id):[...p.selected,id];void refresh();
    };
    const footer=tr('footer').match(/^(.+?)<a href="([^"]+)"[^>]*>(.+?)<\/a>(.*)$/);
    return html`<dialog class="stock" aria-label=${tr('pickRef')} @cancel=${()=>project.closePicker()}
      @keydown=${(event:KeyboardEvent)=>{
        if(event.key!=='Escape'||event.isComposing)return;
        event.preventDefault();event.stopPropagation();project.closePicker();
      }}
      @click=${(e:MouseEvent)=>{if(e.target===e.currentTarget)project.closePicker()}}>
      <section class="stock-layout">
        <nav>
          <input data-stock-query type="search" enterkeyhint="search" .value=${p.query} placeholder=${tr('query')} aria-label=${tr('search')}
            @keydown=${(e:KeyboardEvent)=>{if(e.key==='Enter'&&!e.isComposing)search((e.currentTarget as HTMLInputElement).value)}}>
          <button data-solo aria-pressed=${p.solo} title=${tr('stSoloHelp')} @click=${()=>{p.solo=!p.solo;void refresh()}}>${tr('stSolo')}</button>
          ${filter('orientation','vertical','vertical')}${filter('orientation','horizontal','horizontal')}
          ${Object.keys(STOCK_LENGTHS).map(key=>filter('length',key,'len'+key[0].toUpperCase()+key.slice(1)))}
          <span class="space"></span>
          <button data-tab-switch="assets" @click=${()=>pick('assets')}>${tr('stAssets')}</button><button data-tab-switch="computer" @click=${()=>pick('computer')}>${tr('stComputer')}</button>
          <button data-act="toggle-keys" title=${tr('siteKeys')} aria-label=${tr('siteKeys')} aria-expanded=${p.keys} @click=${()=>{p.keys=!p.keys;void refresh()}}><svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 5h10m4 0h4M3 12h4m4 0h10M3 19h12m4 0h2"/><circle cx="15" cy="5" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="19" r="2"/></svg></button>
          <button data-act="close-picker" aria-label=${tr('close')} @click=${project.closePicker}>×</button>
        </nav>
        <nav><span>${tr('suggest')}</span>
          ${STOCK_IDEAS.map(q=>html`<button data-idea=${q} aria-pressed=${p.query===q} @click=${()=>search(q)}>${q}</button>`)}
          ${sites.filter(site=>!site.manual).map(site=>html`<button data-site=${site.id} aria-pressed=${!!site.configured&&p.selected.includes(site.id)}
            @click=${(e:Event)=>{void siteToggle(site.id,site.configured,(e.currentTarget as HTMLElement).closest('dialog'))}}>
            ${site.label}${site.configured?'':' · '+tr('keyNeeded')}</button>`)}</nav>
        ${p.keys?siteKeys(s,p):nothing}
        <section class="preview">
          ${p.loading?tr('loading'):current?keyed(stockKey(current),html`
            <div class="show" data-stock-stage=${stockKey(current)}>
              <div class="screen" ?data-wide=${current.width>=current.height}>
                <img src=${url(current)+'/thumb'} alt="">
                ${current.hasPreview?html`<video muted .muted=${true} playsinline loop autoplay
                  src=${url(current)+'/preview'} @error=${()=>{current.hasPreview=false;void refresh()}}></video>`:nothing}
              </div>
              <div class="credit"><b>${current.title||site+' #'+current.id}</b>
                <small>${[site,current.author,current.duration+tr('sec'),current.width&&current.height?current.width+'×'+current.height:''].filter(Boolean).join(' · ')}</small>
                ${current.hasPreview?nothing:html`<small>${tr('stNoPreview')}</small>`}
              </div>
            </div>`):tr(p.searched?'noItems':'loading')}
          ${p.error?html`<span role="alert">${p.error}</span>`:nothing}
          <button class="use" data-act="use-hit" ?disabled=${!selected||p.importing||p.loading}
            @click=${()=>{this.reset();void project.useHit()}}>${tr(p.importing?'importing':'stUse')}</button>
        </section>
        <div class="film" data-stock-strip @pointerleave=${()=>{this.reset();void refresh()}}
          @wheel=${(e:WheelEvent)=>{if(Math.abs(e.deltaY)>Math.abs(e.deltaX)){(e.currentTarget as HTMLElement).scrollLeft+=e.deltaY;e.preventDefault()}}}>
          ${items.map(item=>html`<button data-hit=${stockKey(item)} ?data-current=${item===current} aria-pressed=${item===selected}
            style=${styleMap({width:Math.round(Math.min(300,Math.max(84,70+item.duration*3.2)))+'px'})}
            @pointerenter=${()=>{clearTimeout(this.timer);this.timer=window.setTimeout(()=>{this.hover=stockKey(item);void refresh()},140)}}
            @pointerleave=${()=>clearTimeout(this.timer)} @click=${()=>choose(item)}>
            <img loading="lazy" draggable="false" alt=${item.title||String(item.id)} src=${url(item)+'/thumb'}>
            <span>${item.duration}${tr('sec')}</span></button>`)}
        </div>
        <footer><span>${tr('stHint')}${items.length?' · '+tr('stCount',{n:items.length}):nothing}</span><small>${footer?html`${footer[1]}${link(footer[2],footer[3])}${footer[4]}`:nothing}</small></footer>
      </section>
    </dialog>`;
  }
}
