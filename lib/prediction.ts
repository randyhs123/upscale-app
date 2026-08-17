export type ImageScale = "2x" | "4x" | "6x";
export const REAL_ESRGAN_VERSIONS = [
  "General - RealESRGANplus",
  "General - v3",
  "Anime - anime6B",
] as const;
export type RealEsrganVersion = (typeof REAL_ESRGAN_VERSIONS)[number];
export const DEFAULT_REAL_ESRGAN_VERSION: RealEsrganVersion = "General - RealESRGANplus";

export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const IMAGE_LIMIT = 30 * 1024 * 1024;

export function versionFor() {
  const version = process.env.REPLICATE_IMAGE_VERSION;
  return version && /^[a-f0-9]{64}$/i.test(version) ? version : null;
}

export function predictionUrl(id: string) {
  return `https://api.replicate.com/v1/predictions/${encodeURIComponent(id)}`;
}

export function isPredictionId(value: string) {
  return /^[a-z0-9_-]{1,128}$/i.test(value);
}

export function isImageScale(value: unknown): value is ImageScale {
  return value === "2x" || value === "4x" || value === "6x";
}

export function isRealEsrganVersion(value: unknown): value is RealEsrganVersion {
  return typeof value === "string" && REAL_ESRGAN_VERSIONS.includes(value as RealEsrganVersion);
}

export function inputFor(fileUrl: string | File, scale: ImageScale, version: RealEsrganVersion = DEFAULT_REAL_ESRGAN_VERSION) {
  return { img: fileUrl, version, scale: Number(scale.slice(0, -1)), face_enhance: false, tile: 400 };
}
