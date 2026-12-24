// One closed vocabulary for the pattern view, room controls and writer hints.
// The source is part of each topic. An adjustment is not a pixel measurement.
export const styleValues={
  warmer:['더 따뜻하게','Warmer tones'],cooler:['더 차갑게','Cooler tones'],
  warmPalette:['따뜻한 색 위주','Mostly warm colors'],coolPalette:['차가운 색 위주','Mostly cool colors'],
  strongerContrast:['대비 높임','More contrast'],softerContrast:['대비 낮춤','Less contrast'],
  richerColor:['채도 높임','More saturation'],mutedColor:['채도 낮춤','Less saturation'],
  brighter:['더 밝게','Brighter'],dimmer:['더 어둡게','Darker'],
  backlight:['역광','Backlighting'],diffuse:['부드러운 빛','Soft light'],hardLight:['강한 직사광','Hard light'],
  fullBody:['전신 구도','Full body'],closeUp:['클로즈업','Close-up'],wideShot:['원경','Wide shot'],
  staticCamera:['고정 카메라','Static camera'],slowCamera:['느린 카메라 이동','Slow camera movement'],fastCamera:['빠른 카메라 이동','Fast camera movement'],
  build:['점차 고조','Gradual build'],fade:['점차 잦아듦','Gradual fade'],even:['일정한 강도','Steady intensity'],
};
const field=(domain,control,source,ko,en,...values)=>({domain,control,source,ko,en,values});
export const styleFields={
  photoBrightness:field('image','brightness','edit','사진 보정 · 노출과 밝기','Photo edits · exposure and brightness','brighter','dimmer'),
  photoTemperature:field('image','temperature','edit','사진 보정 · 색온도','Photo edits · temperature','warmer','cooler'),
  photoContrast:field('image','contrast','edit','사진 보정 · 대비','Photo edits · contrast','strongerContrast','softerContrast'),
  photoSaturation:field('image','saturation','edit','사진 보정 · 채도','Photo edits · saturation','richerColor','mutedColor'),
  videoBrightness:field('video','brightness','edit','영상 보정 · 밝기','Video edits · brightness','brighter','dimmer'),
  videoContrast:field('video','contrast','edit','영상 보정 · 대비','Video edits · contrast','strongerContrast','softerContrast'),
  videoSaturation:field('video','saturation','edit','영상 보정 · 채도','Video edits · saturation','richerColor','mutedColor'),
  pickedImagePalette:field('image','temperature','sample','고른 이미지 · 표본 색감','Picked images · sampled colors','warmPalette','coolPalette'),
  pickedVideoPalette:field('video','temperature','sample','고른 영상 · 표본 색감','Picked clips · sampled colors','warmPalette','coolPalette'),
  pickedLighting:field('video','lighting','prompt','고른 영상 · 조명 지시','Picked clips · lighting cue','backlight','diffuse','hardLight'),
  pickedShot:field('video','shot','prompt','고른 영상 · 구도 지시','Picked clips · shot cue','fullBody','closeUp','wideShot'),
  pickedMotion:field('video','motion','prompt','고른 영상 · 카메라 지시','Picked clips · camera cue','staticCamera','slowCamera','fastCamera'),
  pickedMusicArc:field('music','arc','prompt','고른 음악 · 강약 지시','Picked music · dynamics cue','build','fade','even'),
};
