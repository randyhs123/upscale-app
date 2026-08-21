import Replicate from "replicate";
import sharp from "sharp";
import { NextResponse } from "next/server";
import { createPredictionInput } from "@/lib/prediction-input";
import { consumeRateLimit, hasValidSession, requestIdentity } from "@/lib/security";
import { DEFAULT_REAL_ESRGAN_VERSION, IMAGE_LIMIT, IMAGE_TYPES, MAX_OUTPUT_PIXELS, inputFor, isImageScale, isRealEsrganVersion, maxInputPixelsForScale, predictionErrorMessage, versionFor } from "@/lib/prediction";

export const maxDuration = 60;

function publicOrigin(request: Request) {
  const configuredOrigin = process.env.APP_PUBLIC_URL;
  if (configuredOrigin) {
    try {
      const url = new URL(configuredOrigin);
      if (url.protocol === "https:") return url.origin;
    } catch {
      // Fall back to the request origin below.
    }
  }

  const url = new URL(request.url);
  return url.protocol === "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ? url.origin : null;
}

async function prepareImage(input: { data: Buffer; mime: string; width: number; height: number }, maxPixels: number) {
  const inputPixels = input.width * input.height;
  if (inputPixels <= maxPixels) return { ...input, resized: false };

  const ratio = Math.sqrt(maxPixels / inputPixels);
  const targetWidth = Math.max(1, Math.floor(input.width * ratio));
  const targetHeight = Math.max(1, Math.floor(input.height * ratio));
  const transformer = sharp(input.data)
    .rotate()
    .resize({ width: targetWidth, height: targetHeight, fit: "inside", withoutEnlargement: true });
  const { data, info } = input.mime === "image/png"
    ? await transformer.png().toBuffer({ resolveWithObject: true })
    : input.mime === "image/webp"
    ? await transformer.webp({ quality: 95 }).toBuffer({ resolveWithObject: true })
    : await transformer.jpeg({ quality: 95 }).toBuffer({ resolveWithObject: true });

  return {
    data,
    mime: input.mime,
    width: info.width ?? targetWidth,
    height: info.height ?? targetHeight,
    resized: true,
  };
}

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
  if (!IMAGE_TYPES.includes(file.type as never) || file.size === 0 || file.size > IMAGE_LIMIT) {
    return NextResponse.json({ error: "Format atau ukuran foto tidak didukung." }, { status: 400 });
  }

  const scaleValue = formData.get("scale");
  const scale = isImageScale(scaleValue) ? scaleValue : "2x";
  const modelVersionValue = formData.get("modelVersion");
  const modelVersion = isRealEsrganVersion(modelVersionValue) ? modelVersionValue : DEFAULT_REAL_ESRGAN_VERSION;
  const version = versionFor();
  if (!version) return NextResponse.json({ error: "Versi model Replicate belum disetel." }, { status: 500 });

  try {
    const fileBuffer = Buffer.from(await file.arrayBuffer());
    let metadata;
    try {
      metadata = await sharp(fileBuffer).metadata();
    } catch {
      return NextResponse.json({ error: "Foto tidak dapat dibaca. Pilih file gambar lain." }, { status: 400 });
    }
    const width = metadata.width ?? 0;
    const height = metadata.height ?? 0;
    const inputPixels = width * height;
    const scaleFactor = Number(scale.slice(0, -1));
    if (!width || !height || !Number.isSafeInteger(inputPixels)) {
      return NextResponse.json({ error: "Foto tidak dapat dibaca. Pilih file gambar lain." }, { status: 400 });
    }
    const prepared = await prepareImage({ data: fileBuffer, mime: file.type, width, height }, maxInputPixelsForScale(scale));
    const preparedPixels = prepared.width * prepared.height;
    if (!preparedPixels || preparedPixels * scaleFactor ** 2 > MAX_OUTPUT_PIXELS) {
      return NextResponse.json({ error: "Foto belum dapat disesuaikan untuk skala ini. Coba pilih skala lebih kecil." }, { status: 422 });
    }

    const origin = process.env.NODE_ENV === "production" ? publicOrigin(request) : null;
    if (process.env.NODE_ENV === "production" && !origin) {
      return NextResponse.json({ error: "APP_PUBLIC_URL belum disetel sebagai HTTPS public origin." }, { status: 500 });
    }
    const temporaryInput = origin ? await createPredictionInput(prepared.data, prepared.mime) : null;
    const imageInput = temporaryInput
      ? new URL(`/api/predictions/input/${temporaryInput.id}.${temporaryInput.extension}`, origin as string)
      : null;
    if (imageInput && temporaryInput) imageInput.searchParams.set("token", temporaryInput.token);

    const input = imageInput?.toString() ?? `data:${prepared.mime};base64,${prepared.data.toString("base64")}`;
    const replicate = new Replicate({ auth: process.env.REPLICATE_API_TOKEN });
    const prediction = await replicate.predictions.create({
      version,
      input: inputFor(input, scale, modelVersion),
    });
    return NextResponse.json({
      id: prediction.id,
      status: prediction.status,
      output: prediction.output as string | string[] | undefined,
      resized: prepared.resized,
      originalWidth: width,
      originalHeight: height,
      processedWidth: prepared.width,
      processedHeight: prepared.height,
    });
  } catch (reason) {
    return NextResponse.json({ error: predictionErrorMessage(reason) }, { status: 502 });
  }
}
