import {t,getLocale} from './i18n.js';
import './locales/composer-music.js';
import {musicMaterialChoices as materialChoices,musicThemeIdeas} from './music-writing-materials.js';
export const musicText = (key,values) => t('composerMusic.'+key,values);
const tr=musicText;
export function restoreMaterials(value) {
  const notes = {theme:'', keyphrase:'', mood:'', viewpoint:'', progression:'', repetition:'', language:getLocale() === 'ko' ? 'ko' : 'en', themeIdea:'', locks:{}};
  for (const key of ['theme','keyphrase']) if (typeof value?.[key] === 'string') notes[key] = value[key].slice(0, 2000);
  for (const [key, choices] of Object.entries(materialChoices)) if (choices.includes(value?.[key])) notes[key] = value[key];
  if (musicThemeIdeas.some(idea => idea.id === value?.themeIdea)) notes.themeIdea = value.themeIdea;
  // Older drafts have no lock metadata. Restoring text must not turn it into
  // a fixed choice; preserve only locks that were actually saved.
  for (const key of ['theme','keyphrase',...Object.keys(materialChoices)]) notes.locks[key] = value?.locks?.[key] === true;
  return notes;
}

export function musicWritingBrief(materials, style = '') {
  const notes = restoreMaterials(materials), lines = [tr('briefIntro')];
  if (style.trim()) lines.push(`${tr('style')}: ${style.trim()}`);
  for (const key of ['theme','keyphrase',...Object.keys(materialChoices)]) if (notes[key]) lines.push(`${tr(key)}: ${materialChoices[key] ? tr(`${key}_${notes[key]}`) : notes[key]}`);
  return lines.join('\n');
}

export function safeMusicMediaUrl(value) {
  if (typeof value !== 'string' || !value.startsWith('/api/comfy/') || /[\\\u0000-\u001f]/.test(value)) return '';
  return value;
}
export function safeMusicSourceUrl(value) {
  return typeof value === 'string' && /^\/api\/comfy\/environments\/[^/]+\/music\/sources\/[^/]+\/file(?:\?|$)/.test(value) && !/[\\\u0000-\u001f]/.test(value) ? value : '';
}

export const musicClock = seconds => { const value = Math.max(0, Math.round(Number(seconds) || 0)); return Math.floor(value / 60) + ':' + String(value % 60).padStart(2, '0'); };
// Song sections from the lyrics, placed along the song by how much is sung in each (an estimate, not timing).
export function musicWhen(value,st) {
  const made = Date.parse(value || ''); if (!Number.isFinite(made)) return '';
  const day = new Date(); day.setHours(0,0,0,0); const locale = getLocale() === 'ko' ? 'ko-KR' : 'en-US';
  if (Date.now() - made < 120000) return st('now');
  if (made >= day.getTime()) return new Date(made).toLocaleTimeString(locale,{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  if (made >= day.getTime() - 86400000) return st('yesterday');
  return new Date(made).toLocaleDateString(locale,{month:'numeric',day:'numeric'});
}
export function musicSections(lyrics) {
  const blocks = []; let current = null;
  for (const raw of String(lyrics || '').split(/\r?\n/)) {
    const line = raw.trim(), head = line.match(/^\[([^\]]{1,40})\]$/);
    if (head) { current = {name:head[1].trim(), lines:[]}; blocks.push(current); continue; }
    if (!line) continue;
    if (!current) { current = {name:'', lines:[]}; blocks.push(current); }
    current.lines.push(line);
  }
  const sung = blocks.filter(block => block.lines.length), weight = block => Math.max(4, block.lines.join('').length);
  const total = sung.reduce((sum, block) => sum + weight(block), 0) || 1, lead = .06, span = .9;
  let at = 0;
  return sung.map(block => { const start = lead + at / total * span; at += weight(block); return {...block, start, end: lead + at / total * span}; });
}
export function musicSongTitle(settings = {}) {
  const sections = musicSections(settings.lyrics), hook = sections.find(section => /chorus|hook|후렴|코러스/i.test(section.name)) || sections[0];
  const line = hook?.lines?.[0] || String(settings.style || '').split(/[,·.]/)[0];
  return String(line || '').replace(/\s+/g, ' ').trim().slice(0, 48);
}
export function musicNowLine(sections,at,st){
    const index = sections.findIndex(section => at >= section.start && at < section.end), section = sections[index];
    let line = '';
    if (section) { const local = (at - section.start) / Math.max(.0001, section.end - section.start), sizes = section.lines.map(text => Math.max(1, text.length)), total = sizes.reduce((sum, size) => sum + size, 0); let run = 0; line = section.lines.find((text, i) => (run += sizes[i]) / total > local) || section.lines.at(-1) || ''; }
    const label = section ? section.name : at <= (sections[0]?.start ?? 1) ? st('intro') : sections.length ? st('outro') : '';
    return {label,line};
}
export function musicRepaintIssue(state,capability) {
    if (capability?.ready !== true) return capability?.reason || tr('repaintUnavailable');
    if (state.sourceLoading) return tr('sourceLoading');
    if (state.sourceError) return state.sourceError;
    if (!state.source || state.source.assetId !== state.draft.sourceAssetId || state.sourceEnvironmentId !== state.environmentId) return tr('needsSource');
    if(state.draft.sourceRevision&&state.source.revision!==state.draft.sourceRevision)return tr('sourceChanged');
    const {repaintingStart:start,repaintingEnd:end,maxDuration:total}=state.draft, duration=state.source.duration;
    if (!Number.isFinite(start) || !Number.isFinite(end) || !Number.isFinite(total) || start < 0 || end <= start || end > total || start >= duration) return tr('repaintInvalidRange');
    if(end-start<3||end-start>90)return tr('repaintRangeLength');
    if (!capability.extend && Math.abs(total-duration) > .01) return tr('repaintNoExtend');
    return '';
  }
const tempoPattern = /\b(\d{1,3}(?:\.\d+)?)\s*BPM\b|\bBPM\s*[:=]?\s*(\d{1,3}(?:\.\d+)?)/gi;
export const generationStyleFor = draft => draft.recipeId==='ace-step-1.5' ? draft.style.replace(tempoPattern,`${draft.bpm} BPM`) : draft.style;
export function followMusicHints(state,engine){
    if (state.aceTempoAuto) {
      const tempos = [...state.draft.style.matchAll(tempoPattern)].map(match=>Number(match[1] || match[2]));
      const limits = engine?.limits?.bpm || {min:10,max:300};
      if (tempos.length === 1 && Number.isInteger(tempos[0]) && tempos[0] >= limits.min && tempos[0] <= limits.max) state.draft.bpm = tempos[0];
    }
    if (state.aceLanguageAuto) {
      const language = state.materials.language === 'mixed' ? 'unknown' : state.materials.language;
      if (engine?.choices?.language?.includes(language)) state.draft.language = language;
    }
}
export const musicFile = job => (job?.files || []).find(file => safeMusicMediaUrl(file.url) && (file.mimeType?.startsWith('audio/') || /\.(flac|wav|mp3|ogg|m4a|opus)$/i.test(file.filename || '')));
