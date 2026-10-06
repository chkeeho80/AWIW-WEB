import {registerMessages} from '../i18n.js';

registerMessages('resources', {
  en: {
    title:'This PC', region:'PC resources', collapse:'Collapse resource monitor', expand:'Expand resource monitor',
    loading:'Reading resources…', live:'Live', stale:'Last reading', unavailable:'Resources unavailable',
    sampled:'Measured at {time}', gpuUnavailable:'GPU readings unavailable', selectGpu:'Select GPU',
    elevated:'Memory usage is elevated', high:'Memory nearly full', memory:'Memory',
    utilization:'{resource} utilization: {value}', elevatedUtilization:'High utilization', highUtilization:'Near full utilization',
    details:'PC resources: {values}',
  },
  ko: {
    title:'내 PC', region:'PC 리소스', collapse:'리소스 모니터 접기', expand:'리소스 모니터 펼치기',
    loading:'리소스 확인 중…', live:'실시간', stale:'마지막 측정값', unavailable:'리소스 확인 불가',
    sampled:'{time} 측정', gpuUnavailable:'GPU 정보 확인 불가', selectGpu:'GPU 선택',
    elevated:'메모리 사용량 높음', high:'메모리가 거의 가득 참', memory:'메모리',
    utilization:'{resource} 사용률: {value}', elevatedUtilization:'사용률 높음', highUtilization:'최대 사용률에 가까움',
    details:'PC 리소스: {values}',
  },
});
