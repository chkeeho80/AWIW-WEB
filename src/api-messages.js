import { getLocale } from './i18n.js';

const korean = new Map([
  ['A JSON request is required.', 'JSON 요청이 필요합니다.'],
  ['The request is too large.', '요청 내용이 너무 큽니다.'],
  ['A valid JSON object is required.', '올바른 JSON 객체가 필요합니다.'],
  ['The request was interrupted.', '요청이 중단되었습니다.'],
  ['Only requests from this local app are allowed.', '이 로컬 앱에서 보낸 요청만 허용됩니다.'],
  ['The AWIW request header is required.', 'AWIW 요청 헤더가 필요합니다.'],
  ['Enter the full folder path.', '폴더의 전체 경로를 입력해주세요.'],
  ['The page range is invalid.', '페이지 범위가 올바르지 않습니다.'],
  ['The model could not be found.', '모델을 찾을 수 없습니다.'],
  ['No local preview is available.', '로컬 미리보기가 없습니다.'],
  ['The request failed. Check the local server.', '요청을 처리하지 못했습니다. 로컬 서버 상태를 확인해주세요.'],
  ['The path is not a folder.', '폴더가 아닌 경로입니다.'],
  ['Permission to read this folder was denied.', '이 폴더를 읽을 권한이 없습니다.'],
  ['The folder could not be found or read.', '폴더를 찾거나 읽을 수 없습니다.'],
  ['The model folder is not registered.', '등록되지 않은 모델 폴더입니다.'],
  ['Choose an absolute model folder path.', '모델 폴더의 전체 경로를 입력해주세요.'],
  ['Choose a real directory without symbolic links or junctions.', '심볼릭 링크나 정션이 아닌 실제 폴더를 선택해주세요.'],
  ['This folder overlaps an already registered model folder.', '이미 등록한 폴더이거나 등록 폴더와 상위·하위 경로가 겹칩니다.'],
  ['This folder already has an active scan or hash.', '이 폴더의 스캔 또는 해시 계산이 진행 중입니다.'],
  ['Wait for this folder scan or hash before removing it.', '폴더 스캔 또는 해시 계산이 끝난 뒤 등록을 해제해주세요.'],
  ['The registered folder changed or resolves through a symbolic link.', '등록 폴더가 바뀌었거나 심볼릭 링크를 가리킵니다.'],
  ['The file is outside its registered folder.', '파일이 등록 폴더 밖에 있습니다.'],
  ['The model is not indexed.', '색인에 없는 모델입니다.'],
  ['Only a confirmed missing model can be removed from the library. Scan its folder first.', '파일 없음이 확인된 모델만 기록을 제거할 수 있습니다. 폴더를 먼저 스캔해주세요.'],
  ['Restore this quarantined model in Recovery before removing its record.', '기록을 제거하기 전에 복구함에서 격리된 모델을 복원해주세요.'],
  ['Restore this quarantined model or complete file recovery in Recovery before removing its record.', '기록을 제거하기 전에 복구함에서 격리된 모델을 복원하거나 파일 복구를 완료해주세요.'],
  ['The recorded model path is outside its registered folder.', '기록된 모델 경로가 등록 폴더 밖에 있습니다.'],
  ['The model location cannot be verified. Scan its folder again.', '모델 파일의 위치를 확인할 수 없습니다. 폴더를 다시 스캔해주세요.'],
  ['The model file exists again. Scan its folder to restore it to the library.', '모델 파일이 다시 존재합니다. 폴더를 스캔하면 라이브러리에 반영됩니다.'],
  ['Scan this folder successfully before hashing the file.', '폴더 스캔을 완료한 뒤 해시를 계산해주세요.'],
  ['The file changed before hashing. Scan the folder again.', '해시 계산 전에 파일이 바뀌었습니다. 폴더를 다시 스캔해주세요.'],
  ['The file changed. Scan the folder again.', '파일이 바뀌었습니다. 폴더를 다시 스캔해주세요.'],
  ['The file changed during hashing. Scan the folder again.', '해시 계산 중 파일이 바뀌었습니다. 폴더를 다시 스캔해주세요.'],
  ['The file changed while its metadata was being read.', '메타데이터를 읽는 동안 파일이 바뀌었습니다.'],
  ['The safetensors header must be between 2 bytes and 8 MiB.', 'safetensors 헤더가 지원하는 범위(2바이트~8MiB)를 벗어났습니다.'],
  ['The safetensors file size is outside supported limits.', 'safetensors 파일 크기가 지원 범위를 벗어났습니다.'],
  ['The safetensors header is not valid JSON.', 'safetensors 헤더의 JSON 형식이 올바르지 않습니다.'],
  ['The safetensors header exceeds the file size.', 'safetensors 헤더가 파일 크기를 초과합니다.'],
  ['The safetensors header is truncated.', 'safetensors 헤더가 잘려 있습니다.'],
  ['The safetensors header contains duplicate JSON keys.', 'safetensors 헤더에 중복된 JSON 키가 있습니다.'],
  ['The model changed before reading its metadata.', '메타데이터를 읽기 전에 모델 파일이 바뀌었습니다.'],
  ['The model changed while reading its metadata.', '메타데이터를 읽는 동안 모델 파일이 바뀌었습니다.'],
]);
const prefixes = [
  ['The model folder is unavailable: ', '모델 폴더에 접근할 수 없습니다: '],
  ['The model folder cannot be opened: ', '모델 폴더를 열 수 없습니다: '],
  ['The scan was incomplete. ', '스캔을 완료하지 못했습니다. '],
  ['Could not read model metadata (', '모델 메타데이터를 읽지 못했습니다 ('],
];
export function serverMessage(value) {
  const text = String(value ?? '');
  if (getLocale() !== 'ko') return text;
  if (korean.has(text)) return korean.get(text);
  for (const [prefix, translation] of prefixes) if (text.startsWith(prefix)) return translation + text.slice(prefix.length);
  return text;
}
