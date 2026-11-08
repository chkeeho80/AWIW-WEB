// Retired profiles remain readable in saved work and result metadata, but are
// never silently replaced by another checkpoint or execution graph.
export function assertCurrentVideoSettings(settings) {
  if (settings?.recipeId === 'minimax-h3-ref2va' || settings?.samplingProfileId === 'lightx2v-ref2va-4step') {
    throw Object.assign(new Error('H3 Ref2VA has been retired. Keep existing results, then explicitly choose FastH3 Omni or another available model before generating.'), {
      statusCode: 410, code: 'retired_video_profile',
    });
  }
}

export function assertCurrentVideoRenderer(renderer) {
  if (renderer !== undefined && renderer !== null) {
    throw Object.assign(new Error(renderer?.engine === 'h3-relay'
      ? 'The H3 Relay renderer has been retired. Existing results are preserved. Prepare this work with an available model before generating again.'
      : 'Choose the supported native video renderer.'), {
      statusCode: renderer?.engine === 'h3-relay' ? 410 : 400,
      code: renderer?.engine === 'h3-relay' ? 'retired_video_renderer' : 'unsupported_video_renderer',
    });
  }
}
