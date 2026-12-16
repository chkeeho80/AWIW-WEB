import { createPlaybackChoices, setupPlaybackChoices } from './reminique-playback-choices.mjs';
import { videoProfile } from './reminique-choice-profiles.mjs';
import { videoChoiceFeatures } from './reminique-media.mjs';

export const setupVideoChoices=db=>setupPlaybackChoices(db,videoProfile);
export const createVideoChoices=createPlaybackChoices({
  profile:videoProfile,mediaType:'video',features:videoChoiceFeatures,
});
