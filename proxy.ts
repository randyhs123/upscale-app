import { NextRequest, NextResponse } from "next/server";
import { getAccessSettings, verifySignedValue } from "@/lib/security";

const SESSION_COOKIE = "cetak_naik_access";

export async function proxy(request: NextRequest) {
  const settings = getAccessSettings();
  if (!settings) return NextResponse.next();

  const path = request.nextUrl.pathname;
  if (path === "/login" || path === "/api/access" || path.startsWith("/_next")) {
    return NextResponse.next();
  }

  const signedSession = request.cookies.get(SESSION_COOKIE)?.value;
  const valid = await verifySignedValue(signedSession, "studio-access", settings.secret);
  if (valid) return NextResponse.next();

  if (path.startsWith("/api/")) {
    return NextResponse.json({ error: "Sesi sudah berakhir. Masuk lagi." }, { status: 401 });
  }

  const loginUrl = new URL("/login", request.url);
  loginUrl.searchParams.set("next", `${path}${request.nextUrl.search}`);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ["/((?!favicon.ico).*)"],
};
