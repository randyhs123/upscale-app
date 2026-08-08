const encoder = new TextEncoder();

export const SESSION_COOKIE = "cetak_naik_access";

function toBase64Url(bytes: Uint8Array) {
  let value = "";
  bytes.forEach((byte) => {
    value += String.fromCharCode(byte);
  });
  return btoa(value).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

async function hmac(value: string, secret: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(value));
  return toBase64Url(new Uint8Array(signature));
}

export async function createSignedValue(value: string, secret: string) {
  return `${value}.${await hmac(value, secret)}`;
}

export async function verifySignedValue(token: string | undefined, value: string, secret: string) {
  if (!token) return false;
  const expected = await createSignedValue(value, secret);
  if (token.length !== expected.length) return false;

  let different = 0;
  for (let index = 0; index < token.length; index += 1) {
    different |= token.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return different === 0;
}

export function getAccessSettings() {
  const code = process.env.APP_ACCESS_CODE;
  const secret = process.env.APP_AUTH_SECRET;
  return code && secret && secret.length >= 32 ? { code, secret } : null;
}

export function isProductionConfigurationInvalid() {
  return process.env.NODE_ENV === "production" && !getAccessSettings();
}

export async function hasValidSession(request: Request) {
  const settings = getAccessSettings();
  if (!settings) return process.env.NODE_ENV !== "production";

  const cookieHeader = request.headers.get("cookie") ?? "";
  const session = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE}=`))
    ?.slice(SESSION_COOKIE.length + 1);
  return verifySignedValue(session, "studio-access", settings.secret);
}

type RateLimitEntry = { count: number; resetAt: number };
const rateLimits = new Map<string, RateLimitEntry>();

/** Best-effort protection for a single runtime; use an edge/WAF limiter for multi-instance guarantees. */
export function consumeRateLimit(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  const current = rateLimits.get(key);
  if (!current || current.resetAt <= now) {
    rateLimits.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: limit - 1, retryAfter: 0 };
  }
  if (current.count >= limit) {
    return { allowed: false, remaining: 0, retryAfter: Math.ceil((current.resetAt - now) / 1000) };
  }
  current.count += 1;
  return { allowed: true, remaining: limit - current.count, retryAfter: 0 };
}

export function requestIdentity(request: Request) {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    ?? request.headers.get("x-real-ip")
    ?? "unknown";
}
