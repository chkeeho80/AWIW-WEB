import {renderIcon} from './icons.js';

const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const imagePostprocessingTools=Object.freeze([
  {id:'transform',icon:'scan',label:'toolTransform',fullLabel:'toolTransformFull',tab:0,tabId:'Adjust',toolId:'Crop'},
  {id:'color',icon:'sliders-horizontal',label:'toolColor',tab:1,tabId:'Finetune',toolId:'Brightness'},
  {id:'filters',icon:'image',label:'filters',tab:2,tabId:'Filters',toolId:'Filters'},
  {id:'lut',icon:'layers',label:'toolLut'},
  {id:'resize',icon:'square',label:'resize',tab:3,tabId:'Resize',toolId:'Resize'},
  {id:'signature',icon:'feather',label:'toolSignature'},
]);
export function imagePostprocessingToolRail(tr){return '<nav class="ipp-tool-rail" aria-label="'+escape(tr('tools'))+'">'+imagePostprocessingTools.map(tool=>'<button type="button" class="ipp-tool" data-ipp-tool="'+tool.id+'" aria-label="'+escape(tr(tool.fullLabel||tool.label))+'" title="'+escape(tr(tool.fullLabel||tool.label))+'" aria-pressed="'+(tool.id==='color')+'">'+renderIcon(tool.icon,{size:18})+'<span>'+escape(tr(tool.label))+'</span></button>').join('')+'</nav>';}

// Navigation only: dispatch the existing library's real controls. The native
// selected properties, history, design state and pixel engine keep ownership.
export function createImagePostprocessingTools({getRoot,getEditor=()=>null,tr,isBusy=()=>false}={}){
  let selected='color';
  const vendor=()=>getRoot()?.querySelector('[data-ipp-editor]');
  const tabs=()=>[...(vendor()?.querySelectorAll('.FIE_tabs > .FIE_tab')||[])];
  const nativeTools=()=>[...(vendor()?.querySelectorAll('.FIE_tools-item-wrapper > div')||[])].filter(node=>!node.matches('.FIE_flip-x-tool-button,.FIE_flip-y-tool-button'));
  function sync(){
    const root=getRoot(),workspace=root?.querySelector('.ipp-workspace');if(!workspace)return;
    const nativeTabs=tabs(),active=nativeTabs.findIndex(tab=>tab.getAttribute('aria-selected')==='true');
    if(imagePostprocessingTools.find(tool=>tool.id===selected)?.tab!==undefined&&active>=0)selected=imagePostprocessingTools.find(tool=>tool.tab===active)?.id||selected;
    workspace.dataset.ippTool=selected;
    for(const button of root.querySelectorAll('button[data-ipp-tool]')){button.setAttribute('aria-pressed',String(button.dataset.ippTool===selected));button.disabled=isBusy();}
    const tool=imagePostprocessingTools.find(item=>item.id===selected),title=root.querySelector('[data-ipp-property-title]');if(title)title.textContent=tr(tool?.label||'toolColor');
    const menu=root.querySelector('[data-ipp-native-tool]'),items=nativeTools();
    if(menu){
      const options=items.map((item,index)=>({index,label:item.textContent.trim(),selected:item.getAttribute('aria-selected')==='true'}));
      const markup=menu.tagName==='SELECT'?options.map(item=>'<option value="'+item.index+'"'+(item.selected?' selected':'')+'>'+escape(item.label)+'</option>').join(''):options.map(item=>'<button type="button" class="ipp-property-chip" data-ipp-native-property="'+item.index+'" aria-pressed="'+item.selected+'">'+escape(item.label)+'</button>').join('');
      if(menu.innerHTML!==markup)menu.innerHTML=markup;
      menu.hidden=!['transform','color'].includes(selected)||items.length<2;menu.disabled=isBusy();
      for(const button of menu.querySelectorAll('button'))button.disabled=isBusy();
    }
    const flips=root.querySelector('[data-ipp-flips]');if(flips)flips.hidden=selected!=='transform';
    const lut=root.querySelector('[data-ipp-lut-inspector]');if(lut)lut.hidden=selected!=='lut';
    const signature=root.querySelector('[data-ipp-signature]');if(signature)signature.hidden=selected!=='signature';
    // Some native controls rely on a nearby visual label rather than a bound
    // form label. Keep their accessible names when that repeated copy is hidden.
    // HSV uses its three own labels, never the broad selected property name.
    for(const name of ['brightness','contrast','blur','warmth','hue','saturation','value']){
      const wrapper=vendor()?.querySelector('.FIE_'+name+'-option-wrapper'),label=wrapper?.querySelector('.FIE_'+name+'-option-label')?.textContent?.trim();
      if(label)for(const control of wrapper.querySelectorAll('input:not([type="hidden"]),[role="slider"]'))if(control.getAttribute('aria-label')!==label)control.setAttribute('aria-label',label);
    }
  }
  function choose(value){
    if(isBusy())return false;const tool=imagePostprocessingTools.find(item=>item.id===value);if(!tool)return false;
    selected=tool.id;if(tool.tab!==undefined){const tab=tabs()[tool.tab];if(tab)tab.click();else getEditor()?.updateState?.({tabId:tool.tabId,toolId:tool.toolId});}sync();return true;
  }
  function chooseProperty(index){if(isBusy()||!Number.isInteger(index)||index<0)return false;const item=nativeTools()[index];if(!item)return false;item.click();sync();return true;}
  function flip(axis){if(isBusy()||!['x','y'].includes(axis))return false;const item=vendor()?.querySelector('.FIE_flip-'+axis+'-tool-button');if(!item)return false;item.click();return true;}
  return {sync,choose,chooseProperty,flip};
}
