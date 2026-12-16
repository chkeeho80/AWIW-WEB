import { createPlaybackChoices, setupPlaybackChoices } from './reminique-playback-choices.mjs';
import { sfxProfile } from './reminique-choice-profiles.mjs';
import { sfxChoiceFeatures } from './reminique-sfx-features.mjs';

export const setupSfxChoices=db=>setupPlaybackChoices(db,sfxProfile);
export const createSfxChoices=createPlaybackChoices({
  profile:sfxProfile,mediaType:'audio',features:sfxChoiceFeatures,sameGroup:true,
});
