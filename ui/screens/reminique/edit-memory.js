import { memoryData, thumbnail } from '../../data/reminique.js';
import { element, button } from '../../parts/element.ts';
import { getLocale } from '../../../shared/i18n.js';

export const stages = {
  edit:['이미지 편집','Image edit'], resize:['크기 변경','Resize'], rotate:['회전','Rotate'],
  crop:['자르기','Crop'], flip:['뒤집기','Flip'], adjust:['톤 조정','Adjust tone'],
  photo:['사진 보정','Photo adjustments'], stamp:['서명 추가','Signature'], hdr:['HDR 변환','HDR conversion'],
  detail:['디테일 보정','Detail refinement'], upscale:['확대','Upscale'],
  blend:['확대본 혼합','Blend upscaled copy'], sharpen:['선명도 보정','Sharpen'],
  grain:['필름 입자','Film grain'], lut:['LUT 적용','Apply LUT'], color:['색 보정','Color correction'],
};

const editFields={
  exposure:['노출','Exposure'],brightness:['밝기','Brightness'],contrast:['대비','Contrast'],
  highlights:['하이라이트','Highlights'],shadows:['그림자','Shadows'],temperature:['색온도','Temperature'],
  tint:['색조','Tint'],saturation:['채도','Saturation'],vibrance:['생동감','Vibrance'],
  sharpness:['선명도','Sharpness'],vignette:['비네트','Vignette'],
};
const adoptionStates={
  confirmed:['직접 지정한 최종본','Confirmed final'],
  supported:['직접 고르고 다시 쓴 버전','Picked and reused'],
  picked:['비교에서 고른 버전','Picked in comparison'],
  reused:['다른 작업에 쓴 버전','Reused in another work'],
  mixed:['여러 버전을 사용했어요','Multiple versions in use'],
  incomplete:['일부 기록만 확인했어요','Partial history'],
  open:['최종본 미지정','No final chosen'],
};

export function mountEditMemory(box,id,signal,L) {
  if (!box) return;
  const field=key=>L(...(editFields[key]||stages[key]));
  const read=before=>memoryData.adoption({asset:id,action:'read',before},signal);
  const date=new Intl.DateTimeFormat(getLocale(),{dateStyle:'medium',timeStyle:'medium'});
  const stamp=at=>date.format(new Date(at));
  function tile(parent,key,caption) {
    const current=key===id;
    const item=element(parent,current?'div':'button');
    if(current)item.setAttribute('aria-current','step');
    else{
      item.type='button';
      item.dataset.pairExample=key;
    }
    const image=element(item,'img');
    image.alt='';
    image.loading='lazy';
    image.src=thumbnail(key);
    element(item,'span',caption);
  }
  function route(list,final) {
    const group=element(box,'div','','rm-edit-route');
    for(const v of list){
      const labels=[];
      if(v.id===id)labels.push(L('현재 그림','Current image'));
      if(v.id===final)labels.push(L('최종본','Final'));
      if(v.picked)labels.push(L('직접 선택','Picked'));
      if(v.reused)labels.push(L('재사용','Reused'));
      if(v.favorite)labels.push(L('즐겨찾기','Favorite'));
      if(v.inferred)labels.push(L('추정 경로','Inferred link'));
      if(v.correction)labels.push(L('레미 보정','Reminique correction'));
      const changes=v.adjustments.map(({key,delta})=>field(key)+(delta>0?' ↑':' ↓'));
      const edits=v.steps.filter(s=>!changes.length||!['photo','adjust','edit'].includes(s)).map(field);
      tile(group,v.id,[...labels,...edits,...changes].join(' · ')||L('원본','Source'));
    }
  }
  const retry=()=>{
    if(!signal.aborted)box.textContent=L('그림 정보를 다시 열어 현재 선택을 확인해 주세요.','Reopen picture info to check the current selection.');
  };
  function history(data) {
    const details=element(box,'details');
    element(details,'summary',L('이전 최종본 보기','Previous final versions'));
    const list=element(details,'div','','rm-edit-route');
    function append(page){
      for(const row of page.previous){
        tile(list,row.id,stamp(row.confirmedAt)+L(' 지정 → ',' selected → ')+stamp(row.replacedAt)+L(' 교체',' replaced'));
      }
      if(!page.next)return;
      const more=button(list,L('더 이전 기록 보기','Show older choices'),async()=>{
        more.disabled=true;
        try {
          const older=await read(page.next);
          if(signal.aborted)return;
          if(older.token!==data.token)return retry();
          more.remove();
          append(older);
        } catch { retry(); }
      });
    }
    append(data);
  }
  async function load(){
    const data=await read();
    if(signal.aborted)return;
    const final=data.state==='confirmed'?data.chosen:undefined;
    const clear=final===id;
    const shown=new Set(data.steps.map(v=>v.id));
    const others=data.evidence.filter(v=>!shown.has(v.id));
    box.replaceChildren();
    const title=element(box,'h4',L('편집 흐름','Edit history'));
    element(title,'span',data.total+L('개 버전',' versions'));
    const heading=clear?L('현재 그림이 최종본이에요','This is the final version'):L(...adoptionStates[data.state]);
    element(box,'p',heading+(final?' · '+stamp(data.confirmedAt):''));
    if(data.depth>shown.size)element(box,'small',L('마지막 12단계','Last 12 steps'));
    route(data.steps,final);
    if(data.previous.length)history(data);
    if(others.length){
      element(box,'p',L('함께 사용한 버전','Other versions used'));
      route(others);
    }
    if(data.repeated.length)element(box,'p',L('이 작품에서 반복한 수정','Repeated edits in this work')+' · '+
      data.repeated.map(x=>field(x.field)+' × '+x.count).join(' · '));
    if(!shown.has(id)&&!others.some(v=>v.id===id))route([data.current]);
    const action=clear?L('최종본 지정 해제','Clear final choice'):final?
      L('이 그림으로 최종본 변경','Replace final with this version'):L('이 그림을 최종본으로 지정','Set this version as final');
    const apply=button(box,action,async()=>{
      apply.disabled=true;
      try {
        await memoryData.adoption({asset:id,action:clear?'clear':'confirm',token:data.token},signal);
        if(!signal.aborted)await load();
      } catch { retry(); }
    });
    apply.dataset.editConfirm='';
    element(box,'p',clear&&data.previous.length?
      L('해제하면 이 작품의 이전 최종본 기록도 지워져요. 그림 파일은 그대로 남아요.','Clearing also forgets earlier final choices for this work. All files stay in place.'):
      L('레미의 기억에만 반영해요. 파일은 그대로 남아요.','Only updates memory. All files stay in place.'));
    box.hidden=false;
  }
  load().catch(()=>{}); // This panel is unavailable when recording is off.
}
