# Civitai Studio WEB: Images and Articles

The new Studio is a real local editor and an explicitly reviewed unpublished-draft client. Merely opening, editing, importing, duplicating, saving, exporting or previewing a draft never uploads files or creates anything on Civitai. This implementation does not expose public publishing.

## Reference investigation

Inspected reference implementation under `C:\GitHub\AWIW-Desktop\src\awiw_desktop\core`:

- `civitai_studio.py`: durable ordered image snapshots, authoritative Gallery reads at submission, prompt/resource editing, per-image upload checkpoints, remote post identity recovery and separate metadata-visibility updates. Confirmed remote posts resume remaining work using remembered IDs instead of creating duplicates.
- `civitai_mcp.py`: image presign then binary PUT; exact native `post.createWithImages` payload; `post.updateImage`; `post.addResourceToImage`; article `article.upsert`; attachment multipart initialization, signed parts and completion.
- `civitai_article_document.py`: bounded document types, escaped text, explicit local/provider image identity and lossless representation boundaries. The WEB implementation chooses Markdown plus a shared safe renderer instead of importing the Desktop editor or its Qt boundary.
- `civitai_article_runtime.py`: review/checkpoint ownership, cover/body image staging, attachment staging, remembered upload results and explicit local draft state.
- `civitai_article_categories.py`: category is a cached provider tag `{id,name}`, emitted alongside ordinary tags; it is not a guessed `categoryId` provider field.

The native payload shapes were also checked against the provider's current primary sources:

- [Civitai post schema](https://github.com/civitai/civitai/blob/main/src/server/schema/post.schema.ts): ordered image inputs and explicit `publish` flag; metadata visibility and resource association mutations.
- [Civitai article schema](https://github.com/civitai/civitai/blob/main/src/server/schema/article.schema.ts): title/content, cover, tags, rating, attachments and draft status.

These are internal provider routes and can change. The implementation fails visibly when responses do not confirm the expected identities/state; it does not invent success.

## Implemented behavior

Images:

- Local draft shelf, persisted SQLite records and revisions, duplicate/remove/export/import.
- Pick actual Gallery images inside Studio, reuse the open draft or start a new one, up to 20 ordered images.
- Positive/negative prompt editing, explicit included version IDs/type/weight, generation metadata JSON and per-image metadata visibility.
- Reference hints retain source identity but are not automatically claimed as confirmed resource links.
- Exact outgoing review, separate explicit upload/submit, durable provider IDs and upload progress.
- Known post identity survives metadata/association failures; explicit review/resume applies pending work without recreating the post.

Articles:

- Title, tags, provider category refresh/cache, rating, Markdown body, safe live and expanded preview.
- Headings, emphasis, lists, blockquotes, code, links and body images referencing attached Gallery IDs; raw HTML stays text.
- Cover selection, body image selection/insertion, standard and user-saved templates.
- Browser-selected PDF/ZIP/JSON/YAML/TXT/Markdown/Python attachment staging: up to 10 files and 30 MiB each. No arbitrary local path is accepted.
- Native unpublished article creation/update preserving the confirmed provider article ID.
- Local duplicate includes staged attachments. JSON export/import carries the article document, editor metadata and Gallery identities; attachment binaries and image originals are not embedded in that document export.

## Integration contract

`createCivitaiStudioService({dataDir,client,tokenProvider,galleryProvider,fetchImpl=fetch})` returns `handle({method,path,query,body})` and `close()`.

Register this service **before** the broader Civitai namespace service. It owns `/api/civitai/studio/*` only and returns `null` outside that namespace.

| Route | Method | Purpose |
| --- | --- | --- |
| `/api/civitai/studio/drafts` | GET / POST | List / create Images or Article draft |
| `/drafts/:id` | GET / POST / DELETE | Read / revision-checked save / remove local record |
| `/drafts/:id/images` | POST | Add selected Gallery IDs, with expected revision |
| `/drafts/:id/attachments` | POST | Stage browser-selected `{name,base64,revision}` |
| `/drafts/:id/review` | POST | Validate exact images, create short-lived review nonce |
| `/drafts/:id/submit` | POST | Explicit reviewed `{nonce,revision}` submission |
| `/drafts/:id/recover` | POST | Verify user-supplied remote ID against uncertain local operation |
| `/drafts/:id/duplicate` | POST | Separate local copy with fresh upload state |
| `/drafts/:id/export` | GET | Local editor document JSON |
| `/assets/:id` | GET / DELETE | Read / remove draft-owned staged attachment |
| `/categories` | GET / POST | Read cache / explicitly refresh provider categories |
| `/templates` | GET / POST | Read standard/user templates / save local template |
| `/import` | POST | Import AWIW WEB Studio document |

Except the first row, routes above are relative to `/api/civitai/studio`.

The host needs a **42 MiB JSON request bound only for the attachment route** to accept the bounded 30 MiB base64 body. Other Studio JSON requests remain bounded by the normal local API body limit and module field limits.

`createCivitaiStudio({icon,escapeHtml,toast,navigate,openGallery,openPrompt})` returns `render`, `mount`, `unmount`, `open(payload)`. `open` accepts Gallery `{imageIds,source:'gallery',positive,negative}`; authoritative prompts/file metadata are read again from Gallery. Images supplied by arbitrary file paths or arbitrary remote URLs are rejected.

Frontend assets: `src/civitai-studio.js`, `src/civitai-studio.css`, `src/studio-markdown.js`. The shared Markdown module renders both local previews and provider HTML from escaped source text.

## Submission state and data boundaries

Each review is tied to draft revision and SHA-256 fingerprints of the exact selected image bytes and staged attachment bytes; it expires after ten minutes. Edit operations invalidate prior reviews. Same-draft mutations are serialized. Submission validates again and checks each image against the reviewed digest before upload.

The native Images request is `post.createWithImages` with `{json:{title,detail,tags,images:[{url,index,type,width,height,meta}],publish:false}}`. Metadata visibility and explicit resource association follow only after the post ID and exact image-ID list are persisted. Article requests are `article.upsert` with `status:'Draft'` and a remembered `id` on update.

Image uploads use `/api/v1/image-upload` and a validated HTTPS storage target. Storage PUTs never carry the Civitai API token. Upload targets use a bounded host allowlist; redirects, credentials, IP/private-host targets and unexpected ports are rejected. Attachment multipart parts additionally validate bucket/key/uploadId/partNumber/signature identity. An uncertain attachment completion resumes the same session and manifest rather than initializing a duplicate upload.

The draft is checkpointed as `creating` before a remote create request. A transport or invalid-response failure becomes `uncertain`, which blocks another create until the supplied remote ID is verified. A known post with pending visibility/resources becomes `partial`. Startup converts interrupted operations into explicit uncertain/partial states.

No original Gallery image is modified. Local annotations do not imply that the binary image was stripped. The UI explicitly distinguishes Civitai metadata visibility from removing metadata from the uploaded original image.

## Tests and remaining limits

`node --test tests/civitai-studio*.test.mjs`: 10 focused tests pass. They use fake providers only. They cover local-only editing, revision and byte-fingerprint fencing, exact unpublished post/article payloads, signed-PUT credential isolation, category representation, safe HTML, source preservation, ordered image metadata, partial post resume, uncertain create blocking, multipart completion resume and invalid upload hosts/attachment paths.

Syntax checks pass for backend, frontend and shared renderer. Real account upload/draft creation has **not** been attempted; the current user request did not authorize posting actual files remotely. Parent integration performs browser/local fixture QA.

Explicit differences from Desktop:

- Markdown is the initial WEB article authoring representation. Desktop rich-text color/underline, advanced list properties, embeds, inline timestamps and its native v5 document import are not yet represented. The WEB does not silently convert an unsupported Desktop document.
- JSON exports are editor documents referencing local Gallery image IDs. They are not portable binary archives; attachments must be selected separately when moving the document to another installation.
- No public publication or remote deletion action is provided. Existing image posts are not rewritten; duplicate creates a separate local draft and still requires a new explicit review to submit.
- Remote recovery depends on authenticated provider read support and strictly matching content identity. Provider cookie-only limitations are surfaced rather than bypassed.
- An image PUT interrupted after storage accepted it may leave an orphaned unpublished storage object. Completed uploads remain checkpointed and reused. Remote post creation itself is never automatically retried after an uncertain result.
- The storage host allowlist may need a documented update if Civitai changes its upload deployment.
