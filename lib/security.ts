const encoder = new TextEncoder();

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
  return code && secret ? { code, secret } : null;
}
