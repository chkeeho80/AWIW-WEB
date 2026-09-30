import { app } from "/scripts/app.js";
import { api } from "/scripts/api.js";
import { element, installStyleOnce, setNativeWidgetValue } from "../_awiw_core/dom.js";
import {
    createV3PanelNotice,
    mountV3Panel,
    refreshV3PanelLifecycle,
    V3_PANEL_CONFIGURE_PRESENTATIONS,
} from "../_awiw_core/v3_panel.js";
import { registerV3PanelThemeExtension } from "../_awiw_core/v3_theme.js";


const NODE_ID = "Anythingwhatiwant_PromptCardLibrary";
const EXTENSION_NAME = "Anythingwhatiwant.PromptCardLibrary";
const STYLE_ID = "anythingwhatiwant-prompt-card-library-style";
const API_BASE = "/anythingwhatiwant/prompt-boards";
const EMPTY_CARD_OPTION = "(no prompt cards found)";
const CARD_ID_WIDGET = "card_id";
const BOARD_ID_WIDGET = "board_id";
const CARD_REVISION_WIDGET = "card_revision";
const NODE_STATES = new WeakMap();
const LIVE_PANEL_STATES = new Set();
const CONFIGURE_WRAPPED_NODE_TYPES = new WeakSet();
const CARD_COLORS = Object.freeze(["sand", "rose", "sage", "sky", "violet", "slate"]);
let writeQueue = Promise.resolve();


registerV3PanelThemeExtension(app);


function isCanonicalNode(node) {
    return node?.comfyClass === NODE_ID || node?.type === NODE_ID;
}


function previewWidgets(node) {
    return new Map(
        (Array.isArray(node?.widgets) ? node.widgets : [])
            .map((widget) => [widget?.name, widget]),
    );
}


function cardOptionsFromNodeDefinition(node) {
    const nodeData = node?.constructor?.nodeData;
    const spec = nodeData?.inputs?.[CARD_ID_WIDGET]
        ?? nodeData?.input?.required?.[CARD_ID_WIDGET]?.[1]
        ?? nodeData?.input?.optional?.[CARD_ID_WIDGET]?.[1];
    return Array.isArray(spec?.awiw_card_options)
        ? spec.awiw_card_options
        : [];
}


function normalizeCardOptions(records) {
    const normalized = [];
    const seen = new Set();
    for (const record of Array.isArray(records) ? records : []) {
        if (!record || typeof record !== "object") continue;
        const id = String(record.id ?? "").trim();
        const boardId = String(record.board_id ?? "").trim();
        if (!id || !boardId || seen.has(id)) continue;
        seen.add(id);
        normalized.push({
            id,
            board_id: boardId,
            label: String(record.label ?? id).trim() || id,
        });
    }
    return normalized;
}


function cardLabel(board, card) {
    const boardName = String(board?.name ?? "").trim() || "Prompt board";
    const id = String(card?.id ?? "").trim();
    const title = String(card?.title ?? "").trim();
    const cardName = title || `Content-only card · ${id.slice(0, 8)}`;
    return `${boardName} / ${cardName}`;
}


function cardOptionsFromLibrary(payload) {
    const records = [];
    for (const board of Array.isArray(payload?.boards) ? payload.boards : []) {
        const boardId = String(board?.id ?? "").trim();
        if (!boardId) continue;
        for (const card of Array.isArray(board?.cards) ? board.cards : []) {
            const id = String(card?.id ?? "").trim();
            if (!id) continue;
            records.push({ id, board_id: boardId, label: cardLabel(board, card) });
        }
    }
    return normalizeCardOptions(records);
}


function preserveComboValue(widget, value) {
    if (!widget) return;
    widget.options ??= {};
    if (!Array.isArray(widget.options.values)) return;
    if (!widget.options.values.includes(value)) {
        widget.options.values = [...widget.options.values, value];
    }
}


function applyCardOptions(node, state, records) {
    const cardWidget = previewWidgets(node).get(CARD_ID_WIDGET);
    if (!cardWidget) return false;
    const normalized = normalizeCardOptions(records);
    state.records = new Map(normalized.map((record) => [record.id, record]));
    cardWidget.options ??= {};
    cardWidget.options.getOptionLabel = state.getOptionLabel;
    const values = normalized.map((record) => record.id);
    const current = String(cardWidget.value ?? "");
    if (current && !values.includes(current)) values.push(current);
    cardWidget.options.values = values;
    node.setDirtyCanvas?.(true, false);
    return true;
}


async function fetchLibrary(fetchApi = (...args) => api.fetchApi(...args)) {
    const response = await fetchApi(API_BASE, { cache: "no-store" });
    let payload = {};
    try {
        payload = await response.json();
    } catch {
        payload = {};
    }
    if (!response?.ok || !Array.isArray(payload?.boards)) {
        throw new Error(String(payload?.error || "Could not read Prompt Card Library"));
    }
    return payload;
}


async function fetchCardRecord(
    boardId,
    cardId,
    fetchApi = (...args) => api.fetchApi(...args),
) {
    const path = `${API_BASE}/card?board_id=${encodeURIComponent(boardId)}`
        + `&card_id=${encodeURIComponent(cardId)}`;
    const response = await fetchApi(path, { cache: "no-store" });
    let payload = {};
    try {
        payload = await response.json();
    } catch {
        payload = {};
    }
    if (!response?.ok) {
        throw new Error(String(payload?.error || "Could not read the selected prompt card"));
    }
    if (
        typeof payload?.board_id !== "string"
        || typeof payload?.id !== "string"
        || typeof payload?.revision !== "string"
        || !payload.revision
    ) {
        throw new Error("Prompt Card Library returned an invalid card record");
    }
    return payload;
}


function applyCardRecord(
    node,
    record,
    {
        state,
        previousCallback = null,
        callbackThis = null,
        callbackArgs = [],
    } = {},
) {
    const widgets = previewWidgets(node);
    const required = [
        CARD_ID_WIDGET,
        BOARD_ID_WIDGET,
        CARD_REVISION_WIDGET,
    ];
    if (required.some((name) => !widgets.get(name))) return false;

    const values = new Map([
        [CARD_ID_WIDGET, record.id],
        [BOARD_ID_WIDGET, record.board_id],
        [CARD_REVISION_WIDGET, record.revision],
    ]);
    const changed = [];

    // Set the complete live reference before emitting any change notification.
    // The card id is committed last so observers never see a new identity with
    // the previous board or revision.
    for (const name of [
        CARD_REVISION_WIDGET,
        BOARD_ID_WIDGET,
        CARD_ID_WIDGET,
    ]) {
        const widget = widgets.get(name);
        const value = values.get(name);
        const previous = widget.value;
        preserveComboValue(widget, value);
        if (setNativeWidgetValue(widget, value, {
            node,
            canvas: app.canvas,
            invokeCallback: false,
        })) {
            changed.push([widget, value, previous]);
        }
    }

    if (state) state.acceptedCardId = record.id;
    for (const [widget, value, previous] of changed) {
        node.onWidgetChanged?.(widget.name, value, previous, widget);
    }
    previousCallback?.call(
        callbackThis ?? widgets.get(CARD_ID_WIDGET),
        record.id,
        ...callbackArgs,
    );
    if (changed.length) {
        node.graph?.incrementVersion?.();
        node.setDirtyCanvas?.(true, true);
    }
    return true;
}


async function materializeCardSelection(
    node,
    cardId,
    {
        state,
        requestToken,
        option,
        previousCallback = null,
        callbackThis = null,
        callbackArgs = [],
        fetchApi,
    },
) {
    try {
        const record = await fetchCardRecord(option.board_id, cardId, fetchApi);
        if (requestToken !== state.selectionToken) return false;
        if (record.id !== cardId || record.board_id !== option.board_id) {
            throw new Error("Prompt Card Library returned a different card");
        }
        return applyCardRecord(node, record, {
            state,
            previousCallback,
            callbackThis,
            callbackArgs,
        });
    } catch (error) {
        if (requestToken === state.selectionToken) {
            console.warn(
                `Anythingwhatiwant: could not materialize prompt card ${cardId}`,
                error,
            );
            node.setDirtyCanvas?.(true, false);
        }
        return false;
    }
}


async function refreshCardOptions(node, state, fetchApi = state?.fetchApi) {
    const token = ++state.refreshToken;
    try {
        const payload = await fetchLibrary(fetchApi);
        if (token !== state.refreshToken) return false;
        state.lastLibraryPayload = payload;
        return applyCardOptions(node, state, cardOptionsFromLibrary(payload));
    } catch (error) {
        if (token === state.refreshToken) {
            console.warn("Anythingwhatiwant: could not refresh Prompt Card Library", error);
        }
        return false;
    }
}


function installPromptCardLibraryPreviewBridge(node, { fetchApi, refresh = true } = {}) {
    if (!isCanonicalNode(node)) return false;
    const widgets = previewWidgets(node);
    const cardWidget = widgets.get(CARD_ID_WIDGET);
    if (
        !cardWidget
        || !widgets.get(BOARD_ID_WIDGET)
        || !widgets.get(CARD_REVISION_WIDGET)
    ) {
        return false;
    }

    let state = NODE_STATES.get(node);
    if (!state) {
        state = {
            acceptedCardId: String(cardWidget.value ?? ""),
            didRequestRefresh: false,
            fetchApi,
            initializedRecords: false,
            records: new Map(),
            refreshToken: 0,
            selectionToken: 0,
            wrappedWidgets: new WeakSet(),
            getOptionLabel(value) {
                const id = String(value ?? "");
                return state.records.get(id)?.label || id;
            },
        };
        NODE_STATES.set(node, state);
    } else if (fetchApi) {
        state.fetchApi = fetchApi;
    }

    if (!state.initializedRecords) {
        applyCardOptions(node, state, cardOptionsFromNodeDefinition(node));
        state.initializedRecords = true;
    } else {
        cardWidget.options ??= {};
        cardWidget.options.getOptionLabel = state.getOptionLabel;
    }
    const currentId = String(cardWidget.value ?? "");
    if (currentId) {
        preserveComboValue(cardWidget, currentId);
        state.acceptedCardId = currentId;
    }

    if (!state.wrappedWidgets.has(cardWidget)) {
        const previousCallback = cardWidget.callback;
        cardWidget.callback = function (value, ...args) {
            const requestedId = String(value ?? "");
            const acceptedId = state.acceptedCardId;
            const requestToken = ++state.selectionToken;
            const option = state.records.get(requestedId);

            // Comfy assigns a Combo value before invoking its callback. Keep
            // the last complete reference visible until the card read wins.
            cardWidget.value = acceptedId;
            node.setDirtyCanvas?.(true, false);
            if (!option || !requestedId) {
                return Promise.resolve(false);
            }
            return materializeCardSelection(node, requestedId, {
                state,
                requestToken,
                option,
                previousCallback,
                callbackThis: this,
                callbackArgs: args,
                fetchApi: state.fetchApi,
            });
        };
        state.wrappedWidgets.add(cardWidget);
    }

    if (refresh && !state.didRequestRefresh) {
        state.didRequestRefresh = true;
        state.refreshPromise = refreshCardOptions(node, state, state.fetchApi);
    }
    node.setDirtyCanvas?.(true, false);
    return true;
}


function restoreSerializedCardReference(node, serializedNode) {
    if (!isCanonicalNode(node) || !Array.isArray(serializedNode?.widgets_values)) {
        return false;
    }
    const cardIndex = (Array.isArray(node.widgets) ? node.widgets : [])
        .findIndex((widget) => widget?.name === CARD_ID_WIDGET);
    if (cardIndex < 0) return false;
    const savedId = serializedNode.widgets_values[cardIndex];
    if (typeof savedId !== "string" || !savedId) return false;

    installPromptCardLibraryPreviewBridge(node, { refresh: false });
    const cardWidget = previewWidgets(node).get(CARD_ID_WIDGET);
    preserveComboValue(cardWidget, savedId);
    cardWidget.value = savedId;
    const state = NODE_STATES.get(node);
    if (state) {
        state.selectionToken += 1;
        state.acceptedCardId = savedId;
    }
    node.setDirtyCanvas?.(true, false);
    return true;
}


function installConfigureRestore(nodeType, nodeData) {
    if (nodeData?.name !== NODE_ID || !nodeType?.prototype) return false;
    if (CONFIGURE_WRAPPED_NODE_TYPES.has(nodeType)) return true;
    const previous = nodeType.prototype.onConfigure;
    nodeType.prototype.onConfigure = function (serializedNode, ...args) {
        const result = previous?.call(this, serializedNode, ...args);
        restoreSerializedCardReference(this, serializedNode);
        return result;
    };
    CONFIGURE_WRAPPED_NODE_TYPES.add(nodeType);
    return true;
}


function safeId(value) {
    return String(value ?? "").trim();
}


function compactText(value, limit = 120) {
    const compact = typeof value === "string" ? value.replace(/\s+/gu, " ").trim() : "";
    if (compact.length <= limit) return compact;
    return `${compact.slice(0, Math.max(0, limit - 1)).trimEnd()}…`;
}


function cardDisplayLabel(card, limit = 56) {
    return compactText(card?.title, limit)
        || compactText(card?.content, limit)
        || "Empty card";
}


function revisionsMatch(left, right) {
    return safeId(left) === safeId(right);
}


function activeOutputState(state) {
    const boardId = safeId(state.panel?.readWidget(BOARD_ID_WIDGET));
    const cardId = safeId(state.panel?.readWidget(CARD_ID_WIDGET));
    const revision = safeId(state.panel?.readWidget(CARD_REVISION_WIDGET));
    const selection = { boardId, cardId, revision };
    if (!boardId && (!cardId || cardId === EMPTY_CARD_OPTION)) {
        return { kind: "empty", selection, board: null, card: null };
    }
    const board = findBoard(state.library, boardId);
    if (!board) return { kind: "missing", selection, board: null, card: null };
    const card = findCard(board, cardId);
    if (!card) return { kind: "missing", selection, board, card: null };
    if (!revisionsMatch(revision, card.revision)) {
        return { kind: "changed", selection, board, card };
    }
    return { kind: "active", selection, board, card };
}


async function copyPlainText(text) {
    const value = typeof text === "string" ? text : "";
    if (globalThis.navigator?.clipboard?.writeText) {
        await globalThis.navigator.clipboard.writeText(value);
        return;
    }
    if (globalThis.document?.body && typeof globalThis.document.execCommand === "function") {
        const helper = globalThis.document.createElement("textarea");
        helper.value = value;
        helper.setAttribute("readonly", "readonly");
        helper.style.position = "fixed";
        helper.style.opacity = "0";
        globalThis.document.body.appendChild(helper);
        helper.select?.();
        const copied = globalThis.document.execCommand("copy");
        helper.remove?.();
        if (copied) return;
    }
    throw new Error("Clipboard access is unavailable in this browser context.");
}


function normalizeLibrary(payload) {
    const source = payload?.snapshot ?? payload?.library ?? payload ?? {};
    const boards = Array.isArray(source.boards) ? source.boards.map((rawBoard) => ({
        id: safeId(rawBoard?.id),
        name: typeof rawBoard?.name === "string" ? rawBoard.name : "Untitled board",
        recent_card_id: safeId(rawBoard?.recent_card_id),
        cards: Array.isArray(rawBoard?.cards) ? rawBoard.cards.map((rawCard) => ({
            id: safeId(rawCard?.id),
            title: typeof rawCard?.title === "string" ? rawCard.title : "",
            content: typeof rawCard?.content === "string" ? rawCard.content : "",
            color: CARD_COLORS.includes(rawCard?.color) ? rawCard.color : CARD_COLORS[0],
            revision: safeId(rawCard?.revision),
            created_at: rawCard?.created_at ?? null,
            updated_at: rawCard?.updated_at ?? null,
        })).filter((card) => card.id) : [],
    })).filter((board) => board.id) : [];
    return {
        version: source.version ?? 1,
        revision: safeId(source.revision),
        recent_board_id: safeId(source.recent_board_id),
        boards,
    };
}


function findBoard(snapshot, boardId) {
    return snapshot?.boards?.find((board) => board.id === safeId(boardId)) ?? null;
}


function findCard(board, cardId) {
    return board?.cards?.find((card) => card.id === safeId(cardId)) ?? null;
}


function findCardLocation(snapshot, preferredBoardId, cardId) {
    const id = safeId(cardId);
    if (!id) return null;
    const preferredBoard = findBoard(snapshot, preferredBoardId);
    const preferredCard = findCard(preferredBoard, id);
    if (preferredBoard && preferredCard) return { board: preferredBoard, card: preferredCard };
    for (const board of snapshot?.boards ?? []) {
        const card = findCard(board, id);
        if (card) return { board, card };
    }
    return null;
}


function refreshLocalCardRecord(state, record) {
    const preserveDraft = isDraftDirty(state);
    const board = findBoard(state.library, record?.board_id);
    const card = findCard(board, record?.id);
    const revision = safeId(record?.revision);
    if (!board || !card || !revision) return false;
    card.revision = revision;
    if (typeof record.title === "string") card.title = record.title;
    if (typeof record.content === "string") card.content = record.content;
    if (CARD_COLORS.includes(record.color)) card.color = record.color;
    if (!preserveDraft && state.draftMode === "existing" && state.draftCardId === card.id) {
        loadDraft(state, card);
    }
    applyCardOptions(state.node, state, cardOptionsFromLibrary(state.library));
    return true;
}


function isCurrentLifecycle(state, token) {
    return token === state.lifecycleToken && !state.panel?.disposed;
}


function selectedBoard(state) {
    return findBoard(state.library, state.browseBoardId);
}


function selectedCard(state) {
    return findCard(selectedBoard(state), state.previewCardId);
}


async function fetchJson(path, options = {}, fetchApi = (...args) => api.fetchApi(...args)) {
    const request = { cache: "no-store", ...options };
    if (request.body && !request.headers) request.headers = { "Content-Type": "application/json" };
    const response = await fetchApi(path, request);
    let payload = {};
    try { payload = await response?.json?.(); } catch { payload = {}; }
    if (response?.ok === false) {
        const error = new Error(String(payload?.message || payload?.error || `Prompt board request failed (${response?.status ?? "unknown"})`));
        error.code = payload?.code;
        error.payload = payload;
        throw error;
    }
    return payload;
}


function installStyles() {
    installStyleOnce(STYLE_ID, `
        .awiw-v3-panel[data-awiw-v3-identity="prompt-card-library"] {
            container-type:inline-size; container-name:awiw-prompt-card-library;
        }
        .awiw-pb-v3 { display:flex; flex:1 1 auto; flex-direction:column; min-width:0; min-height:270px; gap:6px;
            font-size:var(--awiw-v3-font-control); line-height:1.32; }
        .awiw-pb-v3-active { height:58px; flex:0 0 58px; padding:7px 9px; overflow:hidden; border:1px solid var(--awiw-v3-border-subtle); border-radius:9px;
            background:color-mix(in srgb,var(--awiw-v3-surface-recessed) 78%,var(--awiw-v3-accent-soft)); }
        .awiw-pb-v3-active__head,.awiw-pb-v3-preview-actions,.awiw-pb-v3-status-row,.awiw-pb-v3-field-head,.awiw-pb-v3-actions { display:flex; align-items:center; }
        .awiw-pb-v3-active__head { height:13px; margin-bottom:2px; justify-content:space-between; gap:8px; color:var(--awiw-v3-faint); font-size:var(--awiw-v3-font-meta); font-weight:850; letter-spacing:.08em; text-transform:uppercase; }
        .awiw-pb-v3-active__board { min-width:0; overflow:hidden; color:var(--awiw-v3-accent); text-overflow:ellipsis; white-space:nowrap; }
        .awiw-pb-v3-active__title { overflow:hidden; color:var(--awiw-v3-text); font-size:var(--awiw-v3-font-body); font-weight:760; text-overflow:ellipsis; white-space:nowrap; }
        .awiw-pb-v3-active__snippet { margin-top:2px; overflow:hidden; color:var(--awiw-v3-muted); font-size:var(--awiw-v3-font-meta); text-overflow:ellipsis; white-space:nowrap; }
        .awiw-pb-v3-board-row { display:grid; height:var(--awiw-v3-control-height-configure); flex:0 0 var(--awiw-v3-control-height-configure); grid-template-columns:minmax(0,1fr) var(--awiw-v3-icon-button-size); gap:6px; }
        .awiw-pb-v3-board-row select,.awiw-pb-v3-search { width:100%; min-width:0; }
        .awiw-pb-v3-refresh { width:var(--awiw-v3-icon-button-size); height:var(--awiw-v3-control-height-configure); padding:0 !important; font-size:14px !important; }
        .awiw-pb-v3-search-wrap { position:relative; height:var(--awiw-v3-control-height-compact); flex:0 0 var(--awiw-v3-control-height-compact); }
        .awiw-pb-v3-search { height:var(--awiw-v3-control-height-compact); padding-left:27px !important; }
        .awiw-pb-v3-search-glyph { position:absolute; z-index:1; top:6px; left:9px; color:var(--awiw-v3-accent); pointer-events:none; }
        .awiw-pb-v3-cards { display:grid; min-height:126px; flex:1 1 126px; padding:2px; overflow-x:hidden; overflow-y:auto; grid-auto-rows:58px;
            grid-template-columns:repeat(2,minmax(0,1fr)); gap:6px; align-content:start; }
        .awiw-pb-v3-card { --pb-card-tone:#a88446; appearance:none; width:100%; min-width:0; height:58px; padding:7px 8px !important; overflow:hidden;
            border:1px solid color-mix(in srgb,var(--pb-card-tone) 30%,var(--awiw-v3-border-subtle)) !important; border-radius:8px !important;
            color:var(--awiw-v3-text) !important; background:color-mix(in srgb,var(--pb-card-tone) 17%,var(--awiw-v3-surface-recessed)) !important; text-align:left; cursor:pointer; }
        .awiw-pb-v3-card[data-color="rose"] { --pb-card-tone:#b36678; }
        .awiw-pb-v3-card[data-color="sage"] { --pb-card-tone:#5e9770; }
        .awiw-pb-v3-card[data-color="sky"] { --pb-card-tone:#5a8fb5; }
        .awiw-pb-v3-card[data-color="violet"] { --pb-card-tone:#8b69a0; }
        .awiw-pb-v3-card[data-color="slate"] { --pb-card-tone:#78808f; }
        .awiw-pb-v3-card:hover:not(:disabled) { filter:brightness(1.05); }
        .awiw-pb-v3-card.is-selected { border-color:color-mix(in srgb,var(--pb-card-tone) 75%,var(--awiw-v3-border-strong)) !important; box-shadow:0 0 0 1px color-mix(in srgb,var(--pb-card-tone) 20%,transparent); }
        .awiw-pb-v3-card__top { display:flex; min-width:0; align-items:center; gap:5px; }
        .awiw-pb-v3-card__title { min-width:0; flex:1 1 auto; overflow:hidden; font-size:var(--awiw-v3-font-control); font-weight:760; text-overflow:ellipsis; white-space:nowrap; }
        .awiw-pb-v3-card[data-title="off"] .awiw-pb-v3-card__top { height:42px; align-items:flex-start; }
        .awiw-pb-v3-card[data-title="off"] .awiw-pb-v3-card__title { display:-webkit-box; white-space:normal; line-height:1.35; -webkit-box-orient:vertical; -webkit-line-clamp:3; }
        .awiw-pb-v3-card__dot { width:5px; height:5px; flex:0 0 5px; border-radius:50%; background:var(--awiw-v3-accent); box-shadow:0 0 0 2px var(--awiw-v3-accent-soft); }
        .awiw-pb-v3-card__snippet { display:-webkit-box; margin-top:4px; overflow:hidden; color:var(--awiw-v3-muted); font-size:var(--awiw-v3-font-meta); line-height:1.25; -webkit-box-orient:vertical; -webkit-line-clamp:2; }
        .awiw-pb-v3-empty { grid-column:1/-1; margin:auto; padding:18px 10px; color:var(--awiw-v3-faint); font-size:var(--awiw-v3-font-label); text-align:center; }
        .awiw-pb-v3-preview-actions { min-height:var(--awiw-v3-control-height-compact); flex:0 0 var(--awiw-v3-control-height-compact); gap:6px; }
        .awiw-pb-v3-candidate { min-width:0; flex:1 1 auto; overflow:hidden; color:var(--awiw-v3-muted); font-size:var(--awiw-v3-font-label); text-overflow:ellipsis; white-space:nowrap; }
        .awiw-pb-v3-preview-actions button { min-width:max-content; height:var(--awiw-v3-control-height-compact); padding:0 9px !important; }
        .awiw-pb-v3-use { border-color:color-mix(in srgb,var(--awiw-v3-accent) 50%,var(--awiw-v3-border-control)) !important; color:var(--awiw-v3-accent) !important; background:var(--awiw-v3-accent-soft) !important; }
        .awiw-pb-v3-status-row {
            min-height:16px; flex:0 0 auto; align-items:flex-start; justify-content:space-between; gap:4px 8px;
            color:var(--awiw-v3-faint); font-size:var(--awiw-v3-font-meta);
        }
        .awiw-pb-v3-status {
            min-width:0; overflow:visible; overflow-wrap:anywhere; text-overflow:clip; white-space:normal;
        }
        .awiw-pb-v3-status[data-tone="success"] { color:var(--awiw-v3-success); }
        .awiw-pb-v3-status[data-tone="warning"] { color:var(--awiw-v3-warning); }
        .awiw-pb-v3-status[data-tone="error"] { color:var(--awiw-v3-error); }
        .awiw-pb-v3-count { flex:0 0 auto; }
        .awiw-pb-v3 button { appearance:none; border:1px solid var(--awiw-v3-border-control); border-radius:7px; padding:6px 9px;
            color:var(--awiw-v3-muted); background:var(--awiw-v3-control); font-family:inherit; font-size:var(--awiw-v3-font-action); font-weight:780; cursor:pointer; }
        .awiw-pb-v3 button:not(.awiw-pb-v3-card) { overflow:visible; overflow-wrap:normal; text-overflow:clip; white-space:nowrap; }
        .awiw-pb-v3 button:disabled,.awiw-pb-v3-config button:disabled { color:var(--awiw-v3-disabled-text); cursor:not-allowed; opacity:.62; }
        .awiw-pb-v3-configure[open] { display:flex; flex-direction:column; min-height:0; }
        .awiw-pb-v3-configure[open] > summary { flex:0 0 auto; }
        .awiw-pb-v3-configure[open] > .awiw-pb-v3-config-host { flex:1 1 auto; min-height:0; overflow:auto; }
        .awiw-pb-v3-config-host { display:flex !important; flex-direction:column; min-height:0; }
        .awiw-pb-v3-config { display:grid; min-height:0; flex:1 1 auto; grid-template-rows:auto minmax(190px,1fr); gap:0;
            font-size:var(--awiw-v3-font-control); line-height:1.35; }
        .awiw-pb-v3-config-section { display:grid; min-width:0; gap:6px; }
        .awiw-pb-v3-config-section:last-child { min-height:0; grid-template-rows:auto auto minmax(86px,1fr) auto auto auto auto auto; }
        .awiw-pb-v3-config-title { color:var(--awiw-v3-accent); font-size:var(--awiw-v3-font-label); font-weight:850; letter-spacing:.08em; text-transform:uppercase; }
        .awiw-pb-v3-board-tools { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:5px; }
        .awiw-pb-v3-board-tools input { grid-column:1/-1; }
        .awiw-pb-v3-board-tools input,.awiw-pb-v3-config input,.awiw-pb-v3-config select,.awiw-pb-v3-config textarea { width:100%; min-width:0; }
        .awiw-v3-panel[data-awiw-v3-identity="prompt-card-library"] .awiw-pb-v3-config :is(input,select,textarea,button) {
            font-family:Inter,ui-sans-serif,system-ui,sans-serif; }
        .awiw-v3-panel[data-awiw-v3-identity="prompt-card-library"] .awiw-pb-v3-config :is(input,select) {
            height:var(--awiw-v3-control-height-configure); padding:0 8px; font-size:var(--awiw-v3-font-control); line-height:1.2; }
        .awiw-v3-panel[data-awiw-v3-identity="prompt-card-library"] .awiw-pb-v3-config button {
            min-height:0; padding:0 8px; font-size:var(--awiw-v3-font-action); font-weight:720; line-height:1; }
        .awiw-pb-v3-config button { overflow:visible; overflow-wrap:normal; text-overflow:clip; white-space:nowrap; }
        .awiw-v3-panel[data-awiw-v3-identity="prompt-card-library"] .awiw-pb-v3-board-tools button { height:var(--awiw-v3-control-height-configure); }
        .awiw-v3-panel[data-awiw-v3-identity="prompt-card-library"] .awiw-pb-v3-config textarea {
            height:100%; min-height:86px; padding:7px 8px; resize:none; overflow-y:auto; font-size:var(--awiw-v3-font-control); line-height:1.42; }
        .awiw-pb-v3-field { display:grid; gap:4px; min-width:0; }
        .awiw-pb-v3-content-field { min-height:0; grid-template-rows:auto minmax(0,1fr); }
        .awiw-pb-v3-field-head { height:23px; justify-content:space-between; gap:8px; }
        .awiw-pb-v3-label { color:var(--awiw-v3-muted); font-size:var(--awiw-v3-font-label); font-weight:760; }
        .awiw-v3-panel[data-awiw-v3-identity="prompt-card-library"] .awiw-pb-v3-title-toggle {
            height:var(--awiw-v3-control-height-utility); min-width:66px; padding:0 8px; border-radius:999px; font-size:var(--awiw-v3-font-meta); font-weight:800; letter-spacing:.035em; }
        .awiw-pb-v3-title-toggle[data-enabled="true"],.awiw-pb-v3-auto[data-enabled="true"] { border-color:color-mix(in srgb,var(--awiw-v3-accent) 52%,var(--awiw-v3-border-control)); color:var(--awiw-v3-accent); background:var(--awiw-v3-accent-soft); }
        .awiw-pb-v3-paper-field { display:grid; min-width:0; gap:4px; }
        .awiw-pb-v3-palette { display:flex; width:100%; min-width:0; align-items:center; gap:4px; }
        .awiw-pb-v3-swatch { --pb-swatch:#a88446; width:var(--awiw-v3-control-height-compact); height:var(--awiw-v3-control-height-compact); padding:0 !important; flex:0 0 var(--awiw-v3-control-height-compact); background:var(--pb-swatch) !important; }
        .awiw-pb-v3-swatch[data-color="rose"] { --pb-swatch:#b36678; }
        .awiw-pb-v3-swatch[data-color="sage"] { --pb-swatch:#5e9770; }
        .awiw-pb-v3-swatch[data-color="sky"] { --pb-swatch:#5a8fb5; }
        .awiw-pb-v3-swatch[data-color="violet"] { --pb-swatch:#8b69a0; }
        .awiw-pb-v3-swatch[data-color="slate"] { --pb-swatch:#78808f; }
        .awiw-pb-v3-swatch[data-selected="true"] { border-color:var(--awiw-v3-text) !important; box-shadow:0 0 0 2px var(--awiw-v3-accent-soft); }
        .awiw-v3-panel[data-awiw-v3-identity="prompt-card-library"] .awiw-pb-v3-auto {
            width:64px; height:var(--awiw-v3-control-height-compact); padding:0 6px; flex:0 0 64px; font-size:var(--awiw-v3-font-meta); font-weight:800; letter-spacing:.03em; }
        .awiw-pb-v3-move { display:flex; min-width:0; flex:1 1 auto; gap:4px; }
        .awiw-v3-panel[data-awiw-v3-identity="prompt-card-library"] .awiw-pb-v3-move select {
            min-width:0; height:var(--awiw-v3-control-height-compact); padding:0 6px; flex:1 1 auto; font-size:var(--awiw-v3-font-control); }
        .awiw-v3-panel[data-awiw-v3-identity="prompt-card-library"] .awiw-pb-v3-move button {
            min-width:48px; height:var(--awiw-v3-control-height-compact); padding:0 8px; flex:0 0 48px; font-size:var(--awiw-v3-font-action); }
        .awiw-pb-v3-actions { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:5px; }
        .awiw-v3-panel[data-awiw-v3-identity="prompt-card-library"] .awiw-pb-v3-actions button {
            width:100%; min-width:0; height:var(--awiw-v3-control-height-compact); padding:0 8px; font-size:var(--awiw-v3-font-action); }
        .awiw-pb-v3-save-actions { display:grid; grid-template-columns:minmax(0,1fr); }
        .awiw-v3-panel[data-awiw-v3-identity="prompt-card-library"] .awiw-pb-v3-save-actions button {
            width:100%; min-width:0; height:var(--awiw-v3-control-height-compact); padding:0 8px; font-size:var(--awiw-v3-font-action); }
        .awiw-pb-v3-primary { border-color:color-mix(in srgb,var(--awiw-v3-accent) 50%,var(--awiw-v3-border-control)) !important; color:var(--awiw-v3-accent) !important; background:var(--awiw-v3-accent-soft) !important; }
        .awiw-pb-v3-danger.is-confirm { border-color:var(--awiw-v3-error) !important; color:var(--awiw-v3-error) !important; }
        @container awiw-prompt-card-library (max-width:320px) {
            .awiw-pb-v3-cards { grid-template-columns:1fr; }
        }
    `);
}


function loadDraft(state, card = selectedCard(state)) {
    state.draftMode = card ? "existing" : "new";
    state.draftCardId = card?.id ?? "";
    state.draftRevision = card?.revision ?? "";
    state.draftTitle = card?.title ?? "";
    state.draftContent = card?.content ?? "";
    state.draftColor = card?.color ?? CARD_COLORS[0];
    state.draftTitleEnabled = Boolean(card?.title?.trim());
    state.draftOrphaned = false;
}


function applyLibrary(state, payload, { boardId = "", cardId = "", preserveDraft = false } = {}) {
    const previousDraft = preserveDraft && isDraftDirty(state) ? {
        browseBoardId: state.browseBoardId,
        previewCardId: state.previewCardId,
        mode: state.draftMode,
        cardId: state.draftCardId,
        revision: state.draftRevision,
        title: state.draftTitle,
        content: state.draftContent,
        color: state.draftColor,
        titleEnabled: state.draftTitleEnabled,
        orphaned: state.draftOrphaned,
    } : null;
    state.library = normalizeLibrary(payload);
    const activeBoardId = safeId(state.panel?.readWidget(BOARD_ID_WIDGET));
    const activeCardId = safeId(state.panel?.readWidget(CARD_ID_WIDGET));
    const board = findBoard(state.library, previousDraft?.browseBoardId)
        ?? findBoard(state.library, boardId)
        ?? findBoard(state.library, state.browseBoardId)
        ?? findBoard(state.library, activeBoardId)
        ?? findBoard(state.library, state.library.recent_board_id)
        ?? state.library.boards[0]
        ?? null;
    state.browseBoardId = board?.id ?? "";
    const card = findCard(board, previousDraft?.previewCardId)
        ?? findCard(board, cardId)
        ?? findCard(board, state.previewCardId)
        ?? findCard(board, activeCardId)
        ?? findCard(board, board?.recent_card_id)
        ?? board?.cards?.[0]
        ?? null;
    state.previewCardId = card?.id ?? "";
    applyCardOptions(state.node, state, cardOptionsFromLibrary(state.library));
    if (previousDraft) {
        state.draftMode = previousDraft.mode;
        state.draftCardId = previousDraft.cardId;
        state.draftRevision = previousDraft.revision;
        state.draftTitle = previousDraft.title;
        state.draftContent = previousDraft.content;
        state.draftColor = previousDraft.color;
        state.draftTitleEnabled = previousDraft.titleEnabled;
        state.draftOrphaned = previousDraft.orphaned;
        const originalBoard = findBoard(state.library, previousDraft.browseBoardId);
        const originalCard = findCard(originalBoard, previousDraft.cardId);
        if (!originalBoard) {
            state.draftMode = "orphan";
            state.draftCardId = "";
            state.draftRevision = "";
            state.draftOrphaned = true;
        } else if (previousDraft.mode === "existing" && !originalCard) {
            state.browseBoardId = originalBoard.id;
            state.previewCardId = "";
            state.draftMode = "new";
            state.draftCardId = "";
            state.draftRevision = "";
            state.draftOrphaned = false;
        }
    } else {
        loadDraft(state, card);
    }
}


function isDraftDirty(state) {
    if (state.draftOrphaned) return true;
    const card = state.draftMode === "existing"
        ? findCard(selectedBoard(state), state.draftCardId)
        : null;
    if (!card) {
        return Boolean(
            state.draftTitle.trim()
            || state.draftContent.trim()
            || state.draftTitleEnabled,
        );
    }
    return state.draftTitle !== card.title
        || state.draftContent !== card.content
        || state.draftColor !== card.color
        || state.draftTitleEnabled !== Boolean(card.title.trim());
}


function canDiscardDraft(state) {
    if (!isDraftDirty(state)) return true;
    return typeof globalThis.window?.confirm !== "function"
        || globalThis.window.confirm("Discard the unsaved prompt card edits?");
}


async function hydrateDome(state) {
    const token = ++state.requestToken;
    const lifecycleToken = state.lifecycleToken;
    state.busy = true;
    state.notice = { text: "Loading Prompt Card Library…", tone: "info" };
    state.panel?.sync();
    try {
        const payload = await fetchLibrary(state.fetchApi);
        if (token !== state.requestToken || !isCurrentLifecycle(state, lifecycleToken)) return false;
        broadcastLibrary(payload, state);
        state.notice = null;
        return true;
    } catch (error) {
        if (token === state.requestToken && isCurrentLifecycle(state, lifecycleToken)) {
            state.notice = { text: error.message, tone: "error" };
        }
        return false;
    } finally {
        if (token === state.requestToken && isCurrentLifecycle(state, lifecycleToken)) {
            state.busy = false;
            state.panel?.sync();
        }
    }
}


async function hydrateDomeFromBridge(state) {
    if (!state.refreshPromise) return hydrateDome(state);
    const token = ++state.requestToken;
    const lifecycleToken = state.lifecycleToken;
    state.busy = true;
    state.notice = { text: "Loading Prompt Card Library…", tone: "info" };
    state.panel?.sync();
    try {
        await state.refreshPromise;
        if (
            token !== state.requestToken
            || !isCurrentLifecycle(state, lifecycleToken)
            || !state.lastLibraryPayload
        ) return false;
        broadcastLibrary(state.lastLibraryPayload, state);
        state.notice = null;
        return true;
    } catch (error) {
        if (token === state.requestToken && isCurrentLifecycle(state, lifecycleToken)) {
            state.notice = {
                text: error?.message || "Could not load Prompt Card Library",
                tone: "error",
            };
        }
        return false;
    } finally {
        if (token === state.requestToken && isCurrentLifecycle(state, lifecycleToken)) {
            state.busy = false;
            state.panel?.sync();
        }
    }
}


function broadcastLibrary(payload, sourceState, sourceOptions = {}) {
    for (const target of [...LIVE_PANEL_STATES]) {
        if (!target.panel || target.panel.disposed) {
            LIVE_PANEL_STATES.delete(target);
            continue;
        }
        if (target !== sourceState) {
            target.requestToken += 1;
            target.refreshToken += 1;
            target.selectionToken += 1;
            target.recentToken += 1;
            if (!target.mutationBusy) target.busy = false;
            if (target.pendingDelete) {
                target.pendingDelete = "";
                target.notice = {
                    text: "Library changed · deletion confirmation cleared",
                    tone: "warning",
                };
            }
        }
        applyLibrary(
            target,
            payload,
            target === sourceState
                ? sourceOptions
                : { preserveDraft: isDraftDirty(target) },
        );
        target.lastLibraryPayload = payload;
        target.panel.sync();
    }
}


async function mutateLibrary(state, path, body, { boardId = "", cardId = "", findNewBoard = false, findNewCard = false, preserveDraft = false } = {}) {
    if (state.busy) return null;
    const lifecycleToken = state.lifecycleToken;
    const mutationToken = ++state.mutationToken;
    const preserveLocalDraft = Boolean(preserveDraft && isDraftDirty(state));
    const before = state.library;
    state.busy = true;
    state.mutationBusy = true;
    state.notice = { text: "Saving…", tone: "info" };
    state.panel.sync();
    try {
        const operation = () => fetchJson(`${API_BASE}${path}`, {
            method: "POST",
            body: JSON.stringify({ ...body, expected_revision: before.revision }),
        }, state.fetchApi);
        const pending = writeQueue.then(operation, operation);
        writeQueue = pending.catch(() => undefined);
        const payload = await pending;
        const next = normalizeLibrary(payload);
        let nextBoardId = safeId(boardId || payload?.selected_board_id || payload?.board_id);
        let nextCardId = safeId(cardId || payload?.selected_card_id || payload?.card_id);
        if (findNewBoard && !nextBoardId) {
            const oldIds = new Set(before.boards.map((board) => board.id));
            nextBoardId = next.boards.find((board) => !oldIds.has(board.id))?.id ?? "";
        }
        if (findNewCard && nextBoardId && !nextCardId) {
            const oldIds = new Set((findBoard(before, nextBoardId)?.cards ?? []).map((card) => card.id));
            nextCardId = findBoard(next, nextBoardId)?.cards.find((card) => !oldIds.has(card.id))?.id ?? "";
        }
        if (!isCurrentLifecycle(state, lifecycleToken) || mutationToken !== state.mutationToken) {
            return null;
        }
        broadcastLibrary(next, state, {
            boardId: nextBoardId,
            cardId: nextCardId,
            preserveDraft: preserveLocalDraft,
        });
        return { payload, boardId: nextBoardId, cardId: nextCardId };
    } catch (error) {
        if (isCurrentLifecycle(state, lifecycleToken) && mutationToken === state.mutationToken) {
            state.notice = { text: error?.code === "stale_revision" ? "The library changed elsewhere. Refresh before saving." : error.message, tone: "error" };
        }
        return null;
    } finally {
        if (isCurrentLifecycle(state, lifecycleToken) && mutationToken === state.mutationToken) {
            state.mutationBusy = false;
            state.busy = false;
            state.panel.sync();
        }
    }
}


function createLibraryView(state) {
    const root = element("section", "awiw-pb-v3");
    root.dataset.awiwV3Density = "dense";
    const activeOutput = element("div", "awiw-pb-v3-active");
    const activeHead = element("div", "awiw-pb-v3-active__head");
    activeHead.append(element("span", "", "Active output"));
    const activeBoard = element("span", "awiw-pb-v3-active__board", "—");
    activeHead.append(activeBoard);
    const activeTitle = element("div", "awiw-pb-v3-active__title", "No active card");
    const activeSnippet = element("div", "awiw-pb-v3-active__snippet", "Choose a saved card, then press Use.");
    activeOutput.append(activeHead, activeTitle, activeSnippet);

    const boardRow = element("div", "awiw-pb-v3-board-row");
    const board = element("select");
    board.setAttribute?.("aria-label", "Browse prompt board");
    const refresh = element("button", "awiw-pb-v3-refresh", "");
    refresh.type = "button";
    refresh.append(element("span", "mdi mdi-refresh", ""));
    refresh.title = "Refresh prompt boards";
    refresh.setAttribute?.("aria-label", "Refresh prompt boards");
    boardRow.append(board, refresh);

    const searchWrap = element("div", "awiw-pb-v3-search-wrap");
    searchWrap.append(element("span", "mdi mdi-magnify awiw-pb-v3-search-glyph", ""));
    const search = element("input", "awiw-pb-v3-search");
    search.type = "search";
    search.placeholder = "Search titles and contents";
    search.autocomplete = "off";
    search.spellcheck = false;
    searchWrap.append(search);

    const cards = element("div", "awiw-pb-v3-cards awiw-v3-scroll-region");
    cards.setAttribute?.("role", "list");

    const actions = element("div", "awiw-pb-v3-preview-actions");
    const candidate = element("div", "awiw-pb-v3-candidate", "No card selected");
    const copy = element("button", "", "COPY");
    const use = element("button", "awiw-pb-v3-use", "USE CARD");
    copy.type = use.type = "button";
    actions.append(candidate, copy, use);

    const statusRow = element("div", "awiw-pb-v3-status-row");
    const status = element("div", "awiw-pb-v3-status", "Loading your boards…");
    const count = element("div", "awiw-pb-v3-count", "0 cards");
    statusRow.append(status, count);

    root.append(activeOutput, boardRow, searchWrap, cards, actions, statusRow);
    for (const target of [root, board, search, cards]) {
        for (const eventName of ["wheel", "pointerdown", "mousedown", "keydown", "contextmenu"]) {
            target.addEventListener(eventName, (event) => event.stopPropagation());
        }
    }
    board.addEventListener("change", () => {
        if (!canDiscardDraft(state)) { state.panel.sync(); return; }
        const next = findBoard(state.library, board.value);
        state.browseBoardId = next?.id ?? "";
        const card = findCard(next, next?.recent_card_id) ?? next?.cards?.[0] ?? null;
        state.previewCardId = card?.id ?? "";
        loadDraft(state, card);
        state.boardNameDraftTouched = false;
        state.pendingDelete = null;
        state.panel.sync();
    });
    refresh.addEventListener("click", () => { if (canDiscardDraft(state)) void hydrateDome(state); });
    search.addEventListener("input", () => { state.search = search.value; state.panel.sync(); });
    copy.addEventListener("click", async () => {
        const card = selectedCard(state);
        if (!card) return;
        try {
            await copyPlainText(card.content);
            state.notice = { text: `Copied ${cardDisplayLabel(card, 42)}`, tone: "success" };
        } catch (error) {
            state.notice = { text: error.message || "Could not copy the card", tone: "error" };
        }
        state.panel.sync();
    });
    use.addEventListener("click", async () => {
        const selectedBoardRecord = selectedBoard(state);
        const selectedCardRecord = selectedCard(state);
        if (!selectedBoardRecord || !selectedCardRecord || state.busy) return;
        const lifecycleToken = state.lifecycleToken;
        const recentToken = ++state.recentToken;
        const isCurrent = () => isCurrentLifecycle(state, lifecycleToken)
            && recentToken === state.recentToken;
        state.busy = true;
        state.notice = { text: "Checking the saved card…", tone: "info" };
        state.panel.sync();
        try {
            let liveRecord = await fetchCardRecord(
                selectedBoardRecord.id,
                selectedCardRecord.id,
                state.fetchApi,
            );
            if (!isCurrent()) return;
            if (
                liveRecord.board_id !== selectedBoardRecord.id
                || liveRecord.id !== selectedCardRecord.id
            ) {
                throw new Error("Prompt Card Library returned a different saved card.");
            }
            applyCardRecord(state.node, liveRecord, { state });
            refreshLocalCardRecord(state, liveRecord);
            state.notice = { text: "Saving recent-card history…", tone: "info" };
            state.panel.sync();

            const submit = (boardId, cardId, expectedRevision) => fetchJson(`${API_BASE}/recent`, {
                method: "POST",
                body: JSON.stringify({
                    board_id: boardId,
                    card_id: cardId,
                    expected_revision: expectedRevision,
                }),
            }, state.fetchApi);
            const operation = async () => {
                if (!isCurrent()) return { cancelled: true };
                let boardId = liveRecord.board_id;
                let cardId = liveRecord.id;
                let expectedRevision = state.library.revision;
                let payload;
                try {
                    payload = await submit(boardId, cardId, expectedRevision);
                } catch (error) {
                    if (error?.code !== "stale_revision") throw error;
                    if (!isCurrent()) return { cancelled: true };
                    const refreshedPayload = await fetchLibrary(state.fetchApi);
                    if (!isCurrent()) return { cancelled: true };
                    const refreshedLibrary = normalizeLibrary(refreshedPayload);
                    const liveLocation = findCardLocation(refreshedLibrary, boardId, cardId);
                    if (!liveLocation) {
                        const missingError = new Error(
                            "This card changed location or was deleted. Refresh before using it.",
                        );
                        missingError.latestLibraryPayload = refreshedPayload;
                        throw missingError;
                    }
                    liveRecord = await fetchCardRecord(
                        liveLocation.board.id,
                        liveLocation.card.id,
                        state.fetchApi,
                    );
                    if (!isCurrent()) return { cancelled: true };
                    boardId = liveRecord.board_id;
                    cardId = liveRecord.id;
                    expectedRevision = refreshedLibrary.revision;
                    payload = await submit(boardId, cardId, expectedRevision);
                }
                return {
                    payload,
                    record: liveRecord,
                };
            };
            const pending = writeQueue.then(operation, operation);
            writeQueue = pending.catch(() => undefined);
            const result = await pending;
            if (result?.cancelled) return;
            if (!isCurrent()) return;
            const finalLibrary = normalizeLibrary(result.payload);
            const location = findCardLocation(
                finalLibrary,
                result.record.board_id,
                result.record.id,
            );
            if (!location) throw new Error("The selected card disappeared before activation completed.");
            broadcastLibrary(finalLibrary, state, {
                boardId: location.board.id,
                cardId: location.card.id,
                preserveDraft: isDraftDirty(state),
            });
            applyCardRecord(state.node, {
                ...location.card,
                board_id: location.board.id,
            }, { state });
            state.notice = {
                text: isDraftDirty(state)
                    ? "Saved card activated · the unsaved draft remains open"
                    : "Card is now the active output",
                tone: "success",
            };
        } catch (error) {
            if (isCurrent()) {
                let currentPayload = error?.latestLibraryPayload ?? null;
                if (!currentPayload) {
                    try {
                        currentPayload = await fetchLibrary(state.fetchApi);
                    } catch {
                        currentPayload = null;
                    }
                }
                if (isCurrent() && currentPayload) {
                    applyLibrary(state, currentPayload, {
                        preserveDraft: isDraftDirty(state),
                    });
                }
            }
            if (isCurrent()) {
                state.notice = {
                    text: error?.message || "Could not activate this card",
                    tone: "error",
                };
            }
        } finally {
            if (isCurrent()) state.busy = false;
            if (isCurrent()) state.panel.sync();
        }
    });
    return {
        root,
        activeBoard,
        activeTitle,
        activeSnippet,
        board,
        refresh,
        search,
        cards,
        candidate,
        copy,
        use,
        status,
        count,
    };
}


function syncLibraryView(state) {
    const view = state.view;
    const library = state.library;
    view.board.replaceChildren(...(library.boards.length ? library.boards : [{ id: "", name: "No boards yet" }]).map((record) => {
        const option = element("option", "", record.name);
        option.value = record.id;
        return option;
    }));
    view.board.value = state.browseBoardId;
    view.board.disabled = state.busy || !library.boards.length;
    view.refresh.disabled = state.busy;
    view.search.value = state.search;
    const query = state.search.trim().toLocaleLowerCase();
    const cards = (selectedBoard(state)?.cards ?? []).filter((card) => !query
        || card.title.toLocaleLowerCase().includes(query)
        || card.content.toLocaleLowerCase().includes(query));
    const activeState = activeOutputState(state);
    const entries = cards.map((card) => {
        const hasTitle = Boolean(card.title.trim());
        const button = element("button", `awiw-pb-v3-card${card.id === state.previewCardId ? " is-selected" : ""}`);
        button.type = "button";
        button.dataset.color = card.color;
        button.dataset.title = hasTitle ? "on" : "off";
        button.title = [card.title.trim(), card.content.trim()].filter(Boolean).join("\n") || "Empty card";
        button.setAttribute?.("role", "listitem");
        const top = element("div", "awiw-pb-v3-card__top");
        const title = element(
            "span",
            "awiw-pb-v3-card__title",
            hasTitle ? card.title : (compactText(card.content, 92) || "Empty card"),
        );
        title.title = hasTitle ? card.title : (card.content || "Empty card");
        top.append(title);
        const isActive = activeState.kind === "active"
            && activeState.board?.id === state.browseBoardId
            && activeState.card?.id === card.id;
        if (isActive) {
            const dot = element("span", "awiw-pb-v3-card__dot");
            dot.setAttribute?.("aria-label", "Active output card");
            top.append(dot);
            button.setAttribute?.("aria-current", "true");
        }
        button.append(top);
        if (hasTitle) {
            const snippet = element("div", "awiw-pb-v3-card__snippet", compactText(card.content, 92) || "Title-only card");
            snippet.title = card.content || "Title-only card";
            button.append(snippet);
        }
        button.addEventListener("click", () => {
            if (!canDiscardDraft(state)) return;
            state.previewCardId = card.id;
            loadDraft(state, card);
            state.pendingDelete = null;
            state.panel.sync();
        });
        return button;
    });
    view.cards.replaceChildren(...(entries.length ? entries : [element("div", "awiw-pb-v3-empty", query ? "No matching cards." : "This board has no cards yet.")]));
    const card = selectedCard(state);
    if (activeState.card) {
        view.activeBoard.textContent = activeState.board?.name || activeState.selection.boardId;
        view.activeTitle.textContent = activeState.card.title.trim() || "Content-only card";
        view.activeSnippet.textContent = activeState.kind === "changed"
            ? `Saved card changed · ${compactText(activeState.card.content, 96)}`
            : (compactText(activeState.card.content, 100) || "This active card contains only its title.");
    } else if (activeState.kind === "missing") {
        view.activeBoard.textContent = activeState.selection.boardId || "missing board";
        view.activeTitle.textContent = "Saved card is missing";
        view.activeSnippet.textContent = activeState.selection.cardId || "Use another card to repair this node.";
    } else {
        view.activeBoard.textContent = "—";
        view.activeTitle.textContent = "No active card";
        view.activeSnippet.textContent = "Choose a saved card, then press Use.";
    }
    view.activeBoard.title = view.activeBoard.textContent;
    view.activeTitle.title = view.activeTitle.textContent;
    view.activeSnippet.title = activeState.card?.content || view.activeSnippet.textContent;
    view.candidate.textContent = card
        ? `Preview · ${cardDisplayLabel(card)}`
        : (state.draftMode === "new" ? "New card draft" : "No card selected");
    view.candidate.title = card
        ? `Preview · ${card.title.trim() || card.content.trim() || "Empty card"}`
        : view.candidate.textContent;
    const totalCards = selectedBoard(state)?.cards?.length ?? 0;
    view.count.textContent = `${totalCards} card${totalCards === 1 ? "" : "s"}`;
    let statusText = "Ready";
    let statusTone = "default";
    if (state.busy) {
        statusText = "Updating Prompt Card Library…";
    } else if (state.pendingDelete?.startsWith("board:")) {
        statusText = "Board deletion needs one more click";
        statusTone = "warning";
    } else if (state.pendingDelete?.startsWith("card:")) {
        statusText = "Card deletion needs one more click";
        statusTone = "warning";
    } else if (activeState.kind === "missing") {
        statusText = "Saved selection is missing · no automatic fallback";
        statusTone = "error";
    } else if (activeState.kind === "changed") {
        statusText = "Saved card changed · press Use to accept the revision";
        statusTone = "warning";
    } else if (state.draftOrphaned) {
        statusText = "Draft preserved · its original board was removed";
        statusTone = "warning";
    } else if (state.notice) {
        statusText = state.notice.text;
        statusTone = state.notice.tone;
    } else if (isDraftDirty(state)) {
        statusText = activeState.kind === "active"
            ? "Unsaved draft · active output is unchanged"
            : "Unsaved card draft";
        statusTone = "warning";
    } else if (activeState.kind === "active") {
        statusText = card?.id === activeState.card.id && state.browseBoardId === activeState.board.id
            ? "Active card is selected"
            : "Browsing only · active output is unchanged";
    } else if (!library.boards.length) {
        statusText = "Create your first board in Configure";
    } else {
        statusText = "Select a card and press Use to activate it";
    }
    view.status.textContent = statusText;
    view.status.dataset.tone = statusTone;
    view.status.title = statusText;
    view.copy.disabled = !card;
    view.use.disabled = !card || state.busy || (
        activeState.kind === "active"
        && activeState.board?.id === state.browseBoardId
        && activeState.card?.id === card.id
    );
}


function createManagementSections(state) {
    const root = element("div", "awiw-pb-v3-config");
    root.dataset.awiwV3Density = "dense";
    const boardSection = element("section", "awiw-pb-v3-config-section awiw-v3-panel__section");
    const boardHead = element("div", "awiw-v3-panel__section-head");
    boardHead.append(element("div", "awiw-pb-v3-config-title awiw-v3-panel__section-title", "Board"));
    boardSection.append(boardHead);
    const boardTools = element("div", "awiw-pb-v3-board-tools");
    const boardName = element("input");
    boardName.type = "text";
    boardName.placeholder = "Board name";
    boardName.autocomplete = "off";
    const createBoard = element("button", "", "CREATE");
    const renameBoard = element("button", "", "RENAME");
    const deleteBoard = element("button", "awiw-pb-v3-danger", "DELETE");
    boardTools.append(boardName, createBoard, renameBoard, deleteBoard);
    boardSection.append(boardTools);

    const cardSection = element("section", "awiw-pb-v3-config-section awiw-v3-panel__section");
    const cardHead = element("div", "awiw-v3-panel__section-head");
    cardHead.append(element("div", "awiw-pb-v3-config-title awiw-v3-panel__section-title", "Card editor"));
    cardSection.append(cardHead);
    const titleField = element("div", "awiw-pb-v3-field awiw-v3-panel__field");
    const titleHead = element("div", "awiw-pb-v3-field-head");
    titleHead.append(element("span", "awiw-pb-v3-label awiw-v3-panel__label", "Optional title"));
    const titleToggle = element("button", "awiw-pb-v3-title-toggle", "TITLE OFF");
    titleToggle.type = "button";
    titleHead.append(titleToggle);
    const title = element("input");
    title.type = "text";
    title.placeholder = "e.g. Moonlit portrait metadata";
    title.autocomplete = "off";
    titleField.append(titleHead, title);

    const contentField = element("label", "awiw-pb-v3-field awiw-pb-v3-content-field awiw-v3-panel__field");
    contentField.append(element("span", "awiw-pb-v3-label awiw-v3-panel__label", "Prompt or metadata"));
    const content = element("textarea");
    content.placeholder = "Paste the prompt fragment you want to keep…";
    content.spellcheck = true;
    contentField.append(content);

    const toneField = element("div", "awiw-pb-v3-paper-field");
    toneField.append(element("span", "awiw-pb-v3-label awiw-v3-panel__label", "Paper tone"));
    const palette = element("div", "awiw-pb-v3-palette");
    const swatches = new Map();
    for (const value of CARD_COLORS) {
        const swatch = element("button", "awiw-pb-v3-swatch", "");
        swatch.type = "button";
        swatch.dataset.color = value;
        swatch.title = `${value} paper tone`;
        swatch.setAttribute?.("aria-label", `${value} paper tone`);
        palette.append(swatch);
        swatches.set(value, swatch);
    }
    const autoColor = element("button", "awiw-pb-v3-auto", "AUTO OFF");
    autoColor.type = "button";
    autoColor.title = "New cards use a different random paper tone";
    palette.append(autoColor);
    toneField.append(palette);
    const moveField = element("div", "awiw-pb-v3-paper-field");
    moveField.append(element("span", "awiw-pb-v3-label awiw-v3-panel__label", "Move to board"));
    const moveTools = element("div", "awiw-pb-v3-move");
    const moveTarget = element("select");
    moveTarget.setAttribute?.("aria-label", "Move card to board");
    const move = element("button", "", "MOVE");
    move.type = "button";
    moveTools.append(moveTarget, move);
    moveField.append(moveTools);

    const cardActions = element("div", "awiw-pb-v3-actions");
    const newCard = element("button", "", "NEW");
    const duplicate = element("button", "", "DUPLICATE");
    const deleteCard = element("button", "awiw-pb-v3-danger", "DELETE");
    const saveActions = element("div", "awiw-pb-v3-save-actions");
    const saveCard = element("button", "awiw-pb-v3-primary", "SAVE NEW CARD");
    for (const button of [createBoard, renameBoard, deleteBoard, titleToggle, autoColor, move, newCard, duplicate, deleteCard, saveCard]) {
        button.type = "button";
    }
    cardActions.append(newCard, duplicate, deleteCard);
    saveActions.append(saveCard);
    const notice = createV3PanelNotice();
    cardSection.append(titleField, contentField, toneField, moveField, cardActions, saveActions, notice.root);
    root.append(boardSection, cardSection);

    for (const control of [root, boardName, title, content, moveTarget]) {
        for (const eventName of ["wheel", "pointerdown", "mousedown", "contextmenu"]) {
            control.addEventListener(eventName, (event) => event.stopPropagation());
        }
    }
    boardName.addEventListener("input", () => {
        state.boardNameDraft = boardName.value;
        state.boardNameDraftTouched = true;
        state.panel.sync();
    });
    title.addEventListener("input", () => { state.draftTitle = title.value; state.panel.sync(); });
    content.addEventListener("input", () => { state.draftContent = content.value; state.panel.sync(); });
    titleToggle.addEventListener("click", () => {
        if (titleToggle.disabled) return;
        state.pendingDelete = "";
        state.notice = null;
        state.draftTitleEnabled = !state.draftTitleEnabled;
        state.panel.sync();
        globalThis.window?.setTimeout?.(() => (state.draftTitleEnabled ? title : content).focus?.(), 0);
    });
    for (const [value, swatch] of swatches) {
        swatch.addEventListener("click", () => {
            if (swatch.disabled) return;
            state.pendingDelete = "";
            state.notice = null;
            state.node.properties.promptCardLibraryAutoColor = false;
            state.draftColor = value;
            state.node.graph?.change?.();
            state.node.setDirtyCanvas?.(true, true);
            state.panel.sync();
        });
    }
    autoColor.addEventListener("click", () => {
        if (autoColor.disabled) return;
        state.pendingDelete = "";
        state.notice = null;
        state.node.properties.promptCardLibraryAutoColor = !state.node.properties.promptCardLibraryAutoColor;
        state.node.graph?.change?.();
        state.node.setDirtyCanvas?.(true, true);
        state.panel.sync();
    });
    moveTarget.addEventListener("change", () => { state.moveTargetBoardId = moveTarget.value; state.panel.sync(); });
    createBoard.addEventListener("click", async () => {
        const name = state.boardNameDraft.trim();
        if (!name) return;
        const result = await mutateLibrary(state, "/board/save", { name }, { findNewBoard: true, preserveDraft: true });
        if (result) {
            state.boardNameDraft = selectedBoard(state)?.name ?? "";
            state.boardNameDraftTouched = false;
            state.notice = { text: `Created ${name}`, tone: "success" };
        }
        state.panel.sync();
    });
    renameBoard.addEventListener("click", async () => {
        const current = selectedBoard(state);
        const name = state.boardNameDraft.trim();
        if (!current || !name) return;
        const result = await mutateLibrary(state, "/board/save", { board_id: current.id, name }, { boardId: current.id, cardId: state.previewCardId, preserveDraft: true });
        if (result) {
            state.boardNameDraftTouched = false;
            state.notice = { text: `Renamed board to ${name}`, tone: "success" };
        }
        state.panel.sync();
    });
    deleteBoard.addEventListener("click", async () => {
        const current = selectedBoard(state);
        if (!current) return;
        if (state.pendingDelete !== `board:${current.id}`) {
            state.pendingDelete = `board:${current.id}`;
            state.notice = {
                text: isDraftDirty(state)
                    ? "Press Delete again to remove this board and discard the draft"
                    : "Press Delete again to remove this board",
                tone: "warning",
            };
            state.panel.sync();
            return;
        }
        state.pendingDelete = "";
        const result = await mutateLibrary(state, "/board/delete", { board_id: current.id });
        if (result) state.notice = { text: `Deleted ${current.name}`, tone: "success" };
        state.panel.sync();
    });
    newCard.addEventListener("click", () => {
        if (!canDiscardDraft(state) || !selectedBoard(state)) return;
        state.previewCardId = "";
        loadDraft(state, null);
        state.pendingDelete = "";
        state.panel.sync();
    });
    const saveDraft = async () => {
        const currentBoard = selectedBoard(state);
        const titleValue = state.draftTitle.trim();
        const contentHasText = Boolean(state.draftContent.trim());
        if (!currentBoard || state.busy) return;
        if (state.draftOrphaned) {
            state.notice = {
                text: "The draft's original board was removed. Copy it before choosing another board.",
                tone: "warning",
            };
            state.panel.sync();
            return;
        }
        if (state.draftTitleEnabled && !titleValue) {
            state.notice = { text: "Title is ON · give this card a title before saving", tone: "warning" };
            state.panel.sync();
            return;
        }
        if (!state.draftTitleEnabled && !contentHasText) {
            state.notice = { text: "Title is OFF · add prompt or metadata before saving", tone: "warning" };
            state.panel.sync();
            return;
        }
        const existing = state.draftMode === "existing" ? findCard(currentBoard, state.draftCardId) : null;
        const body = {
            board_id: currentBoard.id,
            title: state.draftTitleEnabled ? titleValue : "",
            content: state.draftContent,
            color: state.draftColor,
            color_mode: existing
                ? "manual"
                : (state.node.properties.promptCardLibraryAutoColor ? "random" : "manual"),
        };
        if (existing) {
            body.card_id = existing.id;
            body.expected_card_revision = state.draftRevision;
        }
        const result = await mutateLibrary(state, "/card/save", body, {
            boardId: currentBoard.id,
            cardId: existing?.id ?? "",
            findNewCard: !existing,
        });
        if (result) state.notice = { text: existing ? "Card changes saved" : "New card saved", tone: "success" };
        state.panel.sync();
    };
    saveCard.addEventListener("click", saveDraft);
    duplicate.addEventListener("click", async () => {
        const currentBoard = selectedBoard(state); const card = selectedCard(state);
        if (!currentBoard || !card) return;
        const result = await mutateLibrary(state, "/card/save", { board_id: currentBoard.id, source_card_id: card.id }, { boardId: currentBoard.id, findNewCard: true, preserveDraft: true });
        if (result) state.notice = { text: "Card duplicated", tone: "success" };
        state.panel.sync();
    });
    move.addEventListener("click", async () => {
        const currentBoard = selectedBoard(state); const card = selectedCard(state); const target = findBoard(state.library, state.moveTargetBoardId);
        if (!currentBoard || !card || !target || target.id === currentBoard.id || isDraftDirty(state)) return;
        const result = await mutateLibrary(state, "/card/move", {
            source_board_id: currentBoard.id, target_board_id: target.id, card_id: card.id, expected_card_revision: card.revision,
        }, { boardId: target.id, cardId: card.id });
        if (result) state.notice = { text: `Moved to ${target.name}`, tone: "success" };
        state.panel.sync();
    });
    deleteCard.addEventListener("click", async () => {
        const currentBoard = selectedBoard(state); const card = selectedCard(state);
        if (!currentBoard || !card) return;
        if (state.pendingDelete !== `card:${card.id}`) {
            state.pendingDelete = `card:${card.id}`;
            state.notice = {
                text: isDraftDirty(state)
                    ? "Press Delete again to remove this card and discard the draft"
                    : "Press Delete again to remove this card",
                tone: "warning",
            };
            state.panel.sync();
            return;
        }
        state.pendingDelete = "";
        const result = await mutateLibrary(state, "/card/delete", {
            board_id: currentBoard.id, card_id: card.id, expected_card_revision: card.revision,
        }, { boardId: currentBoard.id });
        if (result) state.notice = { text: "Card deleted", tone: "success" };
        state.panel.sync();
    });
    const sync = () => {
        const currentBoard = selectedBoard(state); const card = selectedCard(state);
        if (!state.boardNameDraftTouched || state.lastBoardId !== currentBoard?.id) {
            state.boardNameDraft = currentBoard?.name ?? state.boardNameDraft ?? "";
            state.lastBoardId = currentBoard?.id ?? "";
        }
        boardName.value = state.boardNameDraft;
        title.value = state.draftTitle;
        content.value = state.draftContent;
        title.hidden = !state.draftTitleEnabled;
        title.setAttribute?.("aria-hidden", String(!state.draftTitleEnabled));
        titleToggle.textContent = state.draftTitleEnabled ? "TITLE ON" : "TITLE OFF";
        titleToggle.dataset.enabled = String(state.draftTitleEnabled);
        titleToggle.setAttribute?.("aria-pressed", String(state.draftTitleEnabled));
        for (const [value, swatch] of swatches) {
            swatch.dataset.selected = String(value === state.draftColor);
        }
        const automatic = state.node.properties.promptCardLibraryAutoColor === true;
        autoColor.textContent = automatic ? "AUTO NEXT" : "AUTO OFF";
        autoColor.dataset.enabled = String(automatic);
        autoColor.setAttribute?.("aria-pressed", String(automatic));
        const targets = state.library.boards.filter((candidate) => candidate.id !== currentBoard?.id);
        moveTarget.replaceChildren(...(targets.length ? targets : [{ id: "", name: "No other board" }]).map((candidate) => {
            const option = element("option", "", candidate.name); option.value = candidate.id; return option;
        }));
        if (!targets.some((candidate) => candidate.id === state.moveTargetBoardId)) state.moveTargetBoardId = targets[0]?.id ?? "";
        moveTarget.value = state.moveTargetBoardId;
        const dirty = isDraftDirty(state);
        createBoard.disabled = state.busy || !state.boardNameDraft.trim();
        renameBoard.disabled = state.busy || !currentBoard || !state.boardNameDraft.trim() || state.boardNameDraft.trim() === currentBoard.name;
        deleteBoard.disabled = state.busy || !currentBoard;
        deleteBoard.classList.toggle("is-confirm", state.pendingDelete === `board:${currentBoard?.id}`);
        deleteBoard.textContent = state.pendingDelete === `board:${currentBoard?.id}` ? "DELETE?" : "DELETE";
        newCard.disabled = state.busy || !currentBoard;
        const inputValid = state.draftTitleEnabled
            ? Boolean(state.draftTitle.trim())
            : Boolean(state.draftContent.trim());
        saveCard.disabled = state.busy || !currentBoard || state.draftOrphaned || !inputValid || (!dirty && state.draftMode === "existing");
        saveCard.textContent = state.draftOrphaned
            ? "BOARD REMOVED"
            : (state.draftMode === "existing" ? "UPDATE CARD" : "SAVE NEW CARD");
        duplicate.disabled = state.busy || !card;
        const canMove = Boolean(
            card
            && state.draftMode === "existing"
            && state.draftCardId === card.id
            && !dirty
            && state.moveTargetBoardId,
        );
        move.disabled = state.busy || !canMove;
        moveTarget.disabled = state.busy || !canMove;
        deleteCard.disabled = state.busy || !card;
        titleToggle.disabled = state.busy || !currentBoard;
        title.disabled = state.busy || !currentBoard || !state.draftTitleEnabled;
        content.disabled = state.busy || !currentBoard;
        autoColor.disabled = state.busy || !currentBoard;
        for (const swatch of swatches.values()) swatch.disabled = state.busy || !currentBoard;
        deleteCard.classList.toggle("is-confirm", state.pendingDelete === `card:${card?.id}`);
        deleteCard.textContent = state.pendingDelete === `card:${card?.id}` ? "DELETE?" : "DELETE";
        if (state.notice) notice.set(state.notice.text, state.notice.tone); else if (dirty) notice.set("Unsaved card edits", "warning"); else notice.clear();
    };
    root.addEventListener("keydown", (event) => {
        if ((event.ctrlKey || event.metaKey) && event.key?.toLowerCase() === "s") {
            event.preventDefault?.();
            void saveDraft();
        }
        event.stopPropagation();
    });
    return { root, boardName, title, content, notice, sync };
}


function promptCardLibraryStatus(state) {
    if (state.busy) return "WORKING";
    if (state.pendingDelete) return "CONFIRM";
    const active = activeOutputState(state);
    if (active.kind === "missing") return "MISSING";
    if (active.kind === "changed") return "CHANGED";
    if (isDraftDirty(state)) return "DRAFT";
    if (active.kind === "empty") return "EMPTY";
    return "READY";
}


function promptCardLibraryConfigureLabel(state) {
    if (state.draftOrphaned) return "Configure · preserved draft · board removed";
    if (isDraftDirty(state)) return "Configure · unsaved card draft";
    const card = selectedCard(state);
    return card
        ? `Configure · edit ${cardDisplayLabel(card, 40)}`
        : "Configure · boards and cards";
}


function installPromptCardLibraryDome(node, { fetchApi } = {}) {
    if (!isCanonicalNode(node) || typeof node.addDOMWidget !== "function") return null;
    installPromptCardLibraryPreviewBridge(node, { fetchApi, refresh: false });
    const state = NODE_STATES.get(node);
    if (!state) return null;
    if (state.panel && !state.panel.disposed) {
        return refreshV3PanelLifecycle(state.panel);
    }
    installStyles();
    const hasDraftState = typeof state.draftMode === "string";
    const lifecycleToken = (state.lifecycleToken ?? 0) + 1;
    node.properties ??= {};
    if (typeof node.properties.promptCardLibraryAutoColor !== "boolean") {
        node.properties.promptCardLibraryAutoColor = false;
    }
    Object.assign(state, {
        node,
        fetchApi: fetchApi ?? state.fetchApi ?? ((...args) => api.fetchApi(...args)),
        library: state.library ?? normalizeLibrary({ boards: [] }),
        browseBoardId: state.browseBoardId ?? safeId(previewWidgets(node).get(BOARD_ID_WIDGET)?.value),
        previewCardId: state.previewCardId ?? safeId(previewWidgets(node).get(CARD_ID_WIDGET)?.value),
        search: state.search ?? "",
        busy: false,
        mutationBusy: false,
        requestToken: state.requestToken ?? 0,
        mutationToken: state.mutationToken ?? 0,
        recentToken: state.recentToken ?? 0,
        lifecycleToken,
        pendingDelete: "",
        moveTargetBoardId: state.moveTargetBoardId ?? "",
        notice: null,
        boardNameDraft: state.boardNameDraft ?? "",
    });
    if (!hasDraftState) loadDraft(state, null);
    const view = createLibraryView(state);
    state.view = view;
    const panel = mountV3Panel({
        node,
        canvas: app.canvas,
        title: "Prompt Card Library",
        subtitle: "Keep prompt fragments tidy and close at hand.",
        identity: "prompt-card-library",
        minimumWidth: 300,
        status: () => promptCardLibraryStatus(state),
        compactBlocks: [{ root: view.root, flex: { grow: 1 }, sync: () => syncLibraryView(state) }],
        configureLabel: () => promptCardLibraryConfigureLabel(state),
        configurePresentation: V3_PANEL_CONFIGURE_PRESENTATIONS.INTEGRATED,
        footer: "Anythingwhatiwant",
    });
    if (!panel) return null;
    state.panel = panel;
    LIVE_PANEL_STATES.add(state);
    panel.details.classList.add("awiw-pb-v3-configure");
    panel.configureBody.classList.add("awiw-pb-v3-config-host");
    const management = createManagementSections(state);
    state.management = management;
    panel.appendConfigure(management.root);
    panel.addSyncHook(() => management.sync());
    let unregisterConfigureFlex = null;
    const syncConfigureFlex = () => {
        if (panel.details.open && !unregisterConfigureFlex) {
            unregisterConfigureFlex = panel.registerFlexibleRegion(panel.details, { grow: 1 });
        } else if (!panel.details.open && unregisterConfigureFlex) {
            unregisterConfigureFlex();
            unregisterConfigureFlex = null;
        }
    };
    panel.details.addEventListener("toggle", syncConfigureFlex);
    panel.addDisposeHook(() => {
        state.requestToken += 1;
        state.refreshToken += 1;
        state.selectionToken += 1;
        state.mutationToken += 1;
        state.recentToken += 1;
        state.lifecycleToken += 1;
        state.didRequestRefresh = false;
        state.refreshPromise = null;
        state.lastLibraryPayload = null;
        LIVE_PANEL_STATES.delete(state);
        panel.details.removeEventListener?.("toggle", syncConfigureFlex);
        unregisterConfigureFlex?.();
        unregisterConfigureFlex = null;
    });
    syncConfigureFlex();
    panel.sync();
    void hydrateDomeFromBridge(state);
    return panel;
}


function getPromptCardLibraryState(node) {
    return NODE_STATES.get(node) ?? null;
}


app.registerExtension({
    name: EXTENSION_NAME,

    beforeRegisterNodeDef(nodeType, nodeData) {
        installConfigureRestore(nodeType, nodeData);
    },

    nodeCreated(node) {
        installPromptCardLibraryPreviewBridge(node);
        installPromptCardLibraryDome(node);
    },

    loadedGraphNode(node) {
        installPromptCardLibraryPreviewBridge(node);
        installPromptCardLibraryDome(node);
    },
});


export {
    API_BASE,
    BOARD_ID_WIDGET,
    CARD_ID_WIDGET,
    CARD_REVISION_WIDGET,
    NODE_ID,
    applyCardOptions,
    applyCardRecord,
    cardOptionsFromLibrary,
    cardOptionsFromNodeDefinition,
    fetchCardRecord,
    fetchLibrary,
    installConfigureRestore,
    getPromptCardLibraryState,
    installPromptCardLibraryDome,
    installPromptCardLibraryPreviewBridge,
    materializeCardSelection,
    normalizeCardOptions,
    preserveComboValue,
    refreshCardOptions,
    restoreSerializedCardReference,
};
