// Classification affects execution confirmation, never tool visibility or OAuth
// scopes. New mutations default to owner confirmation until explicitly classified.
export function appOperationEffect(tool) {
  if (tool.appEffect) return tool.appEffect;
  const name = tool.name;
  const domain = name.includes('civitai') ? 'civitai' : name.includes('settings') ? 'settings'
    : /(?:runtime|comfy|environment|workflow|model_hub)/.test(name) ? 'comfy' : 'application';
  const effect = (confirmation, action) => ({ domain, action, confirmation, summary: tool.title || name });
  if (tool.annotations?.readOnlyHint === true) return effect('none', 'read');
  // Local draft authoring is ordinary app use. Deletion and external transfer
  // below still need owner approval even when they belong to the same domain.
  if (/^awiw_civitai_studio_(?:draft_(?:create|update|image_update|images_add|cover_set|attachment_add|duplicate|images_reorder|import)|template_save|resource_.+)$/.test(name)
    || /^awiw_runtime_preset_(?:select|default)$/.test(name)) return effect('none', 'change');
  if (tool.annotations?.destructiveHint === true
    || /(?:^|_)(?:delete|remove|unregister|install|apply|submit|upload|publish|execute|shell|restore)(?:_|$)/.test(name)
    || /download_start$|source_sync_set$|settings_civitai_update$|runtime_(?:stop|restart)$/.test(name)) return effect('required', 'change');
  // These existing owners expose bounded operations with their own revision,
  // stable-ID admission and result/recovery contracts. No install or upload.
  if (/^awiw_(?:image(?:_edit)?|video|music|voice)_(?:generate|save)$/.test(name)
    || /^awiw_settings_(?:downloads_update|content_ratings_update|asset_navigation_update|civitai_check)$/.test(name)
    || /^awiw_(?:runtime_start|task_control|workflow_validate)$/.test(name)
    || /(?:_preview|_review|_cancel|_check|_refresh)$/.test(name)
    || /^awiw_civitai_(?:curate_feed_(?:create|update|favorite_set|creator_add)|curate_collection_register|curate_query_start|studio_(?:draft_(?:create|update|resource_set|favorite_set)|resource_.*))$/.test(name)) return effect('none', 'change');
  return effect('required', 'change');
}
