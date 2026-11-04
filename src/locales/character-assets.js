import { registerMessages } from '../i18n.js';

registerMessages('characterAssets', {
  en: {
    title:'Character references', kicker:'ASSETS / CHARACTER REFERENCES', description:'Current approved references and the images made along the way.',
    characters:'Characters', search:'Search characters', refresh:'Refresh characters', all:'All characters',
    empty:'Your character library', emptyHelp:'Characters with a saved main image appear here. Open a character to see its references and previous images.',
    noMatches:'No characters match this search.', loading:'Loading character references…', error:'Character references could not be loaded.', retry:'Try again', more:'Show more',
    unnamed:'Untitled character', approvedCount:'{count} approved views', generatedCount:'{count} generated images', count:'{count} characters',
    baseline:'Main reference', approved:'Approved references', approvedHelp:'These are the currently approved images in Character Composer. Replacing an approval updates this set.',
    noApproved:'No views are approved yet. Images remain below for review.', optional:'Additional approved views ({count})',
    history:'Image history', historyHelp:'Previous attempts, replacements and linked existing assets stay here, including images that have not been approved.', existingAsset:'Existing asset',
    noHistory:'No generated images are linked to this character yet.', preview:'View larger', close:'Close preview', mediaError:'The preview is unavailable. Its saved record is preserved.',
    missing:'Image unavailable', current:'Currently approved', review:'Not currently approved', openComposer:'Open in Character Composer',
    parent:'Character version', source:'Reference source', settings:'Generation details', prompt:'Executed prompt', noPrompt:'The original prompt was not recorded for this image.',
  },
  ko: {
    title:'캐릭터 레퍼런스', kicker:'자산 / 캐릭터 레퍼런스', description:'현재 승인된 참조와 그동안 생성한 이미지를 캐릭터별로 살펴보세요.',
    characters:'캐릭터', search:'캐릭터 검색', refresh:'캐릭터 새로고침', all:'전체 캐릭터',
    empty:'캐릭터의 참조 이미지를 한곳에서', emptyHelp:'대표 이미지가 저장된 캐릭터가 여기에 표시돼요. 캐릭터를 열면 승인된 참조와 이전 생성물을 볼 수 있어요.',
    noMatches:'검색과 일치하는 캐릭터가 없어요.', loading:'캐릭터 참조를 불러오는 중…', error:'캐릭터 참조를 불러오지 못했어요.', retry:'다시 시도', more:'더 보기',
    unnamed:'이름 없는 캐릭터', approvedCount:'승인된 시점 {count}개', generatedCount:'생성 이미지 {count}장', count:'캐릭터 {count}개',
    baseline:'대표 참조 이미지', approved:'승인된 레퍼런스', approvedHelp:'캐릭터 컴포저에서 현재 승인한 이미지예요. 승인을 교체하면 이곳도 함께 바뀌어요.',
    noApproved:'아직 승인된 시점이 없어요. 아래 생성 이미지에서 이전 결과를 확인할 수 있어요.', optional:'추가 승인된 시점 ({count})',
    history:'생성·참조 이력', historyHelp:'이전 생성과 교체된 이미지, 기존 자산에서 연결한 참조를 모았어요. 아직 승인하지 않은 결과도 보존돼요.', existingAsset:'기존 자산에서 연결',
    noHistory:'이 캐릭터에 연결된 생성 이미지가 아직 없어요.', preview:'크게 보기', close:'미리보기 닫기', mediaError:'미리보기를 읽지 못했어요. 저장 기록은 그대로 보존돼요.',
    missing:'이미지를 읽을 수 없어요', current:'현재 승인됨', review:'현재 승인되지 않음', openComposer:'캐릭터 컴포저에서 열기',
    parent:'캐릭터 버전', source:'참조 원본', settings:'생성 정보', prompt:'실제 실행 프롬프트', noPrompt:'이 이미지의 원래 프롬프트가 기록되어 있지 않아요.',
  },
});
