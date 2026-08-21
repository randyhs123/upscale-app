import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readFile, readdir, rename, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import sharp from "sharp";
import type { MediaItem } from "@/lib/media-library";
import { isPredictionId } from "@/lib/prediction";

type StoredMediaItem = MediaItem & { file: string };

const DEFAULT_LIMIT_BYTES = 10 * 1024 * 1024 * 1024;
const MIME_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
const THUMBNAIL_WIDTH = 640;
const THUMBNAIL_MIME = "image/webp";
const THUMBNAIL_EXTENSION = "webp";
const thumbnailJobs = new Map<string, Promise<void>>();
let activeThumbnailJobs = 0;
const thumbnailWaiters: Array<() => void> = [];

function storageDirectory() {
  return process.env.MEDIA_STORAGE_DIR || path.join(process.cwd(), "data", "media");
}

function storageLimit() {
  const gigabytes = Number(process.env.MEDIA_STORAGE_LIMIT_GB ?? "10");
  return Number.isFinite(gigabytes) && gigabytes > 0 ? gigabytes * 1024 * 1024 * 1024 : DEFAULT_LIMIT_BYTES;
}

function metadataPath(id: string) {
  return path.join(storageDirectory(), `${id}.json`);
}

function thumbnailPath(id: string) {
  return path.join(storageDirectory(), `${id}.thumb.${THUMBNAIL_EXTENSION}`);
}

function publicItem(item: StoredMediaItem): MediaItem {
  return {
    id: item.id,
    filename: item.filename,
    createdAt: item.createdAt,
    model: item.model,
    scale: item.scale,
    size: item.size,
    mime: item.mime,
  };
}

async function readStoredItem(id: string) {
  if (!isPredictionId(id)) throw new Error("ID media tidak valid.");
  const item = JSON.parse(await readFile(metadataPath(id), "utf8")) as StoredMediaItem;
  if (item.id !== id || !/^[a-z0-9_-]{1,128}\.(jpg|png|webp)$/i.test(item.file)) throw new Error("Metadata media tidak valid.");
  return item;
}

export async function listMediaItems() {
  await mkdir(storageDirectory(), { recursive: true });
  const files = await readdir(/* turbopackIgnore: true */ storageDirectory());
  const items = await Promise.all(files.filter((file) => file.endsWith(".json")).map(async (file) => {
    try { return publicItem(await readStoredItem(file.slice(0, -5))); } catch { return null; }
  }));
  return items.filter((item): item is MediaItem => Boolean(item)).sort((a, b) => b.createdAt - a.createdAt);
}

export async function storeRemoteMedia(input: { id: string; output: string; filename: string; model: string; scale: string }) {
  if (!isPredictionId(input.id)) throw new Error("ID media tidak valid.");
  try { return publicItem(await readStoredItem(input.id)); } catch { /* continue with a new file */ }

  const response = await fetch(input.output, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok || !response.body) throw new Error("File hasil tidak dapat diunduh dari Replicate.");
  const mime = (response.headers.get("content-type") ?? "").split(";")[0].toLowerCase();
  const extension = MIME_EXTENSIONS[mime];
  if (!extension) throw new Error("Format file hasil tidak didukung.");

  await mkdir(storageDirectory(), { recursive: true });
  const currentSize = (await listMediaItems()).reduce((total, item) => total + item.size, 0);
  const announcedSize = Number(response.headers.get("content-length") ?? "0");
  if (announcedSize > 0 && currentSize + announcedSize > storageLimit()) throw new Error("Batas penyimpanan Library tercapai.");

  const file = `${input.id}.${extension}`;
  const finalPath = path.join(/* turbopackIgnore: true */ storageDirectory(), file);
  const temporaryPath = `${finalPath}.${crypto.randomUUID()}.tmp`;
  try {
    await pipeline(Readable.fromWeb(response.body as never), createWriteStream(temporaryPath, { flags: "wx" }));
    const fileStat = await stat(temporaryPath);
    if (currentSize + fileStat.size > storageLimit()) throw new Error("Batas penyimpanan Library tercapai.");
    await rename(temporaryPath, finalPath);

    const baseName = input.filename.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "foto-upscaled";
    const item: StoredMediaItem = {
      id: input.id,
      file,
      filename: `${baseName}.${extension}`,
      createdAt: Date.now(),
      model: input.model.slice(0, 80),
      scale: input.scale.slice(0, 8),
      size: fileStat.size,
      mime,
    };
    const temporaryMetadata = `${metadataPath(input.id)}.tmp`;
    await writeFile(temporaryMetadata, JSON.stringify(item), { mode: 0o600 });
    await rename(temporaryMetadata, metadataPath(input.id));
    return publicItem(item);
  } catch (error) {
    await unlink(temporaryPath).catch(() => undefined);
    await unlink(finalPath).catch(() => undefined);
    throw error;
  }
}

export async function storeLocalMedia(input: { data: Uint8Array; mime: string; filename: string; model: string; scale: string }) {
  const extension = MIME_EXTENSIONS[input.mime];
  if (!extension) throw new Error("Format file hasil tidak didukung.");
  if (!input.data.byteLength) throw new Error("File hasil kosong.");

  await mkdir(storageDirectory(), { recursive: true });
  const currentSize = (await listMediaItems()).reduce((total, item) => total + item.size, 0);
  if (currentSize + input.data.byteLength > storageLimit()) throw new Error("Batas penyimpanan Library tercapai.");

  const id = `grid-${crypto.randomUUID()}`;
  const file = `${id}.${extension}`;
  const finalPath = path.join(/* turbopackIgnore: true */ storageDirectory(), file);
  const temporaryPath = `${finalPath}.${crypto.randomUUID()}.tmp`;
  try {
    await writeFile(temporaryPath, input.data, { flag: "wx" });
    const fileStat = await stat(temporaryPath);
    if (currentSize + fileStat.size > storageLimit()) throw new Error("Batas penyimpanan Library tercapai.");
    await rename(temporaryPath, finalPath);

    const baseName = input.filename.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "grid";
    const item: StoredMediaItem = {
      id,
      file,
      filename: `${baseName}.${extension}`,
      createdAt: Date.now(),
      model: input.model.slice(0, 80),
      scale: input.scale.slice(0, 8),
      size: fileStat.size,
      mime: input.mime,
    };
    const temporaryMetadata = `${metadataPath(id)}.tmp`;
    await writeFile(temporaryMetadata, JSON.stringify(item), { mode: 0o600 });
    await rename(temporaryMetadata, metadataPath(id));
    return publicItem(item);
  } catch (error) {
    await unlink(temporaryPath).catch(() => undefined);
    await unlink(finalPath).catch(() => undefined);
    throw error;
  }
}

export async function mediaFile(id: string) {
  const item = await readStoredItem(id);
  const filePath = path.join(/* turbopackIgnore: true */ storageDirectory(), item.file);
  const fileStat = await stat(/* turbopackIgnore: true */ filePath);
  return { item: publicItem(item), stream: Readable.toWeb(createReadStream(/* turbopackIgnore: true */ filePath)) as ReadableStream, size: fileStat.size };
}

async function withThumbnailSlot<T>(task: () => Promise<T>) {
  if (activeThumbnailJobs >= 2) await new Promise<void>((resolve) => thumbnailWaiters.push(resolve));
  activeThumbnailJobs += 1;
  try {
    return await task();
  } finally {
    activeThumbnailJobs -= 1;
    thumbnailWaiters.shift()?.();
  }
}

async function ensureThumbnail(item: StoredMediaItem) {
  const target = thumbnailPath(item.id);
  try {
    const existing = await stat(/* turbopackIgnore: true */ target);
    if (existing.size > 0) return;
  } catch {
    // Generate it lazily for media stored before thumbnail support was added.
  }

  let job = thumbnailJobs.get(item.id);
  if (!job) {
    job = withThumbnailSlot(async () => {
      try {
        const existing = await stat(/* turbopackIgnore: true */ target);
        if (existing.size > 0) return;
      } catch {
        // Continue with generation.
      }

      const source = path.join(/* turbopackIgnore: true */ storageDirectory(), item.file);
      const temporary = `${target}.${crypto.randomUUID()}.tmp`;
      try {
        await sharp(source)
          .rotate()
          .resize({ width: THUMBNAIL_WIDTH, height: THUMBNAIL_WIDTH, fit: "inside", withoutEnlargement: true })
          .webp({ quality: 78 })
          .toFile(temporary);
        await rename(temporary, target);
      } finally {
        await unlink(temporary).catch(() => undefined);
      }
    });
    thumbnailJobs.set(item.id, job);
  }

  try {
    await job;
  } finally {
    if (thumbnailJobs.get(item.id) === job) thumbnailJobs.delete(item.id);
  }
}

export async function mediaThumbnail(id: string) {
  const item = await readStoredItem(id);
  await ensureThumbnail(item);
  const filePath = thumbnailPath(id);
  const fileStat = await stat(/* turbopackIgnore: true */ filePath);
  return { item: publicItem(item), stream: Readable.toWeb(createReadStream(/* turbopackIgnore: true */ filePath)) as ReadableStream, size: fileStat.size, mime: THUMBNAIL_MIME };
}

export async function deleteMedia(id: string) {
  const item = await readStoredItem(id);
  await Promise.all([
    unlink(path.join(/* turbopackIgnore: true */ storageDirectory(), item.file)).catch((error: NodeJS.ErrnoException) => { if (error.code !== "ENOENT") throw error; }),
    unlink(thumbnailPath(id)).catch((error: NodeJS.ErrnoException) => { if (error.code !== "ENOENT") throw error; }),
    unlink(metadataPath(id)).catch((error: NodeJS.ErrnoException) => { if (error.code !== "ENOENT") throw error; }),
  ]);
}

export async function clearMedia() {
  await mkdir(storageDirectory(), { recursive: true });
  const files = await readdir(/* turbopackIgnore: true */ storageDirectory());
  const safeFile = /^[a-z0-9_-]{1,128}(?:\.thumb)?\.(json|jpg|png|webp)$/i;
  await Promise.all(files.filter((file) => safeFile.test(file)).map((file) => unlink(path.join(/* turbopackIgnore: true */ storageDirectory(), file))));
}
