import Replicate from "replicate";
import { NextResponse } from "next/server";
import { hasValidSession } from "@/lib/security";
import { modelFor, inputFor, isImageScale, IMAGE_LIMIT, IMAGE_TYPES } from "@/lib/prediction";

export const maxDuration = 60;

export async function POST(request: Request) {
  if (!(await hasValidSession(request))) return NextResponse.json({ error: "Sesi sudah berakhir. Masuk lagi." }, { status: 401 });
  if (process.env.NODE_ENV === "production") return NextResponse.json({ error: "Upload langsung hanya tersedia saat development lokal." }, { status: 404 });
  if (!process.env.REPLICATE_API_TOKEN) return NextResponse.json({ error: "REPLICATE_API_TOKEN belum disetel di .env.local." }, { status: 500 });

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "Data file tidak valid." }, { status: 400 });
  }

  const file = formData.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Data file tidak valid." }, { status: 400 });
  if (!IMAGE_TYPES.includes(file.type as never) || file.size > IMAGE_LIMIT) {
    return NextResponse.json({ error: "Format atau ukuran foto tidak didukung." }, { status: 400 });
  }

  const scaleValue = formData.get("scale");
  const scale = isImageScale(scaleValue) ? scaleValue : "4x";
  const model = modelFor();
  if (!model) return NextResponse.json({ error: "Model Replicate belum disetel di .env.local." }, { status: 500 });

  try {
    const replicate = new Replicate({ auth: process.env.REPLICATE_API_TOKEN, fileEncodingStrategy: "upload" });
    const prediction = await replicate.predictions.create({
      model: model as `${string}/${string}`,
      input: inputFor(file, scale),
    });
    return NextResponse.json({ id: prediction.id, status: prediction.status, output: prediction.output as string | string[] | undefined, cleanup: "" });
  } catch (reason) {
    return NextResponse.json({ error: reason instanceof Error ? reason.message : "Replicate belum bisa menerima file ini." }, { status: 502 });
  }
}
