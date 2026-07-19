import Replicate from "replicate";
import { NextResponse } from "next/server";
import { modelFor, type JobKind } from "@/lib/prediction";

type ImageScale = "2x" | "4x" | "6x";
type VideoResolution = "1080p" | "4k";

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/webm"];
const IMAGE_LIMIT = 30 * 1024 * 1024;
const VIDEO_LIMIT = 250 * 1024 * 1024;

export const maxDuration = 60;

function inputFor(kind: JobKind, file: File, scale: ImageScale, resolution: VideoResolution) {
  return kind === "image"
    ? {
        image: file,
        enhance_model: "Standard V2",
        upscale_factor: scale,
        output_format: "png",
      }
    : {
        video: file,
        target_resolution: resolution,
        target_fps: 30,
      };
}

export async function POST(request: Request) {
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "Upload langsung hanya tersedia saat development lokal." }, { status: 404 });
  }
  if (!process.env.REPLICATE_API_TOKEN) {
    return NextResponse.json({ error: "REPLICATE_API_TOKEN belum disetel di .env.local." }, { status: 500 });
  }

  const formData = await request.formData();
  const type = formData.get("type");
  const file = formData.get("file");
  const scale = formData.get("scale");
  const resolution = formData.get("resolution");
  if ((type !== "image" && type !== "video") || !(file instanceof File)) {
    return NextResponse.json({ error: "Data file tidak valid." }, { status: 400 });
  }

  const allowedTypes = type === "image" ? IMAGE_TYPES : VIDEO_TYPES;
  const sizeLimit = type === "image" ? IMAGE_LIMIT : VIDEO_LIMIT;
  if (!allowedTypes.includes(file.type) || file.size > sizeLimit) {
    return NextResponse.json({ error: "Format atau ukuran file tidak didukung." }, { status: 400 });
  }

  const model = modelFor(type);
  if (!model) {
    return NextResponse.json({ error: "Model Replicate belum disetel di .env.local." }, { status: 500 });
  }

  try {
    const replicate = new Replicate({
      auth: process.env.REPLICATE_API_TOKEN,
      fileEncodingStrategy: "upload",
    });
    const prediction = await replicate.predictions.create({
      model: model as `${string}/${string}`,
      input: inputFor(
        type,
        file,
        scale === "2x" || scale === "6x" ? scale : "4x",
        resolution === "4k" ? "4k" : "1080p",
      ),
      wait: 1,
    });
    return NextResponse.json({
      id: prediction.id,
      status: prediction.status,
      output: prediction.output as string | string[] | undefined,
      cleanup: "",
    });
  } catch (reason) {
    return NextResponse.json(
      { error: reason instanceof Error ? reason.message : "Replicate belum bisa menerima file ini." },
      { status: 502 },
    );
  }
}
