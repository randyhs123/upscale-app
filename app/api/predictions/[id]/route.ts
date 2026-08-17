import { del } from "@vercel/blob";
import { NextResponse } from "next/server";
import { hasValidSession } from "@/lib/security";
import { predictionUrl, readCleanupToken, isPredictionId } from "@/lib/prediction";

export const maxDuration = 30;

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await hasValidSession(request))) return NextResponse.json({ error: "Sesi sudah berakhir. Masuk lagi." }, { status: 401 });
  if (!process.env.REPLICATE_API_TOKEN) return NextResponse.json({ error: "REPLICATE_API_TOKEN belum disetel di Vercel." }, { status: 500 });

  const { id } = await params;
  if (!isPredictionId(id)) return NextResponse.json({ error: "ID proses tidak valid." }, { status: 400 });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const replicateResponse = await fetch(predictionUrl(id), {
      headers: { Authorization: `Bearer ${process.env.REPLICATE_API_TOKEN}` },
      cache: "no-store",
      signal: controller.signal,
    });
    let prediction: { status?: string; output?: string | string[]; error?: string };
    try { prediction = await replicateResponse.json() as typeof prediction; } catch { return NextResponse.json({ error: "Respons Replicate tidak valid." }, { status: 502 }); }
    if (!replicateResponse.ok) return NextResponse.json({ error: prediction.error ?? "Status Real-ESRGAN tidak bisa dibaca." }, { status: replicateResponse.status || 502 });

    const finished = ["succeeded", "failed", "canceled", "aborted"].includes(prediction.status ?? "");
    if (finished) {
      const cleanup = await readCleanupToken(request.headers.get("x-cleanup-token"), id);
      if (cleanup) {
        try { await del(cleanup.sourceUrl); } catch { /* scheduled cleanup can retry */ }
      }
    }
    return NextResponse.json({ status: prediction.status, output: prediction.output, error: prediction.error, finished });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") return NextResponse.json({ error: "Status Replicate terlalu lama merespons." }, { status: 504 });
    return NextResponse.json({ error: error instanceof Error ? error.message : "Status proses tidak dapat diperiksa." }, { status: 502 });
  } finally {
    clearTimeout(timeout);
  }
}
