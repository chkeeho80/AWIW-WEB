// Retired profiles remain readable in saved work and result metadata, but are
// never silently replaced by another checkpoint or execution graph.
export function assertCurrentVideoSettings(settings) {
  if (settings?.recipeId === 'minimax-h3-ref2va' || settings?.samplingProfileId === 'lightx2v-ref2va-4step') {
    throw Object.assign(new Error('H3 Ref2VA has been retired. Keep existing results, then explicitly choose FastH3 Omni or another available model before generating.'), {
      statusCode: 410, code: 'retired_video_profile',
    });
  }
}
