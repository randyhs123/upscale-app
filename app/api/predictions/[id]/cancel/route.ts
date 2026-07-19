import { del } from "@vercel/blob";
import { NextResponse } from "next/server";
import { predictionUrl, readCleanupToken } from "@/lib/prediction";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!process.env.REPLICATE_API_TOKEN) {
    return NextResponse.json({ error: "REPLICATE_API_TOKEN belum disetel di Vercel." }, { status: 500 });
  }

  const { id } = await params;
  if (!/^[a-z0-9]+$/i.test(id)) return NextResponse.json({ error: "ID proses tidak valid." }, { status: 400 });

  const response = await fetch(`${predictionUrl(id)}/cancel`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.REPLICATE_API_TOKEN}` },
    cache: "no-store",
  });
  const prediction = (await response.json()) as { status?: string; error?: string };
  if (!response.ok) {
    return NextResponse.json({ error: prediction.error ?? "Proses Topaz belum bisa dibatalkan." }, { status: response.status || 502 });
  }

  const cleanup = await readCleanupToken(new URL(request.url).searchParams.get("cleanup"), id);
  if (cleanup) {
    try {
      await del(cleanup.sourceUrl);
    } catch {
      // Pembatalan Topaz tetap berhasil walau pembersihan file sementara gagal.
    }
  }

  return NextResponse.json({ status: prediction.status ?? "canceled" });
}
