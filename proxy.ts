import { NextRequest, NextResponse } from "next/server";
import { getAccessSettings, isProductionConfigurationInvalid, SESSION_COOKIE, verifySignedValue } from "@/lib/security";

export async function proxy(request: NextRequest) {
  if (isProductionConfigurationInvalid()) {
    if (request.nextUrl.pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Konfigurasi akses production belum lengkap." }, { status: 503 });
    }
    return new NextResponse("Konfigurasi akses production belum lengkap.", { status: 503 });
  }

  const settings = getAccessSettings();
  if (!settings) return NextResponse.next();

  const path = request.nextUrl.pathname;
  if (path === "/login" || path === "/api/access" || path === "/api/blob/upload" || path === "/api/blob/cleanup" || path.startsWith("/_next/") || path === "/favicon.ico") {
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
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
