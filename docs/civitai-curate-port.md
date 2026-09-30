# Civitai Curate: independent web feed rules

> 2026-09-24 후속 변경: 아래 내용은 최초 구현 기록입니다. 제작자 8명·24개 조합 제한과 당시의 조회 예산은 [조회 최적화 기록](civitai-curate-query-optimization-2026-09-24.md)의 새 방식으로 대체했습니다.

## Desktop behavior used as the reference

The actual references are:

- `C:\GitHub\AWIW-Desktop\src\awiw_desktop\civitai_curate_rules.py`
  (the rules file is beside `core`, not inside it).
- `core/civitai_curate_query.py` for stream compilation, pagination, ordering,
  prompt filtering, per-query bounds and duplicate handling.
- `core/civitai_client.py::_image_browse_request` and `browse_images` for the
  actual official image API parameters (`userId`/`username`, `modelId`,
  `modelVersionId`, `baseModels`, `type=image`, `withMeta=true`, sort and period).
- `civitai_base_models.py` for the principle of preferring the provider's current
  enum catalog and preserving its last good cache.

This implements the feature as a web workspace. It does not inherit Desktop's
QML layout, job priorities, embedded browser or project work rules.

## Rules and ordering

- Up to 8 creators, 8 exact model/version selectors and 8 base models.
- OR inside each selector group; AND across the groups. The Cartesian product
  is limited to 24 provider-supported source streams.
- Up to 12 required prompt terms: every term must appear. Up to 12 excluded
  terms: any match excludes the image. Terms accept commas or newlines,
  normalize NFKC/whitespace/case and deduplicate.
- Matching uses the positive prompt, not arbitrary image text or negative prompt.
  A truncated prompt cannot establish exclusion-term absence, so it is rejected
  when exclusion rules exist.
- Supported reference sorts: Most Reactions, Most Comments, Most Collected,
  Newest, Oldest, Random. Periods: AllTime, Year, Month, Week, Day.
- Newest and Oldest use a k-way date merge. Every non-exhausted stream needs a
  known next eligible result before another source's image can be emitted.
- Metric/Random sorts use a balanced source mix. The UI explicitly states that
  this is not a single global popularity ranking.
- Duplicate image IDs are removed within and across pages. Same-page duplicate
  source reasons are combined in the image inspector.

## Real actions

- Create, save, rename and delete independent local feeds. Saves use a revision
  check; stale edits do not overwrite newer rules.
- Resolve a resource name, model/version ID, AIR, hash or Civitai URL to actual
  model/version choices. Multiple choices remain explicit chips.
- Read and cache the provider's base-model enum rather than hardcoding an old
  list. Existing selections remain editable if the provider is unavailable.
- Preview unsaved rules without silently replacing a saved feed.
- Fetch multiple source streams, filter fetched prompt metadata, inspect actual
  images and generation settings, show reasons, send prompts into Prompts and
  open referenced models in AWIW Search or local Models.
- The image resource panel uses existing local/remote metadata caches through
  `resolveResources(..., {remote:false})`; opening an image does not initiate
  background provider hash matching.
- First-page results for saved feeds are retained locally. Provider failure can
  show that exact feed revision's cached result, visibly marked stale with its
  timestamp and error. A failed continuation leaves the existing cursor retryable.
- Optional one-time migration imports valid older single-creator feed records.

## Pagination limits and truthful empty states

Each browser request checks at most 32 provider pages, and at most four pages per
stream when local prompt filters leave a source empty (one without prompt
filters). A productive stream page keeps its remaining buffer for continuation.
Each query returns at most 50 images; the UI requests 24.

Sessions use opaque rotating cursors tied to feed ID/revision, full rules and
mature-content choice. Tokens expire after 10 minutes. There are at most 64
sessions, 4,096 seen IDs per session and 256 pages per stream. Repeated provider
cursors fail visibly. Cursor values never accept an arbitrary remote URL.

An empty bounded batch is not described as an exhausted catalog when a next page
exists. The user can continue scanning. Provider-ranked results cannot be
claimed complete or globally ranked across multiple streams.

## Integration

```js
const curate = await createCivitaiCurate({
  dataDir,
  client: civitai.client,
  mediaURL: civitai.mediaURL,
  resolveResources: civitai.resolveResources,
  legacyFeeds: () => oldSavedFeedRecords,
});
```

Backend returns `{handle, close}`. Handle uses the same
`{method,path,query,body}` and `{status?,data}` shape as other services. Route it
before generic Civitai handlers. Persistence is in `civitai-curate.json`.

- `GET/POST /api/civitai/curate/feeds`
- `DELETE /api/civitai/curate/feeds/:id`
- `POST /api/civitai/curate/query {feedId?,rules?,mature?,limit?,cursor?}`
- `GET /api/civitai/curate/catalog`
- `POST /api/civitai/curate/resource {identity}`
- `POST /api/civitai/curate/resources {references}`

`client.request` is required: the thin `client.images` convenience function does
not carry all Desktop selector parameters. `mediaURL` must return a registered,
same-origin preview URL. No direct remote URLs are put into browser image tags.

Frontend `createCivitaiCurate({escapeHtml,toast,navigate,openPrompt,openSearch,
openModel})` returns `render()`, `mount(element)`, `unmount()`. Include
`src/civitai-curate.css`. `openSearch` receives an identity string such as
`version:123`; `openModel` receives a local asset ID. English is the default and
Korean follows the existing application locale.

## Verification and limits

`node --test tests/civitai-curate.test.mjs` passes 7 isolated tests covering:

1. Selector group semantics, source limits, Unicode/whitespace normalization and
   all-required/any-excluded prompt rules.
2. Date ordering, merged reasons, cross-page dedup and rotating opaque cursors.
3. Balanced provider ranking across multiple creators.
4. Bounded empty filtered pages and repeated upstream cursor rejection.
5. Feed/catalog/result persistence and explicit stale cache fallback.
6. Optimistic feed revisions and invalidation of old pagination sessions.
7. Failed-page retry and stable model/version choice resolution.

Tests use injected responses and temporary storage. No real user hashes,
provider account changes or remote content writes are performed.

The web implementation currently reads the official REST image page, including
the same selector parameters used by Desktop. Actual provider availability and
sort/filter support remain subject to its response; failures surface rather
than being replaced with sample data. It does not implement account subscriptions,
server-side saved feeds or feed background monitoring. The inspector displays
recorded scalar generation fields and model references; it does not claim every
provider-specific nested metadata format has been decoded.
