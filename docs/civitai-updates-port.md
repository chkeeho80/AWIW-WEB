# Civitai Updates: actual source mapping and verification

Implemented 2026-09-22. This is a fresh local WEB module, not the Desktop process or UI framework. It reads provider content anonymously; no Civitai account token, browser cookie or model information is sent.

## References read

Desktop reference files under `C:\GitHub\AWIW-Desktop\src\awiw_desktop\core`:

| Source | Behavior carried into WEB |
| --- | --- |
| `civitai_client.py`, `_articles_request` around 3280, `fetch_articles` around 4323 | Actual REST article list with `username=JustMaier`, `sort=Newest`, bounded page size; do not call a generic unfiltered articles list and label it announcements. |
| `civitai_client.py`, `_article_detail_request` around 3297, `fetch_article_detail` around 4390 | Actual public article detail; returned author and identity must match before replacing a saved body. |
| `civitai_client.py`, `_changelog_request` around 3305, `fetch_changelog` around 4433 | The website's read-only native tRPC `changelog.getInfinite`, explicit changelog Referer, newest-first offset paging. |
| `civitai_client.py`, `_article_source`, `_normalize_civitai_article` around 2330–2470 | Announcement or Civitai tags classify an article as an announcement; other JustMaier articles retain their own feed. Cover URL uses actual image metadata. |
| `civitai_client.py`, `_normalize_civitai_changelog_item/page` around 2538–2662 | Native content, date, type, tags and sticky status; first-page sticky entries are separate from the advancing non-sticky offset. |
| `civitai_updates.py`, source/cache constants, catalog refresh, `search` around 1100, `detail` around 1166 | Three user-facing sources backed by independent article/changelog caches; archive text locally; search saved bodies; retain readable content during provider failure. |
| `civitai_rich_text.py` | Preserve useful body structure while removing executable/embedded content. WEB implements its own bounded allowlist renderer and local image proxy. |

The current official implementation was also read, rather than assuming the Desktop endpoints were still valid:

- [Public article list](https://github.com/civitai/civitai/blob/main/src/pages/api/v1/articles/index.ts)
- [Public article detail](https://github.com/civitai/civitai/blob/main/src/pages/api/v1/articles/%5Bid%5D.ts)
- [Native changelog router](https://github.com/civitai/civitai/blob/main/src/server/routers/changelog.router.ts)
- [Native changelog service](https://github.com/civitai/civitai/blob/main/src/server/services/changelog.service.ts)
- [Changelog input schema](https://github.com/civitai/civitai/blob/main/src/server/schema/changelog.schema.ts)

The changelog is the site's native interface, not a promised stable public REST endpoint. A changed schema produces an explicit cached/error state, not an invented successful response.

## Implementation

`backend/civitai-updates.mjs` owns `civitai-updates.sqlite3`, bounded retained catalogs (120 articles and 120 changelog entries), independent last-success/attempt/error states, detail archive and validated local cover/body image cache. GET catalog reads are offline-only. Entering the UI refreshes stale feeds, and explicit refresh can bypass the five-minute recent-response interval. Feed refreshes deduplicate; one failed source cannot replace or suppress the other. Existing entries stay available as the provider's first page rolls forward.

Article lists load the actual newest 30 JustMaier items. Missing or outdated bodies are then archived in the background, sequentially, without blocking the catalog. Detail reads share active requests, can read already-saved bodies, and preserve the prior body if a refresh fails. Catalog status shows how many bodies have been archived and any partial failure. Search covers title, author, tags and saved body; its scope is explicitly the saved archive.

`backend/civitai-updates-text.mjs` builds rich body HTML from a small vocabulary: paragraphs, headings, lists, emphasis, links, code, tables and approved images. No original attributes/styles/scripts/embeds are reused. Text and attributes are escaped. Image URLs must originate from the Civitai image hosts; media redirects are validated at every hop, including the verified `blobs-b2.civitai.com/file/blobs-managed-public/<id>` destination. Raster magic bytes are checked before serving. No credentials accompany media requests.

`src/civitai-updates.js` / `.css` provide the English-default/Korean-secondary Updates workspace: source tabs, counts, independent feed status/retry, type/tag/text filters, selected article, in-app rich body, body retry, truncation notice, date/author/provenance, keyboard list focus and a narrow-window list/detail switch. The optional source-reference link supplements the complete in-app reader; opening Civitai is not the working flow. Request and selection generations reject outdated browser responses, and unmount aborts requests/listeners/polling.

## Service contract

`createCivitaiUpdatesService({dataDir, fetchImpl=fetch})` returns `handle({method,path,query,body})` and `close()`. Mount before the generic Civitai handler.

| Route | Response / behavior |
| --- | --- |
| `GET /api/civitai/updates?source=all&q=&type=&tag=` | `{items, sources, counts, facets, observedAt}`. Sources: all/changelog/announcement/justmaier. List items omit bodies. |
| `POST /api/civitai/updates/refresh` | `{source:all\|articles\|changelog, force?:boolean}`; returns catalog and starts article body archival. Announcement/JustMaier aliases refresh the shared article source. |
| `GET /api/civitai/updates/:source/:id` | `{item, cached, warning}`; selected catalog item only. |
| `POST /api/civitai/updates/:source/:id/refresh` | Explicit article body retry with the same detail response. Changelog UI instead refreshes the changelog feed. |
| `GET /api/civitai/updates/media/:id` | Registered validated raster bytes; cached bytes work offline. |

Writes use the server's same-origin JSON boundary and `X-AWIW-Request: 1`. The client factory is `createCivitaiUpdates({icon,escapeHtml,toast})` with `render()`, `mount(element)`, `unmount()`.

## Evidence

- `node --test tests/civitai-updates.test.mjs tests/workspace-integration.test.mjs`: **14 passed**, including seven dedicated feed tests and seven actual HTTP workspace tests.
- Feed tests verify exact anonymous endpoints and Referer, classification, offline archive/search across restart, source-independent failure, identity/author/cursor/visibility rejection, stale-body fallback, HTML sanitization, registered media boundaries, allowed CDN redirect, unsafe redirect/HTML-image rejection and offline cached bytes.
- The HTTP Updates test mounts the actual frontend wrapper against `createApp`, exercises its automatic refresh, checks the required request marker, reads an in-app body through the dedicated route and restarts the whole app with cached content.
- Live read-only verification used an isolated `.development/legacy/tmp/updates-live-validation-*` database that was removed after closing. Both actual feeds returned ready: **113 changelog entries, 25 announcements and 5 other JustMaier articles**. Article **35315** returned a validated body (1,574 text characters / 2,138 sanitized HTML characters), with no warning. No real user database, model folder or account credential was involved. These counts are observation-time values, not application constants.

## Deliberate limits

- Refresh reads the latest 30 articles; it retains up to 120 across refreshes rather than crawling the entire historical site. Changelog refresh reads up to four native pages and retains 120.
- A body is bounded to 128 KiB of rendered HTML/text from at most 1 MiB provider input. Truncation is visible. Embeds, video, forms, arbitrary-host images and provider-specific interactive widgets are omitted.
- Successfully requested images are cached lazily; text archives are downloaded automatically. The media cache currently has no user-facing eviction control.
- A newly introduced provider shape or access policy can disable that feed until adapted; previously saved content remains visible with its recorded error. There is no remote editing or publishing in this module.
