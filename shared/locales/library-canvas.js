import { registerMessages } from '../../shared/i18n.js';

registerMessages('libraryFilm', {
  en: {
    title: 'Films', crumb: 'Library · Film', open: 'Open film', loading: 'Loading…', none: 'Nothing here.', noCanvases: 'No film has made anything yet.',
    failed: 'This could not be read. Try again.', more: 'Show more', close: 'Close', back: 'Back to the film', toCanvases: 'All films', openAsset: 'Open in the library', untitled: 'Untitled film', unnamed: 'No name',
    far: 'From far away', everything: 'Everything it made', takes: 'See {n} past tries', sound: 'Sound', sec: 's',
    fact_film: 'Finished film', fact_cut: '{n} cuts', fact_person: '{n} people', fact_place: '{n} places', fact_prop: '{n} props', fact_picture: '{n} pictures', fact_sound: '{n} sounds', things: '{n} things',
    fact_cut_1: '{n} cut', fact_person_1: '{n} person', fact_place_1: '{n} place', fact_prop_1: '{n} prop', fact_picture_1: '{n} picture', fact_sound_1: '{n} sound', things_1: '{n} thing', poster_film: 'Finished film',
    tag_film: 'Finished film', tag_cuts: 'Not joined yet · cuts in their order', tag_stills: 'Pictures only', tag_none: 'No video made yet',
    line_film: 'The {n} cuts this film is made of', line_cuts: '{n} cuts, played in their order', line_film_1: 'The {n} cut this film is made of', line_cuts_1: '{n} cut', cutOf: '{at} / {n} · {s}s',
    madeFrom: 'What made this cut', madeNone: 'Made with nothing wired into it', role_place: 'Place', role_person: 'Person', role_prop: 'Prop', role_picture: 'Picture',
    hint_canvas: 'Wheel · ↑↓ another film', hint_cut: '←→ cut', hint_pause: 'Space pause',
    search: 'Find a film', farSay: 'Choose a film and it plays where it stands.', other: 'Made while working outside the films',
    order_created: 'Newest', order_updated: 'Last changed', order_name: 'Name', order_most: 'Most things', used: 'In use now', discarded: 'Past tries', foldBack: 'All cards', foldSay: 'Tries are kept by the card they were made for. To clear them at once, open the film and press Tidy up.',
    kind_film: 'Finished film', kind_person: 'People', kind_place: 'Places', kind_prop: 'Props', kind_cut: 'Cuts', kind_picture: 'Pictures', kind_sound: 'Sound', kind_take: 'Passed-over takes',
    previous: 'Previous', next: 'Next', pick: 'Choose', pickSay: 'Click things to choose · Shift-click takes everything between', pickedMany: '{n} chosen', pickDelete: 'Delete', pickAll: 'All shown', pickStop: 'Done',
    section_canvasLeft: 'Left from deleted films', section_setStudio: 'Set studio', section_film: 'Film takes', section_legacy: 'Earlier work', section_test: 'Tests', section_internal: 'Working files'
  },
  ko: {
    title: '필름', crumb: '라이브러리 · 필름', open: '영화 열기', loading: '불러오는 중…', none: '여기에는 아무것도 없습니다.', noCanvases: '아직 무언가를 만든 영화가 없습니다.',
    failed: '읽지 못했습니다. 다시 시도해 주세요.', more: '더 보기', close: '닫기', back: '영화로 돌아가기', toCanvases: '영화 전체', openAsset: '라이브러리에서 열기', untitled: '이름 없는 영화', unnamed: '이름 없음',
    far: '멀리서 보기', everything: '만든 것 전부', takes: '지난 시도 {n} 보기', sound: '소리', sec: '초',
    fact_film: '완성 영화', fact_cut: '컷 {n}', fact_person: '인물 {n}', fact_place: '장소 {n}', fact_prop: '소품 {n}', fact_picture: '그림 {n}', fact_sound: '소리 {n}', things: '{n}개',
    fact_cut_1: '컷 {n}', fact_person_1: '인물 {n}', fact_place_1: '장소 {n}', fact_prop_1: '소품 {n}', fact_picture_1: '그림 {n}', fact_sound_1: '소리 {n}', things_1: '{n}개', poster_film: '완성 영화',
    tag_film: '완성 영화', tag_cuts: '아직 잇지 않음 · 컷을 순서대로', tag_stills: '그림만 있는 영화', tag_none: '아직 만든 영상 없음',
    line_film: '이 영화를 이룬 컷 {n}', line_cuts: '컷 {n} · 순서대로 이어 봅니다', line_film_1: '이 영화를 이룬 컷 {n}', line_cuts_1: '컷 {n}', cutOf: '{at} / {n} · {s}초',
    madeFrom: '이 컷을 만든 것', madeNone: '이어진 재료 없이 만든 컷', role_place: '장소', role_person: '인물', role_prop: '소품', role_picture: '그림',
    hint_canvas: '휠 · ↑↓ 다른 영화', hint_cut: '←→ 컷', hint_pause: 'Space 멈춤',
    search: '영화 찾기', farSay: '영화를 고르면 그 자리에서 상영됩니다.', other: '영화 밖에서 작업하며 나온 것',
    order_created: '최근 만든 순', order_updated: '최근 수정 순', order_name: '이름순', order_most: '많은 순', used: '지금 쓰는 것', discarded: '지난 시도', foldBack: '카드 전체', foldSay: '카드마다 모아 두었습니다. 한 번에 치우려면 영화를 열고 정리를 누르세요.',
    kind_film: '완성 영화', kind_person: '인물', kind_place: '장소', kind_prop: '소품', kind_cut: '컷', kind_picture: '그림', kind_sound: '소리', kind_take: '채택되지 않은 시도',
    previous: '이전', next: '다음', pick: '고르기', pickSay: '눌러 고르세요 · Shift를 누른 채 누르면 사이의 것까지', pickedMany: '{n}개 고름', pickDelete: '지우기', pickAll: '보이는 것 모두', pickStop: '끝내기',
    section_canvasLeft: '지운 영화에서 남은 것', section_setStudio: '세트 스튜디오', section_film: '영화 테이크', section_legacy: '이전 작업', section_test: '시험', section_internal: '작업 파일'
  }
});
