import { del } from "@vercel/blob";
import { NextResponse } from "next/server";
import { predictionUrl, readCleanupToken } from "@/lib/prediction";

export const maxDuration = 60;

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!process.env.REPLICATE_API_TOKEN) {
    return NextResponse.json({ error: "REPLICATE_API_TOKEN belum disetel di Vercel." }, { status: 500 });
  }

  const { id } = await params;
  if (!/^[a-z0-9]+$/i.test(id)) return NextResponse.json({ error: "ID proses tidak valid." }, { status: 400 });

  const replicateResponse = await fetch(predictionUrl(id), {
    headers: { Authorization: `Bearer ${process.env.REPLICATE_API_TOKEN}` },
    cache: "no-store",
  });
  const prediction = (await replicateResponse.json()) as {
    status?: string;
    output?: string | string[];
    error?: string;
  };
  if (!replicateResponse.ok) {
    return NextResponse.json({ error: prediction.error ?? "Status Topaz tidak bisa dibaca." }, { status: replicateResponse.status || 502 });
  }

  const finished = prediction.status === "succeeded" || prediction.status === "failed" || prediction.status === "canceled" || prediction.status === "aborted";
  if (finished) {
    const cleanup = await readCleanupToken(new URL(request.url).searchParams.get("cleanup"), id);
    if (cleanup) {
      try {
        await del(cleanup.sourceUrl);
      } catch {
        // Cleanup gagal tidak boleh membuat hasil yang sudah selesai ikut gagal.
      }
    }
  }

  return NextResponse.json({ status: prediction.status, output: prediction.output, error: prediction.error });
}
