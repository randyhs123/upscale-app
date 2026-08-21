import { createReadStream } from "node:fs";
import { mkdir, readdir, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { createSignedValue, getAccessSettings, verifySignedValue } from "@/lib/security";

const INPUT_TTL_MS = 30 * 60 * 1000;
const MIME_EXTENSIONS = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
} as const;
const INPUT_FILE_PATTERN = /^([a-f0-9-]{36})\.(jpg|png|webp)$/i;

type InputExtension = (typeof MIME_EXTENSIONS)[keyof typeof MIME_EXTENSIONS];

function inputDirectory() {
  return path.join(process.env.MEDIA_STORAGE_DIR || path.join(process.cwd(), "data", "media"), ".prediction-input");
}

function isInputFile(file: string) {
  return INPUT_FILE_PATTERN.test(file);
}

async function cleanupExpiredInputs(directory: string) {
  let files: string[];
  try {
    files = await readdir(directory);
  } catch {
    return;
  }

  const cutoff = Date.now() - INPUT_TTL_MS;
  await Promise.all(files.filter(isInputFile).map(async (file) => {
    try {
      if ((await stat(path.join(directory, file))).mtimeMs <= cutoff) await unlink(path.join(directory, file));
    } catch {
      // Another request may have cleaned up the file already.
    }
  }));
}

export function inputExtension(mime: string): InputExtension | null {
  return MIME_EXTENSIONS[mime as keyof typeof MIME_EXTENSIONS] ?? null;
}

export async function createPredictionInput(data: Uint8Array, mime: string) {
  const settings = getAccessSettings();
  const extension = inputExtension(mime);
  if (!settings || !extension) return null;

  const directory = inputDirectory();
  await mkdir(directory, { recursive: true });
  await cleanupExpiredInputs(directory);

  const id = crypto.randomUUID();
  const file = `${id}.${extension}`;
  const filePath = path.join(directory, file);
  const expiresAt = Date.now() + INPUT_TTL_MS;
  try {
    await writeFile(filePath, data, { flag: "wx", mode: 0o600 });
    const token = await createSignedValue(`${id}.${extension}.${expiresAt}`, settings.secret);
    const cleanupTimer = setTimeout(() => { void unlink(filePath).catch(() => undefined); }, INPUT_TTL_MS + 1_000);
    cleanupTimer.unref?.();
    return { id, extension, token, expiresAt };
  } catch (error) {
    await unlink(filePath).catch(() => undefined);
    throw error;
  }
}

export async function openPredictionInput(file: string, token: string | null) {
  const settings = getAccessSettings();
  const match = INPUT_FILE_PATTERN.exec(file);
  if (!settings || !match || !token) return null;

  const [, id, extension] = match;
  const tokenParts = token.split(".");
  const expiresAt = Number(tokenParts[2]);
  if (tokenParts.length !== 4 || tokenParts[0] !== id || tokenParts[1] !== extension || !Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) return null;
  if (!(await verifySignedValue(token, `${id}.${extension}.${expiresAt}`, settings.secret))) return null;

  const filePath = path.join(inputDirectory(), file);
  try {
    const fileStat = await stat(filePath);
    if (!fileStat.isFile() || fileStat.size === 0) return null;
    return {
      stream: createReadStream(filePath),
      size: fileStat.size,
      mime: Object.entries(MIME_EXTENSIONS).find(([, value]) => value === extension)?.[0] ?? "application/octet-stream",
    };
  } catch {
    return null;
  }
}
