import { createSignedValue, verifySignedValue } from "@/lib/security";

export type JobKind = "image" | "video";

type CleanupPayload = { id: string; sourceUrl: string };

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
  const binary = atob(base64);
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function cleanupSecret() {
  return process.env.APP_AUTH_SECRET ?? process.env.REPLICATE_API_TOKEN ?? "development-only-secret";
}

export async function makeCleanupToken(payload: CleanupPayload) {
  const encoded = toBase64Url(JSON.stringify(payload));
  return createSignedValue(encoded, cleanupSecret());
}

export async function readCleanupToken(token: string | null, id: string) {
  if (!token) return null;
  const [encoded] = token.split(".");
  if (!encoded || !(await verifySignedValue(token, encoded, cleanupSecret()))) return null;
  try {
    const payload = JSON.parse(fromBase64Url(encoded)) as CleanupPayload;
    return payload.id === id && payload.sourceUrl.startsWith("https://") ? payload : null;
  } catch {
    return null;
  }
}

export function modelFor(kind: JobKind) {
  return kind === "video" ? process.env.REPLICATE_VIDEO_MODEL : process.env.REPLICATE_IMAGE_MODEL;
}

export function predictionUrl(id: string) {
  return `https://api.replicate.com/v1/predictions/${id}`;
}
