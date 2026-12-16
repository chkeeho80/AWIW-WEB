import { createPlaybackChoices, setupPlaybackChoices } from './reminique-playback-choices.mjs';
import { musicProfile } from './reminique-choice-profiles.mjs';
import { musicChoiceFeatures, comparableMusic } from './reminique-music-features.mjs';

export const setupMusicChoices=db=>setupPlaybackChoices(db,musicProfile);
export const createMusicChoices=createPlaybackChoices({
  profile:musicProfile,mediaType:'audio',features:musicChoiceFeatures,prepare:comparableMusic,
});
