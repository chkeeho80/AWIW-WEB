// Songs, voices and sounds on a card made by hand: the models that make them and what each can be asked for. Read by the screen
// and the server alike.

/** `score`: tempo, key, meter and the language of the lyrics can be set, and it is exactly as long as asked. `ends`: it ends a song itself, and the length is only the most it may take. */
export const SONG_MODELS = Object.freeze({ usual: 'yue2', all: { yue2: { seconds: [30, 600], by: 10, steps: 32, ends: true }, 'ace-step-1.5': { seconds: [10, 300], by: 5, steps: 8, score: true, bpm: 120, keyscale: 'C major', timesignature: '4' } } });
export const SOUND_MODEL = Object.freeze({ id: 'stable-audio-3-sfx', seconds: [1, 120], by: 1, steps: 8 });
/** A stretch of a song sung again, or more of it: this long at a time, and `lead` seconds of what is there are sung over so that it goes on. */
export const REPAINT = Object.freeze({ recipe: 'ace-step-1.5', seconds: [3, 90], lead: 4, more: 30 });
export const VOICE_COPIER = 'cosyvoice3-0.5b', SPEECH_MOST = 3000;
/** `mood`: how it is said can be asked for in words. `copies`: it sounds like a recording. */
export const SPEECH = Object.freeze({ usual: 'qwen3-tts-custom-voice', speaker: 'sohee', recorded: 'ko-male',
  all: { 'qwen3-tts-custom-voice': { name: 'Qwen3 TTS 1.7B', mood: true }, 'qwen3-tts-0.6b-custom-voice': { name: 'Qwen3 TTS 0.6B' }, [VOICE_COPIER]: { name: 'CosyVoice3', copies: true } } });
export const SPEAKERS = Object.freeze({ sohee: ['female', 'Korean'], vivian: ['female', 'Chinese'], serena: ['female', 'Chinese'], ono_anna: ['female', 'Japanese'], ryan: ['male', 'English'], aiden: ['male', 'English'], uncle_fu: ['male', 'Chinese'], dylan: ['male', 'Chinese'], eric: ['male', 'Chinese'] });
export const RECORDED = Object.freeze(['ko-male', 'ko-female', 'en-male', 'en-female']);
export const SPOKEN = Object.freeze(['Auto', 'Korean', 'English', 'Japanese', 'Chinese', 'German', 'French', 'Spanish', 'Italian', 'Portuguese', 'Russian']);
export const SUNG = Object.freeze({ ko: 'Korean', en: 'English', ja: 'Japanese', zh: 'Chinese', es: 'Spanish', fr: 'French', de: 'German' });
export const METERS = Object.freeze({ 4: '4/4', 3: '3/4', 6: '6/8', 2: '2/4' });
export const KEYS = Object.freeze(['C', 'D', 'E', 'F', 'G', 'A', 'B'].flatMap(note => [note + ' major', note + ' minor']));
/** The language lyrics are written in, as the song model names it. */
export const songLanguage = lyrics => /[가-힣]/.test(lyrics || '') ? 'ko' : /[぀-ヿ]/.test(lyrics || '') ? 'ja' : /[一-鿿]/.test(lyrics || '') ? 'zh' : 'en';
/** What is sung or said, line by line: a song's headings ("[Chorus]") and empty lines are not. */
export const linesSaid = (text, song = true) => song ? String(text || '').split('\n').map(line => line.trim()).filter(line => line && !/^\[[^\]]*\]$/.test(line)) : String(text || '').split(/(?<=[.!?。！？…])\s+|\n+/).map(line => line.trim()).filter(Boolean);
