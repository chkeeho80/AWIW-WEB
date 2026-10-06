// Explicit, local-only authoring helper. It never submits a Civitai draft.
// node scripts/create-studio-article-example.mjs http://127.0.0.1:4173 image_ID
import { mkdir, writeFile } from 'node:fs/promises';

const [server, imageId] = process.argv.slice(2);
const origin = new URL(server || 'http://127.0.0.1:4173');
if (origin.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(origin.hostname) || !/^image_[a-zA-Z0-9_-]+$/.test(imageId || '')) throw new Error('Provide a loopback AWIW server and an indexed Gallery image ID.');
const request = async (path, body) => {
  const response = await fetch(new URL('/api/civitai/studio' + path, origin), { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1', Origin: origin.origin }, body: JSON.stringify(body) });
  const value = await response.json();
  if (!response.ok) throw new Error(value.error?.message || 'Local draft request failed.');
  return value;
};
const content = [
  '# H1 · 가장 큰 제목',
  '이 문서는 아티클 도구 모음을 하나씩 확인하는 로컬 예제입니다. 아래 내용을 직접 고치면서 서식과 이미지 크기를 시험할 수 있습니다.',
  '## H2 · 두 번째 크기의 제목',
  '### H3 · 세 번째 크기의 제목',
  '**B · 굵게 표시한 문장입니다.**',
  '*I · 기울임으로 표시한 문장입니다.*',
  '~~S · 취소선으로 표시한 문장입니다.~~',
  '`</> · 짧은 코드나 설정값을 표시하는 인라인 코드입니다.`',
  '- 글머리 목록의 첫 번째 항목\n- 두 번째 항목\n  - 들여쓴 하위 항목',
  '1. 번호 목록의 첫 번째 단계\n2. 두 번째 단계\n3. 세 번째 단계',
  '> 인용 · 설명이나 다른 문장을 따로 구분해서 보여줍니다.\n> 여러 줄도 같은 인용 영역에 들어갑니다.',
  '[Link · Civitai 링크 예제](https://civitai.com/)',
  'Unlink · 링크를 제거하면 이처럼 일반 문장으로 남습니다. 위 링크 안에 커서를 놓고 Unlink를 눌러 직접 확인할 수 있습니다.',
  '```json\n{\n  "example": "여러 줄 코드 블록",\n  "steps": 30,\n  "cfg": 6.5\n}\n```',
  '구분선 · 아래 가로선은 툴바의 Divider로 넣는 구분선입니다.',
  '---',
  '## Insert image · 본문 이미지',
  '너비 240px 예제입니다. 이미지를 누르면 Width 입력칸과 크기 조절 핸들이 나타납니다. 비율은 유지됩니다.',
  `![240px 크기 조절 예제](gallery:${imageId}#width=240)`,
  '같은 이미지를 너비 360px로 한 번 더 넣었습니다. 각 위치의 크기는 따로 저장됩니다. Reset은 자동 크기로 돌립니다.',
  `![360px 크기 조절 예제](gallery:${imageId}#width=360)`,
  '## Undo / Redo · 편집을 되돌리고 다시 적용하기',
  '이 문장을 수정한 뒤 Undo를 눌러 되돌리고 Redo로 다시 적용해 보세요. 실행 취소는 지금 편집 중인 기록에 적용됩니다.',
  '## 커버와 본문은 별개',
  '오른쪽 Cover image는 커버 한 장을 지정하는 곳입니다. 커버를 바꿔도 위에 삽입한 본문 이미지는 바뀌지 않습니다. 본문 이미지를 더 넣으려면 툴바의 Insert image를 사용하세요.',
].join('\n\n');

let draft = await request('/drafts', { kind: 'article', title: '아티클 서식 예제 · AWIW Studio' });
draft = await request('/drafts/' + draft.id + '/cover', { revision: draft.revision, imageId });
draft = await request('/drafts/' + draft.id, { revision: draft.revision, content, tags: ['awiw', 'example'], rating: 'PG' });
await mkdir(new URL('../.development/runs/', import.meta.url), { recursive: true });
await writeFile(new URL('../.development/runs/studio-article-example.json', import.meta.url), JSON.stringify({ id: draft.id, title: draft.title, imageId, revision: draft.revision, url: new URL('/#civitai/studio', origin).href }, null, 2));
console.log(JSON.stringify({ id: draft.id, title: draft.title, state: draft.state, imageCount: draft.images.length, coverId: draft.coverId }));
