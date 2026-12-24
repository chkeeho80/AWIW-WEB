const namesModel=text=>/모델|체크포인트|로우?라|\b(?:loras?|checkpoints?|models?)\b/i.test(text);

export function restrictsImagePair(raw){
  const text=raw.normalize('NFKC').replace(/\s+/g,' ');
  return namesModel(text) && /없이|제외|지정|사용해|적용해|그대로|유지|고정|\b(?:no|without|exclude|keep|use|using|apply)\b/i.test(text);
}

// Only the current user turn is eligible. Never infer an image request from
// conversation history, an attachment, a model response or a filename.
export function wantsImagePair(surface,raw) {
  if (!['synavique','home','home-image'].includes(surface) || typeof raw!=='string') return false;
  const text=raw.normalize('NFKC').trim().replace(/\s+/g,' ');
  if (text.length<2 || text.length>2000 || /[<>\p{Cc}\p{Cf}]|https?:\/\/|[a-z]:[\\/]/iu.test(text)) return false;
  if (/영상|동영상|비디오|애니메이션|뮤비|음악|노래|음성|효과음|나레이션|내레이션|자막|낭독|작곡|오디오|숏폼|릴스|쇼츠|\b(?:video|film|movie|clip|animation|music|song|voice|narrat\w*|sfx|audio|soundtrack|sound effects?|reels?|shorts)s?\b/i.test(text)) return false;
  if (/오류|분석|디버그|개발|검토|버그|테스트|번역|코드|설명해|비교해|그리지|만들지|생성하지|그려지|만들었|편집|수정|리믹스|참조\s*이미지|첨부|방금|이전\s*그림|\b(?:debug|code|api|test|bug|review|analy[sz]e|translate|explain|compare|edit|remix|attached|previous|generated|created|don't|never|do not)\b/i.test(text)) return false;
  if (/만들기\s*(?:에서|화면|기능|창)|(?:이미지|그림)\s*생성\s*(?:기능|화면|버튼)|어디서|뜨는거|어떻게\s*작동/i.test(text)) return false;
  if (/\.safetensors|\.ckpt|제안하지|추천하지|기억하지|레미니크.{0,16}(?:없이|끄|꺼|무시)|(?:기억|취향|기록).{0,15}(?:빼|무시|없이|말고|하지)|\b(?:flux\w*|sdxl|sd1[. ]?5|pony|anima|qwen|krea\s*2|moss[- ]?image|z[- ]?image|stable diffusion)\b|크레아|플럭스/i.test(text)) return false;
  if (/말고|금지|빼고\s*(?:해|그려)|(?:추천|생성|적용)\s*하지|\b(?:without|ignore|exclude|no)\s+(?:my\s+)?(?:memory|suggestions?|preferences?|recommendations?)\b/i.test(text)) return false;
  // Asking for a pairing is different from pinning a model or excluding LoRAs.
  if (restrictsImagePair(text)) return false;
  const recommend=/추천|골라|제안|\b(?:recommend|suggest|choose)\b/i.test(text);
  if (namesModel(text) && !recommend) return false;
  if (surface==='home-image') return true;
  const image=/이미지|그림|사진|포스터|일러스트|초상화|삽화|수채화|유화|스케치|배경화면|\b(?:images?|pictures?|illustrations?|photos?|posters?|portraits?|paintings?|wallpapers?)\b/i.test(text);
  const draw=/그려|그리자|그려줄|\b(?:draw|paint|sketch)\b/i.test(text);
  if (draw) return true;
  return image && (surface==='home' || recommend || /만들|제작|생성|뽑아|디자인|프롬프트|\b(?:create|make|render|design|generate|prompt)\b/i.test(text));
}
