export interface C2paManifest {
  claimGenerator: string;
  signatureValid: boolean;
  signedAt: string;
}

export function validateC2paManifest(manifest: C2paManifest): boolean {
  if (!manifest.signatureValid) {
    return false;
  }

  if (!manifest.claimGenerator || manifest.claimGenerator.trim().length === 0) {
    return false;
  }

  const parsedDate = Date.parse(manifest.signedAt);
  return !Number.isNaN(parsedDate);
}
