import { NextResponse } from "next/server";
import { isPredictionId, predictionUrl } from "@/lib/prediction";
import { hasValidSession } from "@/lib/security";

export const maxDuration = 60;

function readOutput(output?: string | string[]) {
  if (typeof output === "string") return output;
  return Array.isArray(output) ? output[0] : undefined;
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await hasValidSession(request))) return NextResponse.json({ error: "Sesi sudah berakhir. Masuk lagi." }, { status: 401 });
  if (!process.env.REPLICATE_API_TOKEN) return NextResponse.json({ error: "REPLICATE_API_TOKEN belum disetel." }, { status: 500 });

  const { id } = await params;
  if (!isPredictionId(id)) return NextResponse.json({ error: "ID proses tidak valid." }, { status: 400 });

  try {
    const predictionResponse = await fetch(predictionUrl(id), {
      headers: { Authorization: `Bearer ${process.env.REPLICATE_API_TOKEN}` },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    const prediction = await predictionResponse.json() as { status?: string; output?: string | string[]; error?: string };
    if (!predictionResponse.ok) return NextResponse.json({ error: prediction.error ?? "Hasil Real-ESRGAN tidak dapat dibaca." }, { status: predictionResponse.status || 502 });

    const output = readOutput(prediction.output);
    if (prediction.status !== "succeeded" || !output || !output.startsWith("https://")) {
      return NextResponse.json({ error: "File hasil belum tersedia." }, { status: 409 });
    }

    const fileResponse = await fetch(output, { signal: AbortSignal.timeout(45_000) });
    if (!fileResponse.ok || !fileResponse.body) return NextResponse.json({ error: "File hasil tidak dapat diunduh." }, { status: 502 });

    const headers = new Headers();
    headers.set("Content-Type", fileResponse.headers.get("content-type") ?? "application/octet-stream");
    headers.set("Cache-Control", "private, no-store");
    const contentLength = fileResponse.headers.get("content-length");
    if (contentLength) headers.set("Content-Length", contentLength);
    return new Response(fileResponse.body, { headers });
  } catch (error) {
    if (error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError")) {
      return NextResponse.json({ error: "Unduhan hasil terlalu lama merespons." }, { status: 504 });
    }
    return NextResponse.json({ error: error instanceof Error ? error.message : "File hasil tidak dapat disimpan." }, { status: 502 });
  }
}
