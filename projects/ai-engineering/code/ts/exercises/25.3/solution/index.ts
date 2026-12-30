export interface C2paManifest {
  claimGenerator: string;
  signatureValid: boolean;
  signedAt: string;
}

/**
 * `Date.parse` also reads "Nov 20 2026" and turns 30 February into 2 March, so
 * check the shape first, and check that the day exists afterwards.
 */
function isIsoDateTime(text: string): boolean {
  const day =
    /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/.exec(
      text,
    )?.[1];
  if (!day || Number.isNaN(Date.parse(text))) return false;
  return new Date(`${day}T00:00:00Z`).toISOString().startsWith(day);
}

export function validateC2paManifest(manifest: C2paManifest): boolean {
  if (!manifest.signatureValid) {
    return false;
  }

  if (!manifest.claimGenerator || manifest.claimGenerator.trim().length === 0) {
    return false;
  }

  return isIsoDateTime(manifest.signedAt);
}
