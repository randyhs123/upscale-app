import { NextResponse } from "next/server";
import { SESSION_COOKIE, SESSION_TTL_MS, consumeRateLimit, createSessionValue, getAccessSettings, requestIdentity, safeEqualStrings } from "@/lib/security";

export async function POST(request: Request) {
  const settings = getAccessSettings();
  if (!settings) {
    return NextResponse.json({ error: "Konfigurasi akses belum lengkap." }, { status: 503 });
  }

  const limit = consumeRateLimit(`access:${requestIdentity(request)}`, 10, 15 * 60 * 1000);
  if (!limit.allowed) {
    return NextResponse.json({ error: "Terlalu banyak percobaan. Coba lagi nanti." }, {
      status: 429,
      headers: { "Retry-After": String(limit.retryAfter) },
    });
  }

  let body: { code?: unknown };
  try {
    body = await request.json() as { code?: unknown };
  } catch {
    return NextResponse.json({ error: "Request tidak valid." }, { status: 400 });
  }

  if (typeof body.code !== "string" || body.code.length === 0 || !safeEqualStrings(body.code, settings.code)) {
    return NextResponse.json({ error: "Kode akses tidak cocok." }, { status: 401 });
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.set({
    name: SESSION_COOKIE,
    value: await createSessionValue(settings.secret),
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
    path: "/",
  });
  return response;
}

export async function DELETE() {
  const settings = getAccessSettings();
  if (!settings) {
    return NextResponse.json({ error: "Konfigurasi akses belum lengkap." }, { status: 503 });
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.set({
    name: SESSION_COOKIE,
    value: "",
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    maxAge: 0,
    path: "/",
  });
  return response;
}
