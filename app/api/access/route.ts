import { NextResponse } from "next/server";
import { createSignedValue, getAccessSettings } from "@/lib/security";

const SESSION_COOKIE = "cetak_naik_access";

export async function POST(request: Request) {
  const settings = getAccessSettings();
  if (!settings) return NextResponse.json({ ok: true });

  const body = (await request.json()) as { code?: string };
  if (!body.code || body.code !== settings.code) {
    return NextResponse.json({ error: "Kode akses tidak cocok." }, { status: 401 });
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.set({
    name: SESSION_COOKIE,
    value: await createSignedValue("studio-access", settings.secret),
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 30,
    path: "/",
  });
  return response;
}
