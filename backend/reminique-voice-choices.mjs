import { createPlaybackChoices, setupPlaybackChoices } from './reminique-playback-choices.mjs';
import { voiceProfile } from './reminique-choice-profiles.mjs';
import { voiceChoiceFeatures } from './reminique-voice-features.mjs';

export const setupVoiceChoices=db=>setupPlaybackChoices(db,voiceProfile);
export const createVoiceChoices=createPlaybackChoices({
  profile:voiceProfile,mediaType:'audio',features:voiceChoiceFeatures,sameGroup:true,
});
