import {renderComposerIconButton} from './composer-controls.js';
import {renderIcon} from './icons.js';

const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));

// The Character owner retains weights and presentation lookup. This view only
// changes the fields shown; it never joins unequal model/text values itself.
export function renderCharacterLoraRows({rows=[],target='candidate',details=()=>undefined,renderIdentity,tr,esc=escape,busy=false,iconButton=renderComposerIconButton}={}){
  const fallbackIdentity=name=>`<span class="cs-lora-thumb" aria-hidden="true">${renderIcon('image',{size:18})}</span><span class="cs-lora-name"><strong title="${esc(name)}">${esc(name.replaceAll('\\','/').split('/').at(-1).replace(/\.(safetensors|gguf|pt|pth|ckpt)$/i,''))}</strong></span>`;
  return rows.map((row,index)=>{
    const name=String(row.name||''),model=Number.isFinite(row.strengthModel)?row.strengthModel:1,clip=Number.isFinite(row.strengthClip)?row.strengthClip:model,mixed=model!==clip;
    const preference=typeof details==='function'?details(row,index):details instanceof Map?details.get(name):details?.[name];
    const advanced=mixed||preference===true,id='cs-lora-expert-'+target.replace(/[^A-Za-z0-9_-]/g,'-')+'-'+index,mixedId=id+'-mixed';
    const attributes=`data-target="${esc(target)}" data-index="${index}"`;
    const weight=(key,label,value)=>`<label><span${advanced?'':' class="sr-only"'}>${esc(label)}</span><input type="number" min="-20" max="20" step="0.05" data-cs-lora-weight="${key}" ${attributes} value="${value}" aria-label="${esc(label+' · '+name)}"${busy?' disabled':''}></label>`;
    const advancedButton=iconButton({icon:'sliders-horizontal',label:tr('loraAdvanced')+' · '+name,className:'composer-control-bare cs-lora-advanced',disabled:busy||mixed,attributes:`data-cs-action="lora-advanced" ${attributes} aria-pressed="${advanced}" aria-expanded="${advanced}" aria-controls="${id}"${mixed?` aria-describedby="${mixedId}"`:''}`});
    const remove=iconButton({icon:'x',label:tr('removeLora')+' · '+name,className:'composer-control-bare cs-lora-remove',disabled:busy,attributes:`data-cs-action="remove-lora" ${attributes}`});
    return `<div class="cs-lora-row" data-cs-lora-row data-target="${esc(target)}" data-index="${index}" data-advanced="${advanced}"><div class="cs-lora-identity" data-cs-lora-name="${esc(name)}">${renderIdentity?renderIdentity(name,index):fallbackIdentity(name)}</div><div class="cs-lora-weight">${weight(advanced?'strengthModel':'both',tr(advanced?'loraModelWeight':'loraWeight'),model)}</div>${advancedButton}${remove}<div class="cs-lora-expert" id="${id}"${advanced?'':' hidden'}>${advanced?weight('strengthClip',tr('loraClipWeight'),clip):''}${mixed?`<small id="${mixedId}">${esc(tr('loraMixedWeights'))}</small>`:''}</div></div>`;
  }).join('');
}
