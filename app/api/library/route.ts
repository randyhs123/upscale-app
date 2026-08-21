import { NextResponse } from "next/server";
import { clearMedia, deleteMedia, listMediaItems, storeLocalMedia, storeRemoteMedia } from "@/lib/media-storage";
import { isPredictionId, predictionUrl } from "@/lib/prediction";
import { hasValidSession } from "@/lib/security";

export const maxDuration = 120;
const LOCAL_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const LOCAL_IMAGE_LIMIT = 100 * 1024 * 1024;

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function GET(request: Request) {
  if (!(await hasValidSession(request))) return jsonError("Sesi sudah berakhir. Masuk lagi.", 401);
  try {
    return NextResponse.json({ items: await listMediaItems() });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Library tidak dapat dibuka.", 500);
  }
}

export async function POST(request: Request) {
  if (!(await hasValidSession(request))) return jsonError("Sesi sudah berakhir. Masuk lagi.", 401);

  if (request.headers.get("content-type")?.includes("multipart/form-data")) {
    try {
      const formData = await request.formData();
      const file = formData.get("file");
      const model = formData.get("model");
      const scale = formData.get("scale");
      if (!(file instanceof File) || !LOCAL_IMAGE_TYPES.has(file.type) || file.size === 0 || file.size > LOCAL_IMAGE_LIMIT
        || typeof model !== "string" || model.length > 80
        || typeof scale !== "string" || scale.length > 8) {
        return jsonError("File Library tidak valid.", 400);
      }
      const item = await storeLocalMedia({
        data: new Uint8Array(await file.arrayBuffer()),
        mime: file.type,
        filename: file.name || "grid-result",
        model,
        scale,
      });
      return NextResponse.json({ item }, { status: 201 });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Hasil belum dapat disimpan.";
      return jsonError(message, message.includes("Batas penyimpanan") ? 507 : 502);
    }
  }

  if (!process.env.REPLICATE_API_TOKEN) return jsonError("REPLICATE_API_TOKEN belum disetel.", 500);

  let body: { predictionId?: unknown; filename?: unknown; model?: unknown; scale?: unknown };
  try { body = await request.json() as typeof body; } catch { return jsonError("Request tidak valid.", 400); }
  if (!isPredictionId(String(body.predictionId ?? ""))
    || typeof body.filename !== "string" || body.filename.length > 255
    || typeof body.model !== "string" || body.model.length > 80
    || typeof body.scale !== "string" || !["2x", "4x", "6x"].includes(body.scale)) {
    return jsonError("Metadata hasil tidak valid.", 400);
  }

  try {
    const predictionResponse = await fetch(predictionUrl(String(body.predictionId)), {
      headers: { Authorization: `Bearer ${process.env.REPLICATE_API_TOKEN}` },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    const prediction = await predictionResponse.json() as { status?: string; output?: string | string[]; error?: string };
    if (!predictionResponse.ok) return jsonError(prediction.error ?? "Hasil Real-ESRGAN tidak dapat dibaca.", predictionResponse.status || 502);
    const output = typeof prediction.output === "string" ? prediction.output : prediction.output?.[0];
    if (prediction.status !== "succeeded" || !output?.startsWith("https://")) return jsonError("File hasil belum tersedia.", 409);

    const item = await storeRemoteMedia({ id: String(body.predictionId), output, filename: body.filename, model: body.model, scale: body.scale });
    return NextResponse.json({ item }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Hasil belum dapat disimpan.";
    return jsonError(message, message.includes("Batas penyimpanan") ? 507 : 502);
  }
}

export async function DELETE(request: Request) {
  if (!(await hasValidSession(request))) return jsonError("Sesi sudah berakhir. Masuk lagi.", 401);
  const id = new URL(request.url).searchParams.get("id");
  if (id && !isPredictionId(id)) return jsonError("ID media tidak valid.", 400);
  try {
    if (id) await deleteMedia(id); else await clearMedia();
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Media belum dapat dihapus.", 500);
  }
}
