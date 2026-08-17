import { del } from "@vercel/blob";
import { NextResponse } from "next/server";
import { consumeRateLimit, hasValidSession, requestIdentity } from "@/lib/security";
import {
  DEFAULT_REAL_ESRGAN_VERSION,
  inputFor,
  isBlobUrl,
  isImageScale,
  isJobKind,
  isRealEsrganVersion,
  makeCleanupToken,
  versionFor,
} from "@/lib/prediction";

type PredictionResponse = {
  id: string;
  status?: string;
  output?: string | string[];
  error?: string;
  cleanup: string;
};

const idempotentResponses = new Map<string, { response: PredictionResponse; expiresAt: number }>();
const FINISHED = new Set(["succeeded", "failed", "canceled", "aborted"]);

export const maxDuration = 30;

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(request: Request) {
  if (!(await hasValidSession(request))) return jsonError("Sesi sudah berakhir. Masuk lagi.", 401);
  if (!process.env.REPLICATE_API_TOKEN) return jsonError("REPLICATE_API_TOKEN belum disetel di Vercel.", 500);

  const limit = consumeRateLimit(`prediction:${requestIdentity(request)}`, 6, 60 * 60 * 1000);
  if (!limit.allowed) {
    return NextResponse.json({ error: "Batas proses tercapai. Coba lagi nanti." }, { status: 429, headers: { "Retry-After": String(limit.retryAfter) } });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Data request tidak valid.", 400);
  }

  if (!body || typeof body !== "object") return jsonError("Data request tidak valid.", 400);
  const input = body as { type?: unknown; fileUrl?: unknown; settings?: unknown };
  if (input.type !== "image" || !isJobKind(input.type) || !isBlobUrl(input.fileUrl) || !input.settings || typeof input.settings !== "object") {
    return jsonError("Hanya upscale foto yang tersedia.", 400);
  }

  const settings = input.settings as { scale?: unknown; modelVersion?: unknown };
  const scale = isImageScale(settings.scale) ? settings.scale : null;
  if (!scale) return jsonError("Pengaturan upscale tidak valid.", 400);
  const modelVersion = isRealEsrganVersion(settings.modelVersion) ? settings.modelVersion : DEFAULT_REAL_ESRGAN_VERSION;

  const version = versionFor();
  if (!version) return jsonError("Versi model Replicate belum disetel di environment variable.", 500);

  const idempotencyKey = request.headers.get("idempotency-key")?.trim();
  const bodyFingerprint = JSON.stringify({ type: input.type, fileUrl: input.fileUrl, settings });
  const cacheKey = idempotencyKey ? `${requestIdentity(request)}:${idempotencyKey}:${bodyFingerprint}` : null;
  if (cacheKey) {
    const cached = idempotentResponses.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return NextResponse.json(cached.response);
    idempotentResponses.delete(cacheKey);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25_000);
  try {
    const replicateResponse = await fetch("https://api.replicate.com/v1/predictions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.REPLICATE_API_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ version, input: inputFor(input.fileUrl, scale, modelVersion) }),
      cache: "no-store",
      signal: controller.signal,
    });

    let prediction: { id?: string; status?: string; output?: string | string[]; error?: string };
    try {
      prediction = await replicateResponse.json() as typeof prediction;
    } catch {
      return jsonError("Respons Replicate tidak valid.", 502);
    }
    if (!replicateResponse.ok || !prediction.id) {
      return jsonError(prediction.error ?? "Real-ESRGAN belum bisa menerima file ini.", replicateResponse.status || 502);
    }

    const cleanup = await makeCleanupToken({ id: prediction.id, sourceUrl: input.fileUrl });
    const result: PredictionResponse = { id: prediction.id, status: prediction.status, output: prediction.output, cleanup };
    if (cacheKey) idempotentResponses.set(cacheKey, { response: result, expiresAt: Date.now() + 10 * 60 * 1000 });

    if (FINISHED.has(prediction.status ?? "")) {
      try { await del(input.fileUrl); } catch { /* cleanup fallback will retry later */ }
    }
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") return jsonError("Replicate terlalu lama merespons. Coba lagi.", 504);
    return jsonError(error instanceof Error ? error.message : "Replicate belum bisa menerima file ini.", 502);
  } finally {
    clearTimeout(timeout);
  }
}
