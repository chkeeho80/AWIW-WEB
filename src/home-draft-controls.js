import { variationPicker } from './reminique-variation.js';
import { expressionLabel, varyExpression, withExpression } from './reminique-expression-fields.js';
import { getLocale } from './i18n.js';

const L=(ko,en)=>getLocale()==='en'?en:ko;
const titles={
  shape:['화면 비율','Framing'],seconds:['길이','Duration'],generateAudio:['소리','Sound'],
  bpm:['빠르기','Tempo'],voice:['목소리','Speaker'],
};
const shapes={landscape:['가로','Landscape'],portrait:['세로','Portrait'],square:['정사각','Square']};
const speakers={sohee:'Sohee',ryan:'Ryan',aiden:'Aiden',ono_anna:'Ono Anna',vivian:'Vivian',
  serena:'Serena',eric:'Eric',dylan:'Dylan',uncle_fu:'Uncle Fu'};
const fields={image:['shape'],video:['shape','seconds','generateAudio'],music:['seconds','bpm'],sfx:['seconds'],voice:['voice']};
export function editLabel(field,value){
  if(field==='shape')return L(...shapes[value]);
  if(field==='voice')return speakers[value];
  if(field==='generateAudio')return value?L('소리 포함','Sound on'):L('무음','Silent');
  return value+(field==='bpm'?' BPM':L('초',' s'));
}

// An opt-in preview. Enter in the main input still takes the one-shot route.
// Only differences from the values actually shown travel with the request.
export function adjustDraft(container,plan,model,finish){
  const form=document.createElement('form');
  form.className='hc-adjust';
  form.setAttribute('aria-label',L('초안 조정','Adjust draft'));
  const add=(parent,tag,text,cls)=>{
    const el=document.createElement(tag);
    if(cls)el.className=cls;
    if(text!=null)el.textContent=text;
    parent.append(el);return el;
  };
  const heading=add(form,'header');
  add(heading,'strong',L('초안 조정','Adjust draft'));
  add(heading,'span',model);
  const values=new Map(),picked=new Set();
  for(const field of fields[plan.kind]){
    const row=add(form,'div',null,'hc-adjust-row');
    const title=add(row,'span',L(...titles[field]));
    title.id='hc-adjust-'+field;
    const inputs=add(row,'div',null,'hc-adjust-inputs');
    const initial=plan[field];
    let read,write;
    if(field==='seconds'||field==='bpm'){
      const [min,max]=field==='bpm'?[10,300]:plan.kind==='video'?[plan.model==='minimax-h3'?5:3,15]:plan.kind==='music'?[10,240]:[1,30];
      const box=add(inputs,'input');
      box.type='number';box.name=field;box.min=min;box.max=max;box.step=field==='bpm'?'1':'any';
      box.required=initial!=null;box.placeholder=L('자동','Auto');
      box.setAttribute('aria-labelledby',title.id);
      write=value=>{box.value=value??'';};read=()=>box.value===''?undefined:box.valueAsNumber;
      add(inputs,'span',field==='bpm'?'BPM':L('초','s'));
    }else if(field==='voice'){
      const select=add(inputs,'select');select.name=field;select.setAttribute('aria-labelledby',title.id);
      for(const [id,text] of Object.entries(speakers))add(select,'option',text).value=id;
      write=value=>{select.value=value;};read=()=>select.value;
    }else{
      const options=field==='shape'?Object.keys(shapes):[true,false];
      const radios=options.map(value=>{
        const label=add(inputs,'label'),radio=add(label,'input');
        radio.name=field;radio.type='radio';radio.value=value;add(label,'span',editLabel(field,value));
        return radio;
      });
      inputs.role='group';inputs.setAttribute('aria-labelledby',title.id);
      write=value=>{radios[options.indexOf(value)].checked=true;};
      read=()=>options[radios.findIndex(radio=>radio.checked)];
    }
    write(initial);
    values.set(field,{read,initial});
    if(plan.editDefaults?.includes(field)){
      const badge=add(title,'small',L('내 수정 반영','From edits'));
      inputs.oninput=()=>{badge.hidden=read()!==initial;};
    }
    const suggested=plan.editSuggestions?.[field];
    if(suggested!==undefined){
      const button=add(row,'button',L('내 수정값 사용 · ','Use my edit · ')+editLabel(field,suggested),'hc-edit-pick');
      const update=()=>{
        if(!picked.has(field))return;
        const label=read()===suggested?L('제안 선택됨','Selected'):L('다시 적용','Apply again');
        button.textContent=label+' · '+editLabel(field,suggested);
      };
      inputs.addEventListener('input',update);
      button.type='button';button.onclick=()=>{picked.add(field);write(suggested);update();};
    }
  }
  const selected=new Set(),hints=plan.expressionSuggestions||[];
  let variation;
  if(hints.length){
    const row=add(form,'div',null,'hc-adjust-row');
    const title=add(row,'span',L('다시 쓴 작품에서','From reused works'));
    add(title,'small',L('고른 연출만 추가해요','Only add what you select'));
    const inputs=add(row,'div',null,'hc-adjust-inputs');
    const choices=new Map();
    let explanation;
    const preview=()=>{
      if(explanation)explanation.textContent=variation.value?variation.title:L('이번 초안에만 적용해요','For this draft only');
      for(const cue of varyExpression(hints,variation?.value)){
        const {input,chip}=choices.get(cue.field);
        input.checked=!!cue.varied||selected.has(cue.field);
        chip.textContent=(input.checked?'✓ ':'+ ')+expressionLabel(cue,getLocale()==='en');
      }
    };
    for(const cue of hints){
      const label=add(inputs,'label');
      const input=add(label,'input');
      input.type='checkbox';input.name=cue.field;
      const name=expressionLabel(cue,getLocale()==='en');
      const chip=add(label,'span','+ '+name);
      input.onchange=()=>{
        if(input.checked)selected.add(cue.field);else selected.delete(cue.field);
        if(variation?.value===cue.field){
          variation.value='';
          variation.dispatchEvent(new Event('change'));
        }else preview();
      };
      choices.set(cue.field,{input,chip});
      input.onfocus=()=>{chip.style.outline='1px solid currentColor';};
      input.onblur=()=>{chip.style.outline='';};
    }
    variation=variationPicker(form.ownerDocument,hints,getLocale()==='en',preview);
    if(variation){
      const trial=add(form,'div',null,'hc-adjust-row');
      const label=add(trial,'label',L('한 가지만 다르게','Change one thing'));
      label.htmlFor=variation.id='hc-variation';
      explanation=add(label,'small',L('이번 초안에만 적용해요','For this draft only'));
      add(trial,'div',null,'hc-adjust-inputs').append(variation);
    }
  }
  const footer=add(form,'footer');
  const cancel=add(footer,'button',L('돌아가기','Back'));cancel.type='button';cancel.onclick=()=>finish(null);
  add(footer,'button',L('이대로 만들기','Make this'),'is-pri').type='submit';
  form.onsubmit=event=>{
    event.preventDefault();event.stopPropagation();
    const changes={};
    for(const [field,{initial,read}] of values){
      const value=read();
      if(value!==initial)changes[field]=value;
    }
    if(selected.size||variation?.value){
      const field=plan.kind==='voice'?'instruction':'prompt';
      changes[field]=withExpression(plan.kind,plan[field]||'',varyExpression(hints,variation?.value).filter(c=>c.varied||selected.has(c.field)));
    }
    finish({changes,picked:[...picked]});
  };
  form.onkeydown=event=>{
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();finish(null);}
  };
  container.replaceChildren(form);container.hidden=false;
  form.querySelector('input:checked,input[type=number],select')?.focus({preventScroll:true});
}
