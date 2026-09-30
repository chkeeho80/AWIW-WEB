# Composer routes and fixed authoring chrome

- Canonical UI routes: `#composer/prompt`, `#composer/image`, `#composer/saved`.
- User explicitly requested no legacy route aliases or redirects. Existing draft storage, Prompt APIs and activity domain identifiers remain unchanged.
- Composer owns a viewport-height shell. App header, section navigation and authoring actions sit outside scroll containers.
- Image Generate uses native form association from the fixed toolbar. Settings and results scroll independently on desktop; narrow screens share a content scroller below the toolbar.
- Prompt keeps its top actions fixed; materials/editor retain their own scroll areas on desktop and a shared body scroll area on narrow screens.
- Prompt activity destinations are generated from event domain/action, so existing history buttons open current Composer routes. Backend event route strings are also updated in source; they take effect at the next normal server restart. UI behavior is already applied without restarting ComfyUI.

Validation: Image UI tests 23/23, related Prompt/Activity/navigation tests 85/85. The Image test activates the actual toolbar submit button and verifies invalid fields still prevent submission. Live browser checks at 1440 x 900 and 430 x 820 confirm that header/action coordinates remain unchanged while inner content scrolls, document scroll stays at zero, no horizontal page overflow appears, and Image draft fields survive reload unchanged. No GPU generation was started.

Screenshots: `composer-image-fixed-header-2026-09-27.png`, `composer-prompt-fixed-header-2026-09-27.png`.
