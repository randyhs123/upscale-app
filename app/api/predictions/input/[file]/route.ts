import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { openPredictionInput } from "@/lib/prediction-input";

export async function GET(request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const source = await openPredictionInput(file, new URL(request.url).searchParams.get("token"));
  if (!source) return NextResponse.json({ error: "File input tidak ditemukan." }, { status: 404 });

  return new Response(Readable.toWeb(source.stream) as ReadableStream, {
    headers: {
      "Content-Type": source.mime,
      "Content-Length": String(source.size),
      "Content-Disposition": `inline; filename="${file}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
