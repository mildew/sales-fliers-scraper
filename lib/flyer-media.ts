export interface FlyerMediaStrings {
  pdfData?: string;
  flyerData?: string;
  ionFlyerData?: string;
  screenshot?: string;
}

export interface FlyerMediaBlobs {
  pdfBlob?: Blob;
  flyerBlob?: Blob;
  ionFlyerBlob?: Blob;
  screenshotBlob?: Blob;
}

export const FLYER_MEDIA_PAIRS = [
  ["pdfData", "pdfBlob"],
  ["flyerData", "flyerBlob"],
  ["ionFlyerData", "ionFlyerBlob"],
  ["screenshot", "screenshotBlob"],
] as const;

export async function dataUriToBlob(dataUri: string): Promise<Blob | null> {
  try {
    const response = await fetch(dataUri);
    if (!response.ok) return null;
    return await response.blob();
  } catch {
    return null;
  }
}

export function hasLegacyMediaUris(result: Partial<FlyerMediaStrings>): boolean {
  return FLYER_MEDIA_PAIRS.some(([dataKey]) => {
    const value = result[dataKey];
    return typeof value === "string" && value.startsWith("data:");
  });
}

// Convert base64 data URIs to binary Blobs once, removing the huge strings so
// IndexedDB and React state hold compact Blob handles instead.
export async function materializeFlyerMedia<
  T extends FlyerMediaStrings & FlyerMediaBlobs,
>(raw: T): Promise<T> {
  const next: T = { ...raw };
  for (const [dataKey, blobKey] of FLYER_MEDIA_PAIRS) {
    const value = next[dataKey];
    if (typeof value !== "string" || !value.startsWith("data:")) continue;
    const blob = await dataUriToBlob(value);
    if (!blob) continue;
    (next as FlyerMediaStrings & FlyerMediaBlobs)[blobKey] = blob;
    delete next[dataKey];
  }
  return next;
}
