const id = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);

// Pure owner lookups only. Selecting a registered image as a representative is
// adoption, not evidence that the image was generated for this Character.
export function createCharacterAssetGenerationVerifier({ peekImageAsset, peekComposerRequest, peekSavedEditAsset, peekEditSourceAsset, readCatalog }) {
  return async ({ assetId, receipt, kind }) => {
    const candidate = peekImageAsset(assetId);
    if (kind === 'character-job' && candidate && candidate.requestId === receipt.requestId && candidate.environmentId === receipt.environmentId) return candidate;
    let verified = false;
    if (kind === 'character-job' && receipt.kind === 'reference' && receipt.environmentId && receipt.requestId) {
      const owner = peekComposerRequest({ kind: 'image-edit', environmentId: receipt.environmentId, requestId: receipt.requestId });
      verified = owner?.status === 'complete' && owner.asset?.assetId === assetId && Boolean(owner.nativeId);
    } else if (kind === 'character-edit' && receipt.origin === 'character-edit' && id(receipt.characterEditToken)
      && !receipt.baselineRequestId && id(receipt.sourceAssetId)) {
      const owner = peekSavedEditAsset(assetId);
      verified = owner?.assetId === assetId && id(owner.environmentId) && id(owner.sourceId)
        && peekEditSourceAsset(owner.environmentId, owner.sourceId) === receipt.sourceAssetId;
    }
    if (!verified) return null;
    const row = readCatalog({ assetIds: [assetId] }).items.find(item => item.id === assetId);
    return row?.mediaType === 'image' ? { assetId, signature: row.signature } : null;
  };
}
