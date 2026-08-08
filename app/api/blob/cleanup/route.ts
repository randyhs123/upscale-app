import { del, list } from "@vercel/blob";
import { NextResponse } from "next/server";
import { hasValidSession } from "@/lib/security";

function hasCronAccess(request: Request) {
  const secret = process.env.CRON_SECRET;
  return Boolean(secret && request.headers.get("authorization") === `Bearer ${secret}`);
}

const MAX_PER_RUN = 100;
const RETENTION_MS = 24 * 60 * 60 * 1000;

export async function POST(request: Request) {
  if (!(await hasValidSession(request)) && !hasCronAccess(request)) return NextResponse.json({ error: "Sesi sudah berakhir. Masuk lagi." }, { status: 401 });
  if (!process.env.BLOB_READ_WRITE_TOKEN) return NextResponse.json({ error: "BLOB_READ_WRITE_TOKEN belum disetel." }, { status: 500 });

  let cursor: string | undefined;
  let removed = 0;
  const cutoff = Date.now() - RETENTION_MS;
  try {
    do {
      const page = await list({ prefix: "source/", cursor, limit: MAX_PER_RUN });
      for (const blob of page.blobs) {
        if (removed >= MAX_PER_RUN) break;
        const uploadedAt = new Date(blob.uploadedAt).getTime();
        if (Number.isFinite(uploadedAt) && uploadedAt < cutoff) {
          try { await del(blob.url); removed += 1; } catch { /* continue best-effort cleanup */ }
        }
      }
      cursor = page.hasMore && removed < MAX_PER_RUN ? page.cursor : undefined;
    } while (cursor);
    return NextResponse.json({ removed });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Cleanup tidak dapat dijalankan." }, { status: 502 });
  }
}
