let opened: { host: HTMLElement; id: string } | undefined;
/** The one work that is open in the library, told by its screen; the star sees it when it is talked to there. */
export function reportDetail(host: HTMLElement, id?: string) {
  if (id) opened = { host, id }; else if (opened?.host === host) opened = undefined;
}
export const openedWork = () => opened?.host.isConnected && opened.host.getClientRects().length ? opened.id : undefined;
