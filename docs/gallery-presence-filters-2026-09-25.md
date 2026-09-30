# Gallery metadata and workflow filters

Gallery's existing Filters panel now includes two independent selectors:

- **Generation metadata**: all, present, absent, or not checked/unavailable.
- **Embedded workflow**: all, editable ComfyUI workflow present, neither workflow nor API graph, API graph present, or not checked/unavailable.

Metadata refers to recognized generation data (prompts, generation settings, model references, or embedded graphs), rather than ordinary camera EXIF. API graphs and editable workflows are distinct and may coexist. A confirmed absence is separate from an unread, stale, unsupported, or failed metadata result.

Both selectors combine with the existing folder, collection, favorites, search, media format/type, resolution and base-model filters. They apply to the complete result set before counts and pagination. Selecting a value applies immediately; background refresh and Load more retain it. Clear filters resets both selectors and the existing advanced filters. Collapsing the panel preserves active filters and their count.

The backend maintains a compact, disposable presence projection. Existing cache entries are classified in yielding background batches; originals are not re-opened or re-scanned for this migration. While classification is pending, the UI refreshes results and reports its progress. Subsequent metadata changes update the projection immediately.

Validation includes filter combinations, pagination beyond 60 items, cache readiness, legacy cached workflow flags, invalid query values, keyboard-compatible native selectors, background refresh, clear/collapse behavior, and English/Korean labels. Live verification uses the existing local Gallery, without modifying image files.

Final validation: 99 automated tests passed. On the existing 43,284-item library, 60-item filtered API pages took approximately 0.10–0.91 seconds across presence filters, combinations, and sort modes. Counts were 40,781 with generation metadata, 2,503 without, and 29,497 with editable workflows. Browser checks verified rendered card badges against the selected filters and confirmed reset restores the full library. Count and ordered-page selection use covering indexes; metadata projection happens only after the page IDs have been selected.
