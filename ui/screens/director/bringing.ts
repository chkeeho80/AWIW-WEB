// Bringing something in from the library or from another film, through the app's one asset chooser.
import { createImageEditSourcePicker } from '../../parts/asset-picker/index.ts';
import type { Card } from '../../data/director-types.ts';
import type { Asset } from '../../data/asset-picker.ts';
import type { Desk } from './desk.ts';
import { nearestRatio } from './rules.ts';
import { tr } from './words.ts';

const WORDS: Record<string, string> = { assetsTitle: 'libraryTitle', assetsDescription: 'libraryHelp', useThis: 'libraryUse', choose: 'libraryUse', choosing: 'loading', loading: 'loading', search: 'search', empty: 'noItems', noMatches: 'noItems', pageEmpty: 'noItems' };

/** A thing of the library is held where it is; a file only another film keeps is copied onto this board. */
function carry(desk: Desk, { id, film, mediaType: kind, width, height, audioKind }: Asset, name: string) {
  const props: Partial<Card> = { title: (film ? film.title : name).slice(0, 80) }, mode = film?.mode || audioKind || '';
  if (kind === 'audio') props.mode = mode === 'music' || film?.fileId && mode === 'sound' ? mode : 'voice';
  if (film?.fileId) return desk.bring(kind, props, { boardId: film.id, fileId: film.fileId });
  if (kind !== 'audio' && width && height) Object.assign(props, { size: [width, height], ratio: nearestRatio([width, height]) });
  return desk.bring(kind, { ...props, assetId: film?.assetId || id });
}

/** The chooser over this screen; it is open while the desk says something is being picked from the library. */
export function libraryPicker(desk: Desk, host: HTMLElement) {
  const { iconPath, fetcher } = desk.options, picker = createImageEditSourcePicker({
    assetsOnly: true, assetMediaTypes: ['image', 'video', 'audio'], film: () => desk.board?.id || '', iconPath, fetcher, dialogContainer: () => document.body,
    getMessage: key => WORDS[key] && tr(WORDS[key]),
    onChoose: async value => { if (!('asset' in value) || !value.asset) return false; await carry(desk, value.asset, value.name); return true; },
    onAssetsClose: () => { if (desk.picking?.what === 'library') { desk.picking = null; desk.forget(); desk.paint(); } },
  });
  picker.mount(host);
  let open = false;
  return {
    follow() { const wanted = desk.picking?.what === 'library'; if (wanted === open) return; open = wanted; if (wanted) picker.openAssets(); },
    end: () => picker.unmount(),
  };
}
