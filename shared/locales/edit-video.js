import {registerMessages} from '../i18n.js';
registerMessages('editVideo',{
  en:{upscale4kScale:'4K needs 1–4× enlargement. Choose an input that fits this range; it will not be reduced silently.',upscaleInputLimit:'The edited input must contain at most 4 megapixels.',upscaleTargetUnavailable:'This engine does not support the selected output.'},
  ko:{upscale4kScale:'4K는 1~4배 확대할 수 있는 원본이 필요해요. 해당 크기의 영상을 선택하세요. 임의로 축소하지 않아요.',upscaleInputLimit:'편집된 입력 영상은 4메가픽셀 이하여야 해요.',upscaleTargetUnavailable:'이 엔진에서 선택한 출력을 지원하지 않아요.'}
});
registerMessages('editVideo',{
  en:{off:'Off',upscale:'Upscale'},
  ko:{off:'꺼짐',upscale:'업스케일'}
});
registerMessages('editVideo',{
  en:{sourceAudio:'Original audio',processed:'Rendered result',outline:'Outline',play:'Play',pause:'Pause'},
  ko:{sourceAudio:'원본 오디오',processed:'렌더링 결과',outline:'외곽선',play:'재생',pause:'일시 정지'}
});
registerMessages('editVideo',{en:{sourceTool:'Source'},ko:{sourceTool:'원본'}});
registerMessages('editVideo', {
  en: {
    title:'Video Editor', description:'Shape the picture. Add the finishing touches.',   assets:'Choose from assets', assetsHelp:'Edit a video already in your library.', file:'Open a video file', fileHelp:'Bring a local video into a new editing work.', saved:'Saved video edits', newWork:'New video edit', source:'Source video', chooseSource:'Choose a video', replaceSource:'Replace source', original:'Before', processed:'After',  stale:'Settings changed since this result was rendered.', sourceSize:'{width} × {height} · {duration} s', settings:'Edit settings', collapse:'Collapse settings', expand:'Expand settings', preview:'Render preview', export:'Export video', openAsset:'Open in Assets', download:'Download', save:'Save work', savedState:'Saved', unsaved:'Unsaved changes', saving:'Saving…', loading:'Loading video edits…', importing:'Importing video…',  uploadLimit:'Choose a video no larger than {size} MB.', error:'The request did not finish.', conflict:'This work changed in another window. Your current edits are preserved here.', reload:'Reload saved work', recovery:'An unsaved browser draft is available.', processing:'Rendering · {percent}%', queued:'Preparing render…', stopping:'Stopping…', stopped:'Render stopped.', stop:'Stop', complete:'Render complete',  previewRange:'Preview range', previewStart:'Start in edited video (s)', previewDuration:'Preview length (s)',  trim:'Clip range', start:'Start (s)', end:'End (s)', fullLength:'Blank uses the end of the source.',  frame:'Frame & crop', canvas:'Output frame',  portrait:'Portrait · 9:16', landscape:'Landscape · 16:9', square:'Square · 1:1', custom:'Custom', width:'Width', height:'Height', fit:'Fit', contain:'Fit with padding', cover:'Fill and crop', background:'Padding color', crop:'Crop source (%)', left:'Left', top:'Top',   letterbox:'Letterbox', enable:'Enabled',  color:'Color',  text:'Text', font:'Font', fontSize:'Size', x:'Horizontal (%)', y:'Vertical (%)',  watermark:'Watermark',      opacity:'Opacity (%)', captions:'Subtitles',   srt:'Timed subtitles (SRT)',      srtLimit:'Subtitle files must be UTF-8 SRT and at most 256 KB.',  brightness:'Brightness', contrast:'Contrast', saturation:'Saturation', gamma:'Gamma', match:'Match to a video',  reference:'Reference video', referenceFile:'Open reference file',  sourceTime:'Source frame (s)', referenceTime:'Reference frame (s)',  matching:'Comparing colors…',     audio:'Audio', mute:'Mute original audio', volume:'Gain (dB)', fadeIn:'Fade in (s)', fadeOut:'Fade out (s)', output:'Output', format:'Format', quality:'Quality', balanced:'Balanced', high:'High', compact:'Compact', fps:'Frame rate',  rename:'Rename work', name:'Work name', confirm:'Save', cancel:'Cancel', refresh:'Refresh', undo:'Undo', redo:'Redo', sourceMissing:'This video source is unavailable.', pendingSave:'The result is ready. Save it to Assets to keep an exported copy.', savedAsset:'Result saved to Assets.',   details:'Source details',   mediaError:'This browser could not play this media. Try downloading the result.',  savingFailed:'Work could not be saved. Your edits remain in this browser.'},
  ko: {
    title:'영상 편집', description:'화면을 다듬고, 완성에 필요한 요소를 더하세요.',   assets:'자산에서 선택', assetsHelp:'라이브러리에 있는 영상을 편집하세요.', file:'영상 파일 열기', fileHelp:'컴퓨터의 영상으로 새 편집 작업을 시작하세요.', saved:'저장한 영상 편집', newWork:'새 영상 편집', source:'원본 영상', chooseSource:'영상 선택', replaceSource:'원본 바꾸기', original:'보정 전', processed:'보정 후',  stale:'이 결과를 만든 뒤 설정이 변경됐어요.', sourceSize:'{width} × {height} · {duration}초', settings:'편집 설정', collapse:'설정 접기', expand:'설정 펼치기', preview:'미리보기 만들기', export:'영상 출력', openAsset:'자산에서 열기', download:'다운로드', save:'작업 저장', savedState:'저장됨', unsaved:'저장하지 않은 변경', saving:'저장 중…', loading:'영상 편집 작업을 읽고 있어요…', importing:'영상을 가져오고 있어요…',  uploadLimit:'{size}MB 이하의 영상을 선택하세요.', error:'요청을 완료하지 못했어요.', conflict:'다른 창에서 이 작업이 변경됐어요. 현재 편집 내용은 여기에 보존돼요.', reload:'저장된 작업 다시 읽기', recovery:'저장하지 않은 브라우저 초안이 있어요.', processing:'렌더링 중 · {percent}%', queued:'렌더링 준비 중…', stopping:'중지 중…', stopped:'렌더링을 중지했어요.', stop:'중지', complete:'렌더링 완료',  previewRange:'미리보기 구간', previewStart:'편집 영상 내 시작(초)', previewDuration:'미리보기 길이(초)',  trim:'사용 구간', start:'시작(초)', end:'끝(초)', fullLength:'비워두면 원본 끝까지 사용해요.',  frame:'화면 구성·크롭', canvas:'출력 화면',  portrait:'세로 · 9:16', landscape:'가로 · 16:9', square:'정사각 · 1:1', custom:'직접 설정', width:'가로', height:'세로', fit:'화면 맞춤', contain:'여백을 두고 맞추기', cover:'채우고 넘친 부분 자르기', background:'여백 색상', crop:'원본 크롭(%)', left:'왼쪽', top:'위쪽',   letterbox:'레터박스', enable:'사용',  color:'색상',  text:'내용', font:'글꼴', fontSize:'크기', x:'가로 위치(%)', y:'세로 위치(%)',  watermark:'워터마크',      opacity:'불투명도(%)', captions:'자막',   srt:'시간 지정 자막(SRT)',      srtLimit:'256KB 이하의 UTF-8 SRT 파일을 선택하세요.',  brightness:'밝기', contrast:'대비', saturation:'채도', gamma:'감마', match:'다른 영상에 색감 맞추기',  reference:'기준 영상', referenceFile:'기준 영상 파일 열기',  sourceTime:'원본 프레임(초)', referenceTime:'기준 프레임(초)',  matching:'색감을 비교하고 있어요…',     audio:'오디오', mute:'원본 소리 끄기', volume:'음량(dB)', fadeIn:'페이드인(초)', fadeOut:'페이드아웃(초)', output:'출력', format:'파일 형식', quality:'품질', balanced:'균형', high:'높음', compact:'작은 파일', fps:'프레임 레이트',  rename:'작업 이름 변경', name:'작업 이름', confirm:'저장', cancel:'취소', refresh:'새로고침', undo:'되돌리기', redo:'다시 실행', sourceMissing:'원본 영상을 사용할 수 없어요.', pendingSave:'결과가 준비됐어요. 출력본을 보관하려면 자산에 저장하세요.', savedAsset:'결과를 자산에 저장했어요.',   details:'원본 정보',   mediaError:'브라우저에서 재생하지 못했어요. 결과 파일을 내려받아 확인하세요.',  savingFailed:'작업을 저장하지 못했어요. 편집 내용은 이 브라우저에 남아 있어요.'}
});
registerMessages('editVideo',{
  en:{saveFolder:'Save folder',browseFolder:'Browse folder',trash:'Trash',activeWorks:'Video edits',restore:'Restore',deleteWorkHelp:'This removes the saved editing work. Original videos, imported source files and exported results in Assets are preserved.',deletePermanently:'Delete work permanently'},
  ko:{saveFolder:'저장 폴더',browseFolder:'폴더 선택',trash:'휴지통',activeWorks:'영상 편집 작업',restore:'복원',deleteWorkHelp:'저장된 편집 작업을 영구 삭제해요. 원본 영상·가져온 파일·자산에 저장한 출력 결과는 보존돼요.',deletePermanently:'작업 영구 삭제'}
});
registerMessages('editVideo',{
  en:{videoAssetsHelp:'Choose an available video from your library.',searchVideos:'Search videos',loadingVideos:'Loading videos…',openingVideo:'Opening video…',noVideos:'No videos available. Open a video file from your computer.',noMatchingVideos:'No videos match this search.',noAvailableVideos:'No available videos in a supported format on this page.',videoLoadFailed:'Videos could not be loaded.',videoOpenFailed:'The video could not be opened. Try again.'},
  ko:{videoAssetsHelp:'라이브러리에서 사용 가능한 영상을 선택하세요.',searchVideos:'영상 검색',loadingVideos:'영상 불러오는 중…',openingVideo:'영상 여는 중…',noVideos:'사용 가능한 영상이 없어요. 컴퓨터에서 영상 파일을 불러오세요.',noMatchingVideos:'검색에 맞는 영상이 없어요.',noAvailableVideos:'이 페이지에는 지원하는 형식의 영상이 없어요.',videoLoadFailed:'영상을 불러오지 못했어요.',videoOpenFailed:'영상을 열지 못했어요. 다시 시도하세요.'}
});
registerMessages('editVideo',{en:{processed:'Rendered result'},ko:{processed:'렌더링 결과'}});
registerMessages('editVideo',{
  en:{previewHelp:'About this preview',previewRange:'Preview range',timeline:'Clip timing'},
  ko:{previewHelp:'미리보기 안내',previewRange:'미리보기 구간',timeline:'클립 시간 편집'}
});
registerMessages('editVideo',{
  en:{original:'Original',durationShort:'Length',fileSize:'File',none:'None'},
  ko:{original:'원본',durationShort:'길이',fileSize:'파일',none:'없음'}
});
registerMessages('editVideo',{
  en:{upscaleSize:'Output size',upscaleChecking:'Checking engines…',upscaleUnavailable:'Prepare the selected engine.',upscaleEnvironment:'Choose a ComfyUI environment.',upscaleModels:'Model files',upscaleHelp:'Applied after your other edits. Audio is preserved.',upscaleLimit:'This size or range exceeds the selected engine limits.',upscaleAlign:'RTX VSR output dimensions must be divisible by 8.'},
  ko:{upscaleSize:'최종 크기',upscaleChecking:'엔진 확인 중…',upscaleUnavailable:'선택한 엔진을 준비하세요.',upscaleEnvironment:'ComfyUI 환경을 선택하세요.',upscaleModels:'모델 파일',upscaleHelp:'다른 편집 다음에 적용해요. 오디오는 유지돼요.',upscaleLimit:'이 크기 또는 구간은 선택한 엔진의 처리 한도를 초과해요.',upscaleAlign:'RTX VSR 출력 가로·세로는 8의 배수여야 해요.'}
});
registerMessages('editVideo',{
  en:{waveformPreparing:'Preparing waveform',waveformUnavailable:'Waveform unavailable',audioWaveform:'Measured original audio · gain and fades are previewed'},
  ko:{waveformPreparing:'파형 준비 중',waveformUnavailable:'파형 사용 불가',audioWaveform:'원본 오디오 파형 · 볼륨·페이드 근사 표시'}
});
registerMessages('editVideo',{
  en:{previewLimit:'Max 30 s',previewRange:'Preview range'},
  ko:{previewLimit:'최대 30초',previewRange:'미리보기 구간'}
});