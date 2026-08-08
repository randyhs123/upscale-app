import { NextResponse } from "next/server";
import { consumeRateLimit, createSignedValue, getAccessSettings, requestIdentity } from "@/lib/security";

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

  if (typeof body.code !== "string" || body.code.length === 0 || body.code !== settings.code) {
    return NextResponse.json({ error: "Kode akses tidak cocok." }, { status: 401 });
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.set({
    name: "cetak_naik_access",
    value: await createSignedValue("studio-access", settings.secret),
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 30,
    path: "/",
  });
  return response;
}
