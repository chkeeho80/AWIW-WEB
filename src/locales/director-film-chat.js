import {registerMessages} from '../i18n.js';

registerMessages('directorFilmChat', {
  en: {
    retryRequest:'Check the same request again', title:'Director chat', about:'About this chat', resizeChat:'Resize director chat', resizeChatHint:'Drag to resize the chat · Double-click to reset', preview:'Film workspace', scope:'Plan, create and review this film with your director AI. Shared Composers handle media production. Messages sent during a response wait in this film’s queue; existing permissions and approvals still apply.',
    provider:'Director AI', connect:'Connect', connecting:'Connecting…', connected:'Connected to {provider}', noConnection:'Choose an installed, signed-in AI to connect this film.',
    unavailable:'Setup or sign-in needed', unsupported:'Not supported in this preview', unsupportedProvider:'{provider} is not supported in this Director preview yet.', login:'Sign in to this AI in SYNAVIQUE before connecting.', missing:'Install and sign in to a supported AI in SYNAVIQUE first.',
    loading:'Loading this film’s conversation…', empty:'Your conversation with the director will appear here.', prompt:'Talk to your director', placeholder:'Ask about this film, request a change or continue production…',
    send:'Send', stop:'Stop', stopping:'Stop requested. Waiting for the AI to finish…', working:'Responding', stopped:'Stopped', failed:'Failed', complete:'Saved',
    you:'You', system:'Director', refresh:'Refresh conversation', latest:'Latest message', reconnect:'Reconnect', reconnecting:'Connection interrupted. Reconnecting to this conversation…', offline:'Live connection is unavailable. Reconnect to check saved messages.',
    error:'Could not read this conversation.', timeout:'The saved conversation took too long to load. Try refreshing it.', limited:'Too many requests. Wait before checking this conversation again.', unauthorized:'The AI connection needs attention. Check its sign-in status in SYNAVIQUE.',
    unconfirmed:'The request was not confirmed. Saved messages are being checked; it will not be sent again automatically.', blocked:'This request is still unconfirmed. Check the saved conversation before sending another message.',
    approval:'Approval needed', question:'Your answer is needed', allow:'Allow once', deny:'Deny', answer:'Send answer', skip:'Skip', once:'This call only. No permanent allow rule is saved.',
    choose:'Choose an answer…', type:'Type your answer', required:'Answer every question or skip this request.', sending:'Sending…',
    copy:'Copy code', code:'Code', table:'Table', image:'Image', copied:'Copied', copyFailed:'Copy unavailable', deleted:'This film is in Trash. Restore it before using its chat.',
    mapTitle:'Production map', savedView:'Saved results & history', showChat:'Open director chat', hideChat:'Hide director chat', detailsTitle:'Selected material', inspectionRecords:'Inspection records', selectMaterial:'Select a material on the map to inspect it and discuss that exact item.',
    expandMedia:'View larger', closeMedia:'Close preview', mediaError:'Preview unavailable. The original record is preserved.',
    refreshMap:'Refresh map', fitMap:'Fit', resetMap:'Reset', zoomIn:'Zoom in', zoomOut:'Zoom out', emptyMap:'Saved production materials will appear here.', mapHelp:'Drag to move · Scroll to zoom · Select a card to inspect its exact material',
    canvasLoading:'Loading production materials…', canvasError:'Could not load this film’s production map.', canvasTimeout:'The production map took too long to load. Refresh to try again.', selectionChanged:'This material changed since you selected it. The previous selection is preserved.', selectCurrent:'Select current version', focusMaterial:'Focus on map', discussMaterial:'Discuss in chat',
    kind_request:'Request', kind_story:'Story', kind_reference:'Reference', kind_shot:'Scene plan', kind_take:'Generated clip', kind_sound:'Sound', kind_assembly:'Assembly', kind_result:'Result', kind_other:'Material', kind_evidence:'Inspection evidence', kind_review:'Saved review', kind_decision:'Direction decision', savedReviewUnverified:'This is a retained review record. Its validity for the current material has not been rechecked.',
    wholeFilm:'Whole film', discussTarget:'Discussing: {title}', clearTarget:'Discuss whole film', targetChanged:'The selected material changed. Select its current version or discuss the whole film.',
    queueMessage:'Add to queue', queuedNotice:'Your message was saved to this film’s queue.', queueTitle:'Message queue', queue_accepted:'Queued', queue_queued:'Queued', queue_reviewing:'Working', queue_reviewed:'Handled', queue_needs_review:'Needs review', queue_paused:'Paused', queue_dismissed:'Dismissed', queue_error:'Request failed', resumeQueue:'Resume request', resumeSelected:'Review selected material', dismissQueue:'Dismiss', queueLimit:'The message queue is full. Resume or dismiss a waiting message first.', queueTarget:'Saved target: {title}'
  },
  ko: {
    retryRequest:'같은 요청 다시 확인', title:'감독과 대화', about:'대화 도움말', resizeChat:'감독 대화 너비 조절', resizeChatHint:'드래그로 대화 너비 조절 · 두 번 눌러 기본 너비로', preview:'작품 제작 공간', scope:'감독 AI와 이 작품을 기획·제작하고 확인하세요. 미디어 제작에는 공통 컴포저를 사용해요. 응답 중 보낸 메시지는 이 작품의 대기열에 저장되며 기존 권한과 실행 승인은 그대로 적용돼요.',
    provider:'감독 AI', connect:'연결', connecting:'연결 중…', connected:'{provider} 연결됨', noConnection:'설치와 로그인이 끝난 AI를 선택해 이 작품에 연결하세요.',
    unavailable:'설치·로그인 필요', unsupported:'이번 미리보기에서 미지원', unsupportedProvider:'이번 감독 연결 미리보기에서는 아직 {provider}를 지원하지 않아요.', login:'연결하기 전에 시나비크에서 해당 AI에 로그인해 주세요.', missing:'시나비크에서 지원 AI를 설치하고 로그인해 주세요.',
    loading:'이 작품의 대화를 읽고 있어요…', empty:'감독과 나눈 대화가 여기에 표시돼요.', prompt:'감독에게 이야기하기', placeholder:'작품에 대해 묻거나 수정·제작 이어가기를 요청하세요…',
    send:'보내기', stop:'중지', stopping:'중지를 요청했어요. AI가 종료될 때까지 기다려 주세요…', working:'답변 중', stopped:'중지됨', failed:'실패', complete:'저장됨',
    you:'나', system:'감독', refresh:'대화 새로고침', latest:'최신 메시지', reconnect:'다시 연결', reconnecting:'연결이 끊어졌어요. 이 대화에 다시 연결하고 있어요…', offline:'실시간 연결을 사용할 수 없어요. 다시 연결해 저장된 대화를 확인해 주세요.',
    error:'대화를 읽지 못했어요.', timeout:'저장된 대화를 읽는 데 시간이 걸려요. 새로고침해 주세요.', limited:'요청이 많아 잠시 제한됐어요. 기다린 뒤 대화를 다시 확인해 주세요.', unauthorized:'AI 연결 확인이 필요해요. 시나비크에서 로그인 상태를 확인해 주세요.',
    unconfirmed:'요청 접수 여부를 확인하지 못했어요. 저장된 대화를 확인하며, 요청을 자동으로 다시 보내지 않아요.', blocked:'이 요청의 접수 여부가 아직 확인되지 않았어요. 다른 메시지를 보내기 전에 저장된 대화를 확인해 주세요.',
    approval:'실행 승인 요청', question:'답변이 필요해요', allow:'이번 호출만 허용', deny:'거부', answer:'답변 보내기', skip:'건너뛰기', once:'이번 호출에만 적용하며 영구 허용 규칙은 저장하지 않아요.',
    choose:'답변 선택…', type:'답변 입력', required:'각 질문에 답하거나 이 요청을 건너뛰세요.', sending:'전달 중…',
    copy:'코드 복사', code:'코드', table:'표', image:'이미지', copied:'복사됨', copyFailed:'복사할 수 없어요', deleted:'휴지통에 있는 작품이에요. 복원한 뒤 대화를 이용해 주세요.',
    mapTitle:'제작 지도', savedView:'저장 결과·이력', showChat:'감독 대화 열기', hideChat:'감독 대화 접기', detailsTitle:'선택한 자료', inspectionRecords:'확인·검수 기록', selectMaterial:'지도에서 자료를 선택하면 상세 내용을 확인하고 그 자료에 대해 이야기할 수 있어요.',
    expandMedia:'크게 보기', closeMedia:'미리보기 닫기', mediaError:'미리보기를 열지 못했어요. 원래 기록은 보존돼요.',
    refreshMap:'지도 새로고침', fitMap:'전체 보기', resetMap:'초기 위치', zoomIn:'확대', zoomOut:'축소', emptyMap:'저장된 제작 자료가 여기에 표시돼요.', mapHelp:'드래그로 이동 · 스크롤로 확대·축소 · 자료 카드를 선택해 정확한 내용을 확인하세요',
    canvasLoading:'제작 자료를 읽고 있어요…', canvasError:'이 작품의 제작 지도를 읽지 못했어요.', canvasTimeout:'제작 지도를 읽는 데 시간이 걸려요. 새로고침해 주세요.', selectionChanged:'선택한 뒤 이 자료가 변경됐어요. 이전 선택은 그대로 보존돼요.', selectCurrent:'현재 버전 선택', focusMaterial:'지도에서 보기', discussMaterial:'대화에서 검토',
    kind_request:'요청', kind_story:'이야기', kind_reference:'참조 소재', kind_shot:'장면 계획', kind_take:'생성 클립', kind_sound:'소리', kind_assembly:'조립본', kind_result:'결과', kind_other:'자료', kind_evidence:'확인 자료', kind_review:'저장된 검수', kind_decision:'연출 판단', savedReviewUnverified:'보존된 검수 기록이에요. 현재 소재에도 유효한지는 다시 확인하지 않았어요.',
    wholeFilm:'작품 전체', discussTarget:'대화 대상: {title}', clearTarget:'작품 전체 이야기하기', targetChanged:'선택한 자료가 변경됐어요. 현재 버전을 선택하거나 작품 전체로 대화 대상을 바꿔 주세요.',
    queueMessage:'대기열에 넣기', queuedNotice:'메시지를 이 작품의 대기열에 저장했어요.', queueTitle:'대화 대기열', queue_accepted:'접수됨', queue_queued:'대기 중', queue_reviewing:'진행 중', queue_reviewed:'처리됨', queue_needs_review:'재확인 필요', queue_paused:'일시중지', queue_dismissed:'취소됨', queue_error:'요청 실패', resumeQueue:'요청 재개', resumeSelected:'선택한 자료 검토', dismissQueue:'취소', queueLimit:'대화 대기열이 가득 찼어요. 대기 메시지를 재개하거나 취소해 주세요.', queueTarget:'저장된 대상: {title}'
  }
});
