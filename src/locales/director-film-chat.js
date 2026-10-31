import {registerMessages} from '../i18n.js';

registerMessages('directorFilmChat', {
  en: {
    title:'Director chat', preview:'Connection preview', scope:'Connect an AI to this film and discuss its saved materials. Film generation is not enabled in this preview.',
    provider:'Director AI', connect:'Connect', connecting:'Connecting…', connected:'Connected to {provider}', noConnection:'Choose an installed, signed-in AI to connect this film.',
    unavailable:'Setup or sign-in needed', unsupported:'Not supported in this preview', unsupportedProvider:'{provider} is not supported in this Director preview yet.', login:'Sign in to this AI in SYNAVIQUE before connecting.', missing:'Install and sign in to a supported AI in SYNAVIQUE first.',
    loading:'Loading this film’s conversation…', empty:'Your conversation with the director will appear here.', prompt:'Discuss this film', placeholder:'Ask about this film or its saved materials…',
    send:'Send', stop:'Stop', stopping:'Stop requested. Waiting for the AI to finish…', working:'Responding', stopped:'Stopped', failed:'Failed', complete:'Saved',
    you:'You', system:'Director', refresh:'Refresh conversation', latest:'Latest message', reconnect:'Reconnect', reconnecting:'Connection interrupted. Reconnecting to this conversation…', offline:'Live connection is unavailable. Reconnect to check saved messages.',
    error:'Could not read this conversation.', timeout:'The saved conversation took too long to load. Try refreshing it.', limited:'Too many requests. Wait before checking this conversation again.', unauthorized:'The AI connection needs attention. Check its sign-in status in SYNAVIQUE.',
    unconfirmed:'The request was not confirmed. Saved messages are being checked; it will not be sent again automatically.', blocked:'This request is still unconfirmed. Check the saved conversation before sending another message.',
    approval:'Approval needed', question:'Your answer is needed', allow:'Allow once', deny:'Deny', answer:'Send answer', skip:'Skip', once:'This call only. No permanent allow rule is saved.',
    choose:'Choose an answer…', type:'Type your answer', required:'Answer every question or skip this request.', sending:'Sending…',
    copy:'Copy code', code:'Code', table:'Table', image:'Image', copied:'Copied', copyFailed:'Copy unavailable', deleted:'This film is in Trash. Restore it before using its chat.'
  },
  ko: {
    title:'감독과 대화', preview:'연결 미리보기', scope:'이 작품에 AI를 연결하고 저장 자료를 함께 확인해 보세요. 이번 미리보기에서는 영상 생성을 실행하지 않아요.',
    provider:'감독 AI', connect:'연결', connecting:'연결 중…', connected:'{provider} 연결됨', noConnection:'설치와 로그인이 끝난 AI를 선택해 이 작품에 연결하세요.',
    unavailable:'설치·로그인 필요', unsupported:'이번 미리보기에서 미지원', unsupportedProvider:'이번 감독 연결 미리보기에서는 아직 {provider}를 지원하지 않아요.', login:'연결하기 전에 시나비크에서 해당 AI에 로그인해 주세요.', missing:'시나비크에서 지원 AI를 설치하고 로그인해 주세요.',
    loading:'이 작품의 대화를 읽고 있어요…', empty:'감독과 나눈 대화가 여기에 표시돼요.', prompt:'이 작품에 대해 이야기하기', placeholder:'이 작품이나 저장된 자료에 대해 물어보세요…',
    send:'보내기', stop:'중지', stopping:'중지를 요청했어요. AI가 종료될 때까지 기다려 주세요…', working:'답변 중', stopped:'중지됨', failed:'실패', complete:'저장됨',
    you:'나', system:'감독', refresh:'대화 새로고침', latest:'최신 메시지', reconnect:'다시 연결', reconnecting:'연결이 끊어졌어요. 이 대화에 다시 연결하고 있어요…', offline:'실시간 연결을 사용할 수 없어요. 다시 연결해 저장된 대화를 확인해 주세요.',
    error:'대화를 읽지 못했어요.', timeout:'저장된 대화를 읽는 데 시간이 걸려요. 새로고침해 주세요.', limited:'요청이 많아 잠시 제한됐어요. 기다린 뒤 대화를 다시 확인해 주세요.', unauthorized:'AI 연결 확인이 필요해요. 시나비크에서 로그인 상태를 확인해 주세요.',
    unconfirmed:'요청 접수 여부를 확인하지 못했어요. 저장된 대화를 확인하며, 요청을 자동으로 다시 보내지 않아요.', blocked:'이 요청의 접수 여부가 아직 확인되지 않았어요. 다른 메시지를 보내기 전에 저장된 대화를 확인해 주세요.',
    approval:'실행 승인 요청', question:'답변이 필요해요', allow:'이번 호출만 허용', deny:'거부', answer:'답변 보내기', skip:'건너뛰기', once:'이번 호출에만 적용하며 영구 허용 규칙은 저장하지 않아요.',
    choose:'답변 선택…', type:'답변 입력', required:'각 질문에 답하거나 이 요청을 건너뛰세요.', sending:'전달 중…',
    copy:'코드 복사', code:'코드', table:'표', image:'이미지', copied:'복사됨', copyFailed:'복사할 수 없어요', deleted:'휴지통에 있는 작품이에요. 복원한 뒤 대화를 이용해 주세요.'
  }
});
