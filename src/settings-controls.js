// Reminique asks this of every event it hears (src/reminique-work-controls.js). The settings are the pages' own
// controls now, so no gesture is forwarded to a hidden field any more and only trusted events count.
export const takeSettingGesture = () => false;
