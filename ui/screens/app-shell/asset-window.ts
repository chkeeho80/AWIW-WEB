// The app's asset window: any page asks for one asset and gets it, or null when the window was closed. The newest request
// wins and the one before gets null. With `use`, the window stays open while the page works with the chosen asset: true
// closes it, false says it could not be opened, null keeps it open quietly.
import type { createImageEditSourcePicker } from '../../parts/asset-picker/index.ts';

type Picker = ReturnType<typeof createImageEditSourcePicker>;
type Options = NonNullable<Parameters<typeof createImageEditSourcePicker>[0]>;
type Chosen = { assetId: string; name?: string; asset?: { id: string } };
type Request = {
  mediaType?: 'image' | 'video' | 'audio'; workflowFilter?: string;
  words?: (key: string, values?: Record<string, never>) => string | undefined;
  use?: (chosen: Chosen, isCurrent: () => boolean) => Promise<boolean | null>;
};

export function assetWindow(problem: (message: string) => void) {
  /** One window per kind: its kind is fixed when it is made. */
  const pickers = new Map<string, Picker>();
  let asked: Request = {}, answer: ((chosen: Chosen | null) => void) | null = null, page = 0;
  const settle = (chosen: Chosen | null) => { const waiting = answer; answer = null; waiting?.(chosen); return Boolean(waiting); };

  async function pickerOf(mediaType: NonNullable<Request['mediaType']>, workflowFilter = '') {
    const kind = `${mediaType}:${workflowFilter}`, { createImageEditSourcePicker: create } = await import('../../parts/asset-picker/index.ts');
    let picker = pickers.get(kind);
    if (picker) return picker;
    const host = document.createElement('div');
    host.hidden = true;
    document.body.append(host);
    picker = create({
      assetsOnly: true, assetMediaType: mediaType, ...(workflowFilter ? { workflowFilter } : {}), dialogContainer: () => document.body,
      getMessage: ((key, values) => asked.words?.(key, values as Record<string, never>)) as Options['getMessage'],
      onChoose: (chosen, isCurrent) => asked.use ? asked.use(chosen as Chosen, isCurrent) : settle(chosen as Chosen),
      onAssetsClose: () => settle(null), onError: message => { if (message) problem(message); },
    });
    picker.mount(host);
    pickers.set(kind, picker);
    return picker;
  }

  return {
    async choose(request: Request): Promise<Chosen | null> {
      const mine = page, picker = await pickerOf(request.mediaType ?? 'video', request.workflowFilter);
      if (mine !== page) return null;
      settle(null);
      asked = request;
      return new Promise(resolve => { answer = resolve; picker.openAssets(); });
    },
    /** The window belongs to the page that asked: it goes when the page does. */
    leave() { page++; for (const picker of pickers.values()) picker.closeAssets({ restoreFocus: false }); },
  };
}
