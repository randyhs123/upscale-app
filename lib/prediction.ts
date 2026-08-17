import { createSignedValue, verifySignedValue } from "@/lib/security";

export type JobKind = "image";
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

type CleanupPayload = { id: string; sourceUrl: string; expiresAt: number };

function toBase64Url(value: string) {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function fromBase64Url(value: string) {
  const base64 = value.replaceAll("-", "+").replaceAll("_", "/");
  const padded = base64 + "=".repeat((4 - base64.length % 4) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function cleanupSecret() {
  const secret = process.env.APP_AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error("APP_AUTH_SECRET must be configured for cleanup tokens.");
  return secret;
}

export async function makeCleanupToken(payload: Omit<CleanupPayload, "expiresAt">) {
  const encoded = toBase64Url(JSON.stringify({ ...payload, expiresAt: Date.now() + 60 * 60 * 1000 }));
  return createSignedValue(encoded, cleanupSecret());
}

export async function readCleanupToken(token: string | null, id: string) {
  if (!token) return null;
  const [encoded, signature] = token.split(".");
  if (!encoded || !signature || !(await verifySignedValue(token, encoded, cleanupSecret()))) return null;
  try {
    const payload = JSON.parse(fromBase64Url(encoded)) as CleanupPayload;
    return payload.id === id
      && payload.expiresAt > Date.now()
      && isBlobUrl(payload.sourceUrl)
      ? payload
      : null;
  } catch {
    return null;
  }
}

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

export function isBlobUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:"
      && url.hostname.endsWith(".blob.vercel-storage.com")
      && url.pathname.startsWith("/source/")
      && !url.username
      && !url.password;
  } catch {
    return false;
  }
}

export function isJobKind(value: unknown): value is JobKind {
  return value === "image";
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
