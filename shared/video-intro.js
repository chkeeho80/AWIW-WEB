/** The opening of a video: light alone (tools/make-video-intro.mjs), added to the film, which comes up out of black under it. */
export const INTRO = {
  url: '/public/brand/awiw-intro.avif', width: 2560, height: 1440, seconds: 3.4,
  /** When the film begins to come up, and how long that takes. */
  rise: 1.65, rising: 1.3,
  /** How far down the picture the letters stand. */
  at: .48,
  /** A film shorter than this would hardly be seen after it. */
  least: 5,
};

/** Where the light lies over a picture of this size: as large as its shorter side asks, the letters in the middle. */
export function introPlace(width, height) {
  const scale = Math.min(width, height) / INTRO.height, across = INTRO.width * scale, down = INTRO.height * scale;
  return { width: across, height: down, left: (width - across) / 2, top: INTRO.at * (height - down) };
}

/** How much of the film is seen `time` seconds after its beginning. */
export const introRise = time => Math.min(1, Math.max(0, (time - INTRO.rise) / INTRO.rising));
