import { expressionLabel } from '../shared/reminique-expression-fields.js';

// Previewing a change is local. The caller still owns the Apply action.
export function variationPicker(doc,items,english,onChange){
  const options=items.filter(c=>!c.automatic&&c.alternative&&expressionLabel({field:c.field,value:c.alternative}));
  if(!options.length)return;
  const select=doc.createElement('select');
  select.className='rwc-variation';
  select.setAttribute('aria-label',english?'Try one change for this draft':'이번 초안에서 한 가지만 바꿔보기');
  const option=(value,text)=>{
    const el=doc.createElement('option');
    el.value=value;el.textContent=text;
    select.append(el);
    return el;
  };
  const initial=option('','');
  const changes=[];
  for(const item of options){
    const other={field:item.field,value:item.alternative};
    const name=expressionLabel(other,english),pair=expressionLabel(item,english)+' → '+name;
    const el=option(item.field,pair);
    el.setAttribute('aria-label',pair);
    changes.push({el,name,pair});
  }
  function update(){
    initial.textContent=select.value?(english?'Original suggestions':'기존 제안으로'):(english?'Try a change':'다른 시도');
    // Leave the full comparison in the menu and tooltip, but keep the
    // chosen direction readable in a compact workbar.
    select.title=select.getAttribute('aria-label');
    for(const {el,name,pair} of changes){
      if(el.selected)select.title=pair;
      el.textContent=el.selected?name:pair;
    }
  }
  update();
  select.addEventListener('change',()=>{update();onChange(select.value);});
  return select;
}
