// What a person says about one part of a picture, as one whole sentence for the picture model. It follows English every time and
// Korean about half the time, so the sentence is put into English where an AI is there to do it (backend/comfy-image-edit-service.mjs).
// One language never stands inside a frame of the other: that leaves the picture as it was.
const PLACES = {
  hair: ['머리', 'the hair'], eyes: ['눈', 'the eyes'], glasses: ['안경', 'the glasses'], hat: ['모자', 'the hat'], face: ['표정', 'the facial expression'],
  top: ['윗옷', 'the top'], bottom: ['아래옷', 'the trousers'], body: ['옷', 'the clothes'], shoes: ['신발', 'the shoes'], bg: ['배경', 'the background'], mark: ['이것', 'this'], paint: ['칠한 곳', 'the painted spot'],
};
/** The parts a picture is searched for; `mark` and `paint` are where the person clicked or painted. */
export const SPOKEN_PLACE_NAMES = Object.freeze(Object.keys(PLACES).filter(name => name !== 'mark' && name !== 'paint'));
const CLOTHES = ['top', 'bottom', 'body'];
const KOREAN = /[가-힣]/, OBJECT = /[을를](?=\s|$)/;
const lastSound = word => { const code = word.charCodeAt(word.length - 1) - 0xac00; return code >= 0 && code < 11172 ? code % 28 : 0; };
const object = word => word + (lastSound(word) ? '을' : '를');
const into = word => word + (lastSound(word) && lastSound(word) !== 8 ? '으로' : '로');
const clean = words => String(words || '').trim().replace(/[.\s]+$/, '');
/** "머리를", "눈에": the part with the ending the words after it ask for. */
export function placePhrase(place, words = '', korean = true) {
  const [ko, en] = PLACES[place];
  return !korean ? en : OBJECT.test(words) || (place === 'eyes' && !clean(words)) ? ko + '에' : object(ko);
}
// "아주 짧게" and "가죽 재킷" are finished with the verb they leave out.
function finished(words, placed) {
  if (OBJECT.test(words)) return /[을를]$/.test(words) ? words + ' 넣어 줘' : words;
  if (/(줘|주세요|요|라|자|다|죠|봐|워|꿔|려|켜|겨|춰|쳐|해|애|어|아|여)$/.test(words)) return words;
  if (/(게|로|히|처럼|도록|대로)$/.test(words)) return words + ' 바꿔 줘';
  return placed ? into(words) + ' 바꿔 줘' : words;
}
/** Asking to leave the rest alone is not part of it: told so, Ideogram 4.6 often changes nothing at all. The rest is kept by the engine (`keepRest`).
 * `borrowed`: another picture was given to take it from. The models tell two pictures apart in English only.
 * @param {{place?:string,words?:string,borrowed?:boolean}} said */
export function spokenInstruction({ place = '', words = '', borrowed = false }) {
  const said = clean(words), spot = place === 'mark' || place === 'paint', what = spot ? 'what is in the middle of the picture' : place ? PLACES[place][1] : '';
  // Told how the person is to be, the model takes it over; told to replace one thing with another, it often leaves both as they were.
  const worn = [...CLOTHES, 'hat', 'glasses', 'shoes'].includes(place) ? `is wearing ${what} from image 2` : place === 'hair' ? 'has the hairstyle of the person in image 2' : '';
  if (borrowed && worn) return [`The person in image 1 ${worn}.`, said && said + '.'].filter(Boolean).join(' ');
  if (borrowed) return [what ? `Replace ${spot ? 'what is in the middle of image 1 with the main object of' : `${what} in image 1 with ${what} in`} image 2.` : 'Edit image 1 with the help of image 2.', said && said + '.'].filter(Boolean).join(' ');
  if (KOREAN.test(said)) {
    const at = spot ? (OBJECT.test(said) ? '사진 한가운데에' : '사진 한가운데 있는 것을') : place ? placePhrase(place, said) : '';
    return [at, finished(said, Boolean(place)) + '.'].filter(Boolean).join(' ');
  }
  const change = !what ? said : /^(to|into|with)\s/i.test(said) ? `Change ${what} ${said}` : /^(make|put|add|remove|give|turn|change|take|let|open|close|cut|dye|have|show|use|replace)\s/i.test(said) ? `${said}. This is about ${what}` : `Change ${what} to ${said}`;
  return change + '.';
}
const TOPS = '셔츠|티셔츠|티|재킷|자켓|코트|니트|스웨터|후드티?|후디|맨투맨|조끼|블라우스|가디건|카디건|점퍼|패딩|민소매|나시|탱크톱|shirt|tee|jacket|coat|knit|sweater|hoodie|sweatshirt|vest|blouse|cardigan|parka|tank top|polo|turtleneck';
const BOTTOMS = '바지|청바지|반바지|슬랙스|트레이닝복 바지|치마|스커트|레깅스|trousers|pants|jeans|shorts|slacks|skirt|leggings';
const OUTFITS = '정장|수트|슈트|양복|한복|유니폼|교복|제복|운동복|트레이닝복|잠옷|수영복|드레스|원피스|옷|suit|uniform|tracksuit|pyjamas|pajamas|swimwear|dress|outfit|clothes|robe';
const named = names => new RegExp(`(?:${names})(?:\\s*(?:으로|로|차림)|[을를]\\s*입|\\s*$)|\\b(?:an?|in|to|into|wear|wearing)\\s(?:[\\w-]+\\s){0,5}(?:${names})s?\\b`, 'i');
const NEW_TOP = named(TOPS), NEW_BOTTOM = named(BOTTOMS), NEW_OUTFIT = named(OUTFITS);
/** Which clothes are to be taken off before the new ones are drawn, '' for none: Ideogram 4.6 holds on to what a person wears
 * unless it is covered up. "Red" or "sleeves rolled up" is about the clothes that are there, so those stay in sight. */
export function clothesReplaced({ place = '', words = '', borrowed = false }) {
  const dressed = CLOTHES.includes(place), said = clean(words);
  if (place && !dressed) return '';
  if (borrowed && dressed) return place;
  const top = NEW_TOP.test(said), bottom = NEW_BOTTOM.test(said);
  if (!top && !bottom && !NEW_OUTFIT.test(said)) return '';
  return dressed && place !== 'body' ? place : top === bottom ? 'body' : top ? 'top' : 'bottom';
}
const SAID = Object.entries({ bg: '배경|background', hair: '머리(?!띠)|앞머리|hair', glasses: '안경|선글라스|glasses', hat: '모자|\\bhat\\b|\\bcap\\b', shoes: '신발|구두|운동화|shoes|sneakers|boots', eyes: '눈(?:동자|빛|을|에|$)|\\beyes?\\b', face: '표정|미소|웃|smil|facial expression' })
  .map(([place, names]) => ({ place, names: new RegExp(names, 'i') }));
/** The one part that words said without pointing are about, '' when that is not clear.
 * @param {string} words @returns {string} */
export function placeSaid(words) {
  const said = clean(words), found = SAID.filter(({ names }) => names.test(said)).map(({ place }) => place), clothes = clothesReplaced({ words: said });
  return found.length === 1 && !clothes ? found[0] : found.length ? '' : clothes;
}
/** A step in the order of changes, as a word: "백금발로 바꿔 줘" is "백금발". */
export function stepName(words) {
  const said = clean(words).replace(/\s*(으?로)?\s*(바꿔|만들어)\s*(줘|주세요)$|[을를]\s*(넣어|씌워|입혀|그려|달아|추가해)\s*(줘|주세요)$/, '').replace(/(?<=[가-힣])으로$|(?<=[가-힣]{2})로$/, '').replace(/^(?:(?:make|change|turn|dye)\s+(?:the|his|her)\s+(?:hair|eyes|glasses|hat|facial expression|top|trousers|clothes|shoes|background)\s+)?(?:(?:to|into)\s+)?/i, '');
  return said.length > 16 ? said.slice(0, 15).trimEnd() + '…' : said;
}
