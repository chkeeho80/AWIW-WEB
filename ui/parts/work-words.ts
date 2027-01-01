// What a saved work is called by its kind, and where it opens.
import type { Work } from '../data/ask-star.ts';
import { koEn } from '../../shared/i18n.js';

export const address = ({ kind, id }: Work) => kind === 'canvas' ? '#director/canvas?board=' + encodeURIComponent(id) : `#${kind === 'edit' ? 'edit/video' : 'composer/' + (kind === 'character' ? 'character-studio' : kind)}?work=${encodeURIComponent(id)}`;
export const kindName = (kind: string) => ({
  canvas: koEn('캔버스', 'Canvas'), edit: koEn('영상 편집', 'Video edit'), image: koEn('이미지', 'Image'), video: koEn('영상', 'Video'),
  character: koEn('캐릭터', 'Character'), motion: koEn('모션', 'Motion'), music: koEn('음악', 'Music'), voice: koEn('음성', 'Voice'),
})[kind] || '';
