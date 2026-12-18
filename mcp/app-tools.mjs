import * as z from 'zod/v4';
import { createHttpTool } from './tool-support.mjs';
import { createAppManagementTools, createAppManagementExtraTools } from './app-management-tools.mjs';
import { createAppAssetTools } from './app-asset-tools.mjs';
import { createAppCivitaiTools } from './app-civitai-tools.mjs';
import { createAppVideoTools } from './app-video-tools.mjs';
import { createAppNativeComposerTools } from './app-native-composer-tools.mjs';
import { createAppAuthoringTools } from './app-authoring-tools.mjs';
import { createAppCharacterTools } from './app-character-tools.mjs';
import { createAppCharacterCheckTools } from './app-character-check-tools.mjs';
import { createAppCanvasTools } from './app-canvas-tools.mjs';
import { createReminiqueTool } from './reminique-tools.mjs';
import { createAppYouTubeTools } from './app-youtube-tools.mjs';
import {createAppVideoEditTools} from './app-video-edit-tools.mjs';
import {createAppImageTransformTools} from './app-image-transform-tools.mjs';
import {createAppSignatureTools} from './app-signature-tools.mjs';
import {createAppMotionTools} from './app-motion-tools.mjs';
import {createAppVoiceCharacterTools} from './app-voice-character-tools.mjs';
import {createAppStorageTools} from './app-storage-tools.mjs';

export function createAppTools(http) {
  return [
    createReminiqueTool(http),
    ...createAppManagementTools(http), ...createAppAssetTools(http), ...createAppCivitaiTools(http),
    ...createAppVideoTools(http), ...createAppVideoEditTools(http), ...createAppMotionTools(http), ...createAppVoiceCharacterTools(http), ...createAppImageTransformTools(http), ...createAppSignatureTools(http), ...createAppNativeComposerTools(http),
    ...createAppAuthoringTools(http), ...createAppCharacterTools(http), ...createAppCharacterCheckTools(http), ...createAppCanvasTools(http), ...createAppYouTubeTools(http), ...createAppManagementExtraTools(http), ...createAppStorageTools(http),
    createHttpTool(http, { name: 'operations_list', title: 'Read requested application operations',
      description: 'Read recent MCP operations awaiting local approval or their execution receipts. Chat-confirmed connections execute through their host tool-permission policy without another AWIW click. This read tool cannot approve, deny or execute a request.',
      inputSchema: z.strictObject({ status: z.enum(['pending', 'all']).default('pending') }),
      request: input => ({ path: '/api/mcp/operations', query: { ...input, view: 'summary' } }),
    }),
    createHttpTool(http, { name: 'operation_get', title: 'Read an application operation receipt',
      description: 'Read the original operationId and retained bounded result after a consequential call or uncertain reply. Pending means nothing executed and applies to original local-owner requests. Chat-confirmed running means execution has already started, not another approval wait: keep reading this same operationId until terminal to report its outcome. Completed means the named request returned; it is not final artwork approval, media verification or proof a background job finished. Inspect the domain result and current job status. Pending submitted arguments and owner-review details are excluded. Failed or uncertain requires the original domain recovery contract. Never create a new ID to retry unknown work. This read cannot approve or execute a request.',
      inputSchema: z.strictObject({ operationId: z.uuid() }),
      request: input => ({ path: `/api/mcp/operations/${encodeURIComponent(input.operationId)}`, query: { view: 'result' } }),
    }),
  ];
}
