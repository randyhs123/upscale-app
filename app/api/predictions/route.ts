import { NextResponse } from "next/server";
import { makeCleanupToken, modelFor, type JobKind } from "@/lib/prediction";

type ImageSettings = {
  scale: "2x" | "4x" | "6x";
};

type VideoSettings = { resolution: "1080p" | "4k" };

type RequestBody = {
  type: JobKind;
  fileUrl: string;
  settings: ImageSettings | VideoSettings;
};

export const maxDuration = 60;

function isBlobUrl(value: string) {
  return /^https:\/\/[a-z0-9-]+\.(public\.)?blob\.vercel-storage\.com\//i.test(value);
}

export async function POST(request: Request) {
  if (!process.env.REPLICATE_API_TOKEN) {
    return NextResponse.json({ error: "REPLICATE_API_TOKEN belum disetel di Vercel." }, { status: 500 });
  }

  const body = (await request.json()) as RequestBody;
  if (!body || (body.type !== "image" && body.type !== "video") || !isBlobUrl(body.fileUrl)) {
    return NextResponse.json({ error: "Data file tidak valid." }, { status: 400 });
  }

  const model = modelFor(body.type);
  if (!model) {
    return NextResponse.json({ error: "Model Replicate belum disetel di environment variable." }, { status: 500 });
  }

  const input = body.type === "image"
    ? {
        image: body.fileUrl,
        enhance_model: "Standard V2",
        upscale_factor: (body.settings as ImageSettings).scale,
        output_format: "png",
      }
    : {
        video: body.fileUrl,
        target_resolution: (body.settings as VideoSettings).resolution,
        target_fps: 30,
      };

  const replicateResponse = await fetch(`https://api.replicate.com/v1/models/${model}/predictions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.REPLICATE_API_TOKEN}`,
      "Content-Type": "application/json",
      Prefer: "wait=1",
    },
    body: JSON.stringify({ input }),
    cache: "no-store",
  });

  const prediction = (await replicateResponse.json()) as {
    id?: string;
    status?: string;
    output?: string | string[];
    error?: string;
  };
  if (!replicateResponse.ok || !prediction.id) {
    return NextResponse.json({ error: prediction.error ?? "Topaz belum bisa menerima file ini." }, { status: replicateResponse.status || 502 });
  }

  return NextResponse.json({
    id: prediction.id,
    status: prediction.status,
    output: prediction.output,
    cleanup: await makeCleanupToken({ id: prediction.id, sourceUrl: body.fileUrl }),
  });
}
