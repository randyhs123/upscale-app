import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { NextResponse } from "next/server";

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/webm"];

export async function POST(request: Request) {
  const body = (await request.json()) as HandleUploadBody;
  const response = await handleUpload({
    body,
    request,
    onBeforeGenerateToken: async (_pathname, clientPayload) => {
      const payload = JSON.parse(clientPayload ?? "{}") as { type?: "image" | "video" };
      const type = payload.type === "video" ? "video" : "image";
      return {
        allowedContentTypes: type === "video" ? VIDEO_TYPES : IMAGE_TYPES,
        maximumSizeInBytes: type === "video" ? 250 * 1024 * 1024 : 30 * 1024 * 1024,
        addRandomSuffix: true,
      };
    },
    onUploadCompleted: async () => {
      // File dibersihkan setelah prediction selesai melalui route status.
    },
  });

  return NextResponse.json(response);
}
