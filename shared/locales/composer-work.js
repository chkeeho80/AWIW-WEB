import { registerMessages } from '../i18n.js';
registerMessages('composerWork',{
  en:{unmodified:'Autosaves when you start editing'},
  ko:{unmodified:'편집을 시작하면 자동 저장돼요'},
});
registerMessages('composerWork',{
  en:{createImage:'Image generation',editImage:'AI image editing',basicImage:'Basic editing & color',video:'Video',prompt:'Prompt',durationSeconds:'{seconds} s',tagsFormat:'Tags',naturalFormat:'Natural language',finalStage:'Final',draftStage:'Draft'},
  ko:{createImage:'이미지 생성',editImage:'AI 이미지 편집',basicImage:'기본 편집·후보정',video:'영상',prompt:'프롬프트',durationSeconds:'{seconds}초',tagsFormat:'태그',naturalFormat:'자연어',finalStage:'최종본',draftStage:'초안'},
});
registerMessages('composerWork', {
  en: { works:'Open works', new:'New work', open:'Open saved work', close:'Close {title}', untitled:'Untitled work', save:'Save work', saved:'Work saved', saving:'Saving…', rename:'Rename work', name:'Work name', duplicate:'Duplicate work', copy:'{title} — copy', cancel:'Cancel', confirm:'Save', empty:'No saved works yet.', busy:'Finish or stop the current task before changing works.', limit:'Close a work tab before opening another.',countLimit:'This kind already keeps {count} works. Delete some before making another.', error:'Work could not be saved', recovery:'This browser has unsaved changes from another version. Your work is preserved here.', loading:'Loading works…', mode:'Work mode', more:'Work actions', savedAt:'Last saved {time}', unavailable:'Work storage is unavailable. Your changes have not been saved.', tooLarge:'This work is too large for recovery storage.', image:'Image work', music:'Music work', voice:'Voice work', motion:'Motion work', radio:'Radio work' },
  ko: { works:'열린 작업', new:'새 작업', open:'저장한 작업 열기', close:'{title} 탭 닫기', untitled:'이름 없는 작업', save:'작업 저장', saved:'작업을 저장했어요', saving:'저장 중…', rename:'작업 이름 변경', name:'작업 이름', duplicate:'작업 복제', copy:'{title} — 복사본', cancel:'취소', confirm:'저장', empty:'저장한 작업이 없어요.', busy:'현재 작업을 완료하거나 중단한 후 작업을 전환하세요.', limit:'다른 작업 탭을 닫은 후 여세요.',countLimit:'이 종류의 작업이 이미 {count}개 있어요. 새로 만들기 전에 몇 개를 삭제해 주세요.', error:'작업을 저장하지 못했어요', recovery:'다른 버전에서 변경된 내용이 있어요. 현재 작업은 이 브라우저에 보존되어 있어요.', loading:'작업 불러오는 중…', mode:'작업 방식', more:'작업 메뉴', savedAt:'마지막 저장 {time}', unavailable:'저장 공간을 사용할 수 없어요. 변경 내용이 저장되지 않았어요.', tooLarge:'복구 저장 공간에 담기에는 작업이 너무 커요.', image:'이미지 작업', music:'음악 작업', voice:'음성 작업', motion:'동작 따라하기 작업', radio:'라디오 작업' },
});
registerMessages('composerWork', {
  en:{search:'Search works',noMatches:'No works match your search.',deleted:'Work deleted',restored:'Work restored',restoreFailed:'Work could not be restored'},
  ko:{search:'작업 검색',noMatches:'검색 조건에 맞는 작업이 없어요.',deleted:'작업을 삭제했어요',restored:'작업을 복원했어요',restoreFailed:'작업을 복원하지 못했어요'},
});
registerMessages('composerWork', {
  en: { pending:'Unsaved changes', retry:'Retry saving', recoveredCopy:'{title} — recovered', recovered:'Both versions are preserved. {count} recovered work(s) are available in Open saved work.', recoveryDetails:'Work save details', mergeLimit:'Both versions are preserved: your drafts in this browser and the other works on the server. There are too many saved works to combine them automatically.' },
  ko: { pending:'저장하지 않은 변경 내용', retry:'다시 저장', recoveredCopy:'{title} — 복구본', recovered:'두 버전을 모두 보존했어요. 저장한 작업 열기에서 복구본 {count}개를 확인할 수 있어요.', recoveryDetails:'작업 저장 안내', mergeLimit:'현재 초안은 이 브라우저에, 다른 작업은 서버에 보존되어 있어요. 저장한 작업이 너무 많아 자동으로 합칠 수 없어요.' },
});
registerMessages('composerWork', {
  en:{more:'Work options'},
  ko:{more:'작업 메뉴'},
});