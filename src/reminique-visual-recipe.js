export function recordedStrength(strength,L) {
  if (!strength) return L('강도 미확인','Weight unknown');
  if (strength.clip) return strength.model+' / CLIP '+strength.clip;
  return L('기록 강도 '+strength.model+' · CLIP 미확인','Recorded weight '+strength.model+' · CLIP unknown');
}

// Both search surfaces refer to the first thumbnail. The remaining
// examples support the pairing count, not the controls on this card.
export function visualRecipe(example,transfer,esc,L) {
  if (!example) return '';
  const details=example.settings.map(({label,value})=>esc(label)+' '+esc(value)).join(' · ');
  const weights=example.loras.map(({file,strength})=>{
    const note=esc(recordedStrength(strength,L));
    return `<div><b>${esc(file)}</b><small>${note}</small></div>`;
  }).join('');
  const summary=L('첫 그림의 제작 기록','First picture’s settings');
  const note=transfer ? L('확인된 크기와 생성 설정, LoRA 강도로 새 작업을 열어요. 원래 프롬프트와 시드는 가져오지 않아요.',
    'Use the recorded size, sampling settings and LoRA weights in a new draft. The original prompt and seed stay private.') :
    example.incomplete ? L('보유 파일과 일치하는 항목만 표시해요. 전체 조합을 확인할 수 없어 설정은 참고용이에요.',
      'Only verified files are shown. The complete combination could not be confirmed.') :
    L('일부 값이 없거나 그대로 사용할 수 없는 설정이 있어 참고용으로만 보여드려요.',
      'Some settings are missing or unsuitable for reuse. For reference only.');
  return `<details class="rm-example-record">
    <summary>${summary} · LoRA ${example.loras.length}${transfer?' · '+L('가져오기','Reuse'):''}</summary>
    ${details?`<p>${details}</p>`:''}
    <section>${weights}</section>
    <p>${note}</p>
    ${transfer?'<div data-example-controls></div>':''}
  </details>`;
}

export const reuseLabel=L=>L('이 그림의 설정으로 새 작업 열기','Open draft with these settings');
export const incompatible=L=>L('현재 환경에서 이 그림의 설정을 그대로 사용할 수 없어요. 기본 조합으로 열 수 있어요.',
  'These settings are unavailable here. You can still open the basic pairing.');
