import { NextResponse } from "next/server";
import { mediaFile } from "@/lib/media-storage";
import { hasValidSession } from "@/lib/security";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await hasValidSession(request))) return NextResponse.json({ error: "Sesi sudah berakhir. Masuk lagi." }, { status: 401 });
  try {
    const { id } = await params;
    const { item, stream, size } = await mediaFile(id);
    const disposition = new URL(request.url).searchParams.has("download") ? "attachment" : "inline";
    return new Response(stream, {
      headers: {
        "Content-Type": item.mime,
        "Content-Length": String(size),
        "Content-Disposition": `${disposition}; filename="${item.filename}"`,
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch {
    return NextResponse.json({ error: "Media tidak ditemukan." }, { status: 404 });
  }
}
