import { mediaThumbnail } from "@/lib/media-storage";
import { hasValidSession } from "@/lib/security";
import { NextResponse } from "next/server";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await hasValidSession(request))) return NextResponse.json({ error: "Sesi sudah berakhir. Masuk lagi." }, { status: 401 });
  try {
    const { id } = await params;
    const { stream, size, mime } = await mediaThumbnail(id);
    return new Response(stream, {
      headers: {
        "Content-Type": mime,
        "Content-Length": String(size),
        "Content-Disposition": "inline",
        "Cache-Control": "private, max-age=86400, immutable",
      },
    });
  } catch {
    return NextResponse.json({ error: "Thumbnail media tidak ditemukan." }, { status: 404 });
  }
}
