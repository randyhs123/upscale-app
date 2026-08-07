import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { NextResponse } from "next/server";
import { hasValidSession } from "@/lib/security";
import { IMAGE_LIMIT, IMAGE_TYPES } from "@/lib/prediction";

export async function POST(request: Request) {
  let body: HandleUploadBody;
  try {
    body = await request.json() as HandleUploadBody;
  } catch {
    return NextResponse.json({ error: "Request upload tidak valid." }, { status: 400 });
  }

  if (!body || (body.type !== "blob.generate-client-token" && body.type !== "blob.upload-completed")) {
    return NextResponse.json({ error: "Event upload tidak valid." }, { status: 400 });
  }

  if (body.type === "blob.generate-client-token" && !(await hasValidSession(request))) {
    return NextResponse.json({ error: "Sesi sudah berakhir. Masuk lagi." }, { status: 401 });
  }

  try {
    const response = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        if (!pathname.startsWith("source/") || pathname.length > 512) throw new Error("Path upload tidak valid.");
        let payload: { type?: unknown };
        try {
          payload = JSON.parse(clientPayload ?? "{}") as { type?: unknown };
        } catch {
          throw new Error("Payload upload tidak valid.");
        }
        if (payload.type !== "image") throw new Error("Hanya upload foto yang tersedia.");
        return {
          allowedContentTypes: [...IMAGE_TYPES],
          maximumSizeInBytes: IMAGE_LIMIT,
          addRandomSuffix: true,
        };
      },
      onUploadCompleted: async () => {
        // Orphan cleanup is handled by the scheduled storage cleanup process.
      },
    });
    return NextResponse.json(response);
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Upload belum bisa diproses." }, { status: 400 });
  }
}
