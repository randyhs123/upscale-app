import Replicate from "replicate";
import { NextResponse } from "next/server";
import { consumeRateLimit, hasValidSession, requestIdentity } from "@/lib/security";
import { DEFAULT_REAL_ESRGAN_VERSION, versionFor, inputFor, isImageScale, isRealEsrganVersion, IMAGE_LIMIT, IMAGE_TYPES } from "@/lib/prediction";

export const maxDuration = 60;

export async function POST(request: Request) {
  if (!(await hasValidSession(request))) return NextResponse.json({ error: "Sesi sudah berakhir. Masuk lagi." }, { status: 401 });
  if (!process.env.REPLICATE_API_TOKEN) return NextResponse.json({ error: "REPLICATE_API_TOKEN belum disetel." }, { status: 500 });
  const limit = consumeRateLimit(`prediction:${requestIdentity(request)}`, 6, 60 * 60 * 1000);
  if (!limit.allowed) return NextResponse.json({ error: "Batas proses tercapai. Coba lagi nanti." }, { status: 429, headers: { "Retry-After": String(limit.retryAfter) } });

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
  const scale = isImageScale(scaleValue) ? scaleValue : "2x";
  const modelVersionValue = formData.get("modelVersion");
  const modelVersion = isRealEsrganVersion(modelVersionValue) ? modelVersionValue : DEFAULT_REAL_ESRGAN_VERSION;
  const version = versionFor();
  if (!version) return NextResponse.json({ error: "Versi model Replicate belum disetel." }, { status: 500 });

  try {
    const replicate = new Replicate({ auth: process.env.REPLICATE_API_TOKEN });
    const dataUri = `data:${file.type};base64,${Buffer.from(await file.arrayBuffer()).toString("base64")}`;
    const prediction = await replicate.predictions.create({
      version,
      input: inputFor(dataUri, scale, modelVersion),
    });
    return NextResponse.json({ id: prediction.id, status: prediction.status, output: prediction.output as string | string[] | undefined });
  } catch (reason) {
    return NextResponse.json({ error: reason instanceof Error ? reason.message : "Replicate belum bisa menerima file ini." }, { status: 502 });
  }
}
