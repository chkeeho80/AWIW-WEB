import {symbol} from '../library/icon.ts';
import {LitElement,html} from 'lit';
import {t} from '../../../shared/i18n.js';
import '../../../shared/locales/image-edit-source-picker.js';
import {base,deepFocus} from '../base.ts';
import {catalogue,readFile,remember,type Asset,type Media,type Fetcher} from '../../data/asset-picker.ts';
import {AssetBrowser} from './browser.ts';
import {nameOf,type Text,type SymbolImage} from './views.ts';
import {styles} from './styles.ts';

type Identity={assetId:string;name:string};
type Choice=(Identity&{asset?:Asset})|{assets:Identity[]}|{imageDataUrl:string;name:string};
type Options={
  iconPath?:(name:string)=>string;fetcher?:Fetcher;assetsOnly?:boolean;multiple?:boolean;
  assetMediaType?:Media;
  /** Several kinds to switch between, with Director's films beside the library; `film` is the one now open. */
  assetMediaTypes?:Media[];film?:()=>string;workflowFilter?:string;getMessage?:(key:string,values?:Record<string,unknown>,media?:Media)=>string|undefined;
  dialogContainer?:HTMLElement|((element:HTMLElement)=>HTMLElement|null|undefined);
  onChoose?:(value:Choice,isCurrent:()=>boolean)=>unknown;
  onError?:(message:string)=>void;onAssetsClose?:()=>void;
};

class SourceLanding extends LitElement{
  static styles=[base,styles];
  tr!:Text;
  icon!:SymbolImage;
  act!:(action:string)=>void;
  receive!:(file:File|undefined)=>void;
  busy=false;
  drag=false;
  status='';
  error='';
  open(){
    const input=this.renderRoot.querySelector('input');
    if(!input)return false;
    input.value='';
    input.click();
    return true;
  }
  protected render(){
    const tr=this.tr;
    const choice=(act:string,mark:string)=>html`<button type="button" class="ies-choice" data-ies-action=${act}
      aria-label=${tr(act)} title=${tr(act)} ?disabled=${this.busy} @click=${()=>this.act(act)}>
      <span class="ies-choice-icon" aria-hidden="true">${this.icon(mark)}</span>
      <span class="ies-choice-copy"><strong>${tr(act)}</strong><small>${tr(act==='assets'?'assetsHelp':'fileHelp')}</small></span></button>`;
    return html`<section class="ies-landing" data-ies-landing aria-busy=${this.busy}>
      <div class="ies-intro"><h2>${tr('title')}</h2><p>${tr('help')}</p></div>
      <div class="ies-choices">${choice('assets','grid-2x2')}${choice('file','folder')}</div>
      <div class="ies-drop${this.drag&&!this.busy?' is-dragging':''}" data-ies-drop title=${tr('formats')}>
        <strong>${tr('drop')}</strong><span>${tr('formats')}</span></div>
      <input type="file" data-ies-file accept="image/png,image/jpeg,image/webp,image/avif,.png,.jpg,.jpeg,.webp,.avif" hidden ?disabled=${this.busy}
        @change=${(e:Event)=>{const input=e.target as HTMLInputElement;this.receive(input.files?.[0]);input.value='';}}>
      <p class="ies-status" data-ies-status role="status" aria-live="polite">${this.status}</p>
      <p class="ies-error" data-ies-error role="alert" ?hidden=${!this.error}>${this.error}</p>
      <p class="ies-original">${tr('original')}</p></section>`;
  }
}
customElements.define('awiw-source-landing',SourceLanding);

export function createImageEditSourcePicker(options:Options={}){
  const {assetsOnly,multiple,dialogContainer,assetMediaTypes:medias,film,assetMediaType:media=medias?.[0]||'image',workflowFilter:flow}=options;
  if(!['image','video','audio'].includes(media)||media!=='image'&&!assetsOnly)throw new Error('Choose a supported asset media type.');
  const tr:Text=(key,values)=>options.getMessage?.(key,values,dialog?.setup?.media)??t('imageEditSource.'+key,values);
  const icon:SymbolImage=name=>options.iconPath?symbol(options.iconPath(name)):html``;
  let host:HTMLElement|undefined,landing:SourceLanding|undefined,events:AbortController|undefined;
  let dialog:AssetBrowser|undefined,opener:HTMLElement|null=null,reader:FileReader|undefined;
  let external=false,choosing=false,depth=0,error='',epoch=0;
  const busy=()=>external||choosing||!!reader;
  function update(){
    if(landing){
      landing.busy=busy();landing.error=error;landing.drag=depth>0;
      landing.status=reader?tr('reading'):choosing?tr('choosing'):'';
      landing.requestUpdate();
    }
    if(dialog){dialog.busy=busy();dialog.choosing=choosing;dialog.requestUpdate();}
  }
  function report(message:string){error=message;update();options.onError?.(message);}
  function closeAssets({restoreFocus=true}={}){
    const held=opener,el=dialog;
    if(!el)return;
    dialog=undefined;opener=null;
    el.remove();
    options.onAssetsClose?.();
    if(restoreFocus&&held?.isConnected)held.focus({preventScroll:true});
  }
  async function choose(value:Choice,from?:AssetBrowser,rows?:Asset[]){
    if(busy()||!host?.isConnected)return '';
    const mine=epoch;
    const current=()=>epoch===mine&&!!host?.isConnected&&(!from||dialog===from&&from.isOpen);
    choosing=true;error='';update();
    try{
      const ok=await options.onChoose?.(value,current);
      if(!current()||ok===null)return '';
      if(ok===false)return tr('openFailed');
      if(from){
        if(rows)remember(from.setup.media,rows);
        closeAssets({restoreFocus:false});
      }
      return '';
    }catch(e){return current()?(e instanceof Error&&e.message||tr('openFailed')):'';}
    finally{if(epoch===mine){choosing=false;update();}}
  }
  function openAssets(){
    if(!host?.isConnected||busy())return false;
    closeAssets({restoreFocus:false});
    report('');
    opener=deepFocus();
    const el=new AssetBrowser();
    dialog=el;
    el.setup={media,medias,here:film?.()||'',flow,catalogue:kind=>catalogue(kind,options.fetcher,!!film),tr,icon,multiple:!!multiple,close:closeAssets,use:items=>{
      const id=(item:Asset)=>({assetId:item.id,name:nameOf(item)});
      return choose(multiple?{assets:items.map(id)}:{...id(items[0]),...(media==='image'&&!medias?{}:{asset:items[0]})},el,items);
    }};
    const place=typeof dialogContainer==='function'?dialogContainer(host):dialogContainer;
    (place?.ownerDocument===host.ownerDocument&&place.isConnected?place:host).append(el);
    return true;
  }
  function openFile(){
    if(busy()||!landing?.isConnected)return false;
    report('');
    return landing.open();
  }
  async function receive(file?:File){
    if(!file||!host?.isConnected||busy())return;
    const current=new FileReader();
    reader=current;error='';update();
    try{
      const value=await readFile(file,current,tr);
      if(reader!==current||!host?.isConnected)return;
      reader=undefined;
      const mine=epoch,message=await choose(value);
      if(epoch===mine&&message){error=message;update();}
    }catch(e){if(reader===current)report(e instanceof Error&&e.message||tr('fileRead'));}
    finally{if(reader===current){reader=undefined;update();}}
  }
  function cancelPendingRead(){
    if(!reader)return false;
    const old=reader;
    reader=undefined;
    old.abort();
    update();
    return true;
  }
  function unmount(){
    epoch++;
    events?.abort();
    events=undefined;
    landing?.remove();
    landing=host=undefined;
    error='';choosing=false;depth=0;
    cancelPendingRead();
    closeAssets({restoreFocus:false});
  }
  function mount(element:HTMLElement|null){
    unmount();
    if(!element)return;
    host=element;
    if(assetsOnly)return;
    events=new AbortController();
    landing=new SourceLanding();
    landing.tr=tr;landing.icon=icon;
    landing.act=action=>action==='assets'?openAssets():openFile();
    landing.receive=receive;
    host.replaceChildren(landing);
    for(const type of ['dragenter','dragover','dragleave','drop'] as const)host.addEventListener(type,e=>{
      const transfer=e.dataTransfer;
      if(!transfer?.types.includes('Files')||dialog&&e.composedPath().includes(dialog))return;
      e.preventDefault();
      if(type==='dragover'){transfer.dropEffect=busy()?'none':'copy';return;}
      depth=type==='drop'?0:Math.max(0,depth+(type==='dragenter'?1:-1));
      update();
      if(type==='drop'&&!busy()){
        if(transfer.files.length!==1)report(tr('singleFile'));
        else void receive(transfer.files[0]);
      }
    },{signal:events.signal});
    update();
  }
  return {mount,unmount,openAssets,closeAssets,openFile,cancelPendingRead,
    setBusy(value:boolean){external=!!value;update();}};
}
