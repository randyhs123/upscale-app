import { del } from "@vercel/blob";
import { NextResponse } from "next/server";
import { hasValidSession } from "@/lib/security";
import { predictionUrl, readCleanupToken, isPredictionId } from "@/lib/prediction";

export const maxDuration = 30;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await hasValidSession(request))) return NextResponse.json({ error: "Sesi sudah berakhir. Masuk lagi." }, { status: 401 });
  if (!process.env.REPLICATE_API_TOKEN) return NextResponse.json({ error: "REPLICATE_API_TOKEN belum disetel di Vercel." }, { status: 500 });

  const { id } = await params;
  if (!isPredictionId(id)) return NextResponse.json({ error: "ID proses tidak valid." }, { status: 400 });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(`${predictionUrl(id)}/cancel`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.REPLICATE_API_TOKEN}` },
      cache: "no-store",
      signal: controller.signal,
    });
    let prediction: { status?: string; error?: string };
    try { prediction = await response.json() as typeof prediction; } catch { return NextResponse.json({ error: "Respons Replicate tidak valid." }, { status: 502 }); }
    if (!response.ok) return NextResponse.json({ error: prediction.error ?? "Proses Real-ESRGAN belum bisa dibatalkan." }, { status: response.status || 502 });

    const cleanup = await readCleanupToken(request.headers.get("x-cleanup-token"), id);
    if (cleanup) {
      try { await del(cleanup.sourceUrl); } catch { /* scheduled cleanup can retry */ }
    }
    return NextResponse.json({ status: prediction.status ?? "canceled" });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") return NextResponse.json({ error: "Pembatalan terlalu lama merespons." }, { status: 504 });
    return NextResponse.json({ error: error instanceof Error ? error.message : "Proses belum bisa dibatalkan." }, { status: 502 });
  } finally {
    clearTimeout(timeout);
  }
}
