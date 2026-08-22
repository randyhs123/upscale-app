"use client";

import { Alert, AlertDescription, AlertIcon, AlertTitle } from "@appica/ui-react/alert";
import { Badge } from "@appica/ui-react/badge";
import { Button, buttonVariants } from "@appica/ui-react/button";
import { Card, CardFooter, CardMedia } from "@appica/ui-react/card";
import { Progress } from "@appica/ui-react/progress";
import { Radio } from "@appica/ui-react/radio";
import { RadioGroup } from "@appica/ui-react/radio-group";
import { Spinner } from "@appica/ui-react/spinner";
import { Tabs, TabsList, TabsTrigger } from "@appica/ui-react/tabs";
import {
  AlertTriangle,
  ArrowRight,
  CircleCheck,
  CircleX,
  Clock,
  CloudUpload,
  FileDownload,
  FileUpload,
  Logout,
  Refresh,
  Sparkles,
  Wand,
} from "@appica/icons-react";
import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChangeEvent, DragEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { DEFAULT_REAL_ESRGAN_VERSION, type RealEsrganVersion, isImageScale } from "@/lib/prediction";

const GridStudio = dynamic(() => import("@/components/grid-studio").then((module) => module.GridStudio), {
  ssr: false,
  loading: () => <div className="p-4 text-sm text-foreground-muted sm:p-6">Memuat Grid...</div>,
});
const MediaLibrary = dynamic(() => import("@/components/media-library").then((module) => module.MediaLibrary), {
  ssr: false,
  loading: () => <div className="p-4 text-sm text-foreground-muted sm:p-6">Memuat Library...</div>,
});

type Job = { id: string; status: string; output?: string | string[]; error?: string };
type PredictionStart = Job & { resized?: boolean; originalWidth?: number; originalHeight?: number; processedWidth?: number; processedHeight?: number };
type StoredJob = Job & { createdAt: number };
type StudioView = "upscale" | "grid" | "library";
type LibrarySaveState = "idle" | "saving" | "saved" | "error";

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const IMAGE_LIMIT = 30 * 1024 * 1024;
const STORAGE_KEY = "upscale-active-image-job";
const SCALE_OPTIONS = [
  { value: "2x", label: "2×", detail: "Rekomendasi untuk artwork besar" },
  { value: "4x", label: "4×", detail: "Untuk cetak atau sumber kecil" },
  { value: "6x", label: "6×", detail: "Untuk hasil sangat besar" },
] as const;
const MODEL_OPTIONS = [
  { value: "General - RealESRGANplus", label: "General Plus", detail: "Pattern, artwork, dan tekstur" },
  { value: "Anime - anime6B", label: "Anime / ilustrasi", detail: "Anime, garis tegas" },
  { value: "General - v3", label: "General v3", detail: "Detail lebih lembut dan ringan" },
] as const satisfies ReadonlyArray<{ value: RealEsrganVersion; label: string; detail: string }>;

function outputUrl(output?: string | string[]) {
  if (typeof output === "string" && /^https:\/\//i.test(output)) return output;
  if (Array.isArray(output) && /^https:\/\//i.test(output[0] ?? "")) return output[0] ?? null;
  return null;
}

function formatSize(size: number) {
  return `${(size / 1024 / 1024).toFixed(size >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
}

function formatDimensions(width: number, height: number) {
  return `${width.toLocaleString("id-ID")} × ${height.toLocaleString("id-ID")} px`;
}

function formatMegapixels(width: number, height: number) {
  return `${((width * height) / 1_000_000).toFixed(1).replace(".", ",")} MP`;
}

function isFinished(status?: string) {
  return ["succeeded", "failed", "canceled", "aborted"].includes(status ?? "");
}

function formatElapsed(seconds: number) {
  if (seconds < 60) return `${seconds} dtk`;
  return `${Math.floor(seconds / 60)} mnt ${seconds % 60} dtk`;
}

function outputFilename(sourceName: string | undefined, mime: string, scale: string) {
  const base = (sourceName ?? "foto").replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "foto";
  const extension = mime.includes("jpeg") ? "jpg" : mime.includes("webp") ? "webp" : "png";
  return `${base}-${scale}-upscaled.${extension}`;
}

function StatusAlert({ variant, title, children }: { variant: "error" | "success" | "info"; title: string; children: React.ReactNode }) {
  const Icon = variant === "success" ? CircleCheck : variant === "info" ? Sparkles : AlertTriangle;
  return (
    <Alert variant={variant} layout="inline">
      <AlertIcon><Icon /></AlertIcon>
      <AlertTitle as="div">{title}</AlertTitle>
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  );
}

export function UpscaleStudio() {
  const router = useRouter();
  const [view, setView] = useState<StudioView>("upscale");
  const [file, setFile] = useState<File | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [pollRetry, setPollRetry] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [scale, setScale] = useState<"2x" | "4x" | "6x">("2x");
  const [modelVersion, setModelVersion] = useState<RealEsrganVersion>(DEFAULT_REAL_ESRGAN_VERSION);
  const [librarySaveState, setLibrarySaveState] = useState<LibrarySaveState>("idle");
  const [saveRetry, setSaveRetry] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const requestVersion = useRef(0);
  const savedOutputKey = useRef("");
  const helpId = useId();

  useEffect(() => {
    window.localStorage.removeItem("upscale-active-job");
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (!saved) return;
    try {
      const parsed = JSON.parse(saved) as StoredJob;
      if (Date.now() - parsed.createdAt >= 24 * 60 * 60 * 1000) {
        window.localStorage.removeItem(STORAGE_KEY);
        return;
      }
      const restore = window.setTimeout(() => setJob(parsed), 0);
      return () => window.clearTimeout(restore);
    } catch {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  }, []);

  useEffect(() => {
    if (job && !isFinished(job.status)) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...job, createdAt: Date.now() } satisfies StoredJob));
    } else if (job) {
      localStorage.removeItem(STORAGE_KEY);
    }
  }, [job]);

  useEffect(() => {
    if (!job || isFinished(job.status) || isCancelling) return;
    const version = ++requestVersion.current;
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/predictions/${encodeURIComponent(job.id)}`, { cache: "no-store" });
        const result = (await response.json()) as { status?: string; output?: string | string[]; error?: string };
        if (version !== requestVersion.current) return;
        if (response.status === 401) {
          setError("Sesi berakhir. Masuk lagi untuk melanjutkan.");
          return;
        }
        if (!response.ok) throw new Error(result.error ?? "Status proses tidak dapat diperiksa.");
        setJob((current) => (current ? { ...current, status: result.status ?? current.status, output: result.output, error: result.error } : null));
        if (result.error) setError(result.error);
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "Status proses tidak dapat diperiksa.");
        setPollRetry((current) => current + 1);
      }
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [job, isCancelling, pollRetry]);

  const output = outputUrl(job?.output);
  const processing = Boolean(job && !isFinished(job.status));
  const isWorking = isSubmitting || processing;

  useEffect(() => {
    if (!processing) return;
    const timer = window.setInterval(() => setElapsedSeconds((seconds) => seconds + 1), 1000);
    return () => window.clearInterval(timer);
  }, [processing]);
  const focusedView = view === "library" || isWorking || Boolean(job && isFinished(job.status));
  const showSetup = view === "upscale" && !focusedView;
  const selectedModelLabel = MODEL_OPTIONS.find((option) => option.value === modelVersion)?.label ?? "AI";
  const previewUrl = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);

  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

  useEffect(() => {
    if (!job?.id || job.status !== "succeeded" || !output) return;
    const jobId = job.id;
    const outputKey = `${jobId}:${output}`;
    if (savedOutputKey.current === outputKey) return;
    savedOutputKey.current = outputKey;
    let active = true;
    setLibrarySaveState("saving");

    async function saveOutput() {
      const response = await fetch("/api/library", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          predictionId: jobId,
          filename: outputFilename(file?.name, "image/png", scale),
          model: selectedModelLabel,
          scale,
        }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(result.error ?? "Hasil belum dapat disimpan ke Library.");
      }
    }

    saveOutput()
      .then(() => { if (active) setLibrarySaveState("saved"); })
      .catch(() => {
        savedOutputKey.current = "";
        if (active) setLibrarySaveState("error");
      });
    return () => { active = false; };
  }, [file?.name, job?.id, job?.status, output, saveRetry, scale, selectedModelLabel]);

  const applyFile = useCallback((selected: File | null) => {
    setError("");
    setNotice("");
    if (!selected) { setFile(null); return; }
    if (!IMAGE_TYPES.includes(selected.type) || selected.size > IMAGE_LIMIT) {
      setFile(null);
      setError(!IMAGE_TYPES.includes(selected.type) ? "Format foto belum didukung." : `Ukuran foto melebihi batas ${formatSize(IMAGE_LIMIT)}.`);
      return;
    }
    setFile(selected);
    setJob(null);
    setLibrarySaveState("idle");
    savedOutputKey.current = "";
    setUploadProgress(0);
  }, []);

  const handleGridUpscale = useCallback((gridFile: File) => {
    applyFile(gridFile);
    setNotice("Grid siap di-upscale. Pilih skala dan jenis gambar, lalu mulai proses.");
    setView("upscale");
  }, [applyFile]);

  const selectFile = useCallback((event: ChangeEvent<HTMLInputElement>) => applyFile(event.target.files?.[0] ?? null), [applyFile]);
  const dropFile = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    applyFile(event.dataTransfer.files?.[0] ?? null);
  }, [applyFile]);

  async function start() {
    if (!file || isSubmitting || processing) return;
    setError("");
    setNotice("");
    setJob(null);
    setLibrarySaveState("idle");
    savedOutputKey.current = "";
    setIsSubmitting(true);
    setUploadProgress(0);
    setElapsedSeconds(0);
    try {
      const { ok, data } = await submitDirectlyToReplicate(file, modelVersion);
      if (!ok || !data.id) throw new Error(data.error ?? "AI belum bisa memulai proses.");
      if (data.resized && data.originalWidth && data.originalHeight && data.processedWidth && data.processedHeight) {
        setNotice(`Foto ${formatDimensions(data.originalWidth, data.originalHeight)} (${formatMegapixels(data.originalWidth, data.originalHeight)}) otomatis disesuaikan menjadi ${formatDimensions(data.processedWidth, data.processedHeight)} agar tetap stabil pada skala ${scale}.`);
      }
      setJob(data);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Foto belum dapat diproses.");
    } finally {
      setIsSubmitting(false);
    }
  }

  function submitDirectlyToReplicate(source: File, model: RealEsrganVersion) {
    return new Promise<{ ok: boolean; data: PredictionStart & { error?: string } }>((resolve, reject) => {
      const formData = new FormData();
      formData.set("file", source);
      formData.set("scale", scale);
      formData.set("modelVersion", model);
      const request = new XMLHttpRequest();
      request.open("POST", "/api/predictions/direct");
      request.responseType = "json";
      request.timeout = 5 * 60 * 1000;
      request.upload.onprogress = (event) => {
        if (event.lengthComputable) setUploadProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
      };
      request.onload = () => {
        setUploadProgress(100);
        resolve({
          ok: request.status >= 200 && request.status < 300,
          data: (request.response ?? {}) as PredictionStart & { error?: string },
        });
      };
      request.onerror = () => reject(new Error("Foto belum dapat diunggah. Periksa koneksi lalu coba lagi."));
      request.ontimeout = () => reject(new Error("Unggahan memakan waktu terlalu lama. Coba lagi."));
      request.send(formData);
    });
  }

  function reset() {
    if (isWorking) return;
    setFile(null);
    setJob(null);
    setError("");
    setNotice("");
    setLibrarySaveState("idle");
    savedOutputKey.current = "";
    setUploadProgress(0);
    if (inputRef.current) inputRef.current.value = "";
  }

  async function signOut() {
    try {
      await fetch("/api/access", { method: "DELETE" });
    } finally {
      router.replace("/login");
      router.refresh();
    }
  }

  async function cancel() {
    if (!job || isCancelling || !processing) return;
    setError("");
    setIsCancelling(true);
    try {
      const response = await fetch(`/api/predictions/${encodeURIComponent(job.id)}/cancel`, { method: "POST" });
      const result = (await response.json()) as { status?: string; error?: string };
      if (!response.ok) throw new Error(result.error ?? "Proses belum bisa dibatalkan.");
      setJob((current) => (current ? { ...current, status: result.status ?? "canceled" } : null));
      setFile(null);
      setNotice("Proses dihentikan. Pilih foto baru untuk mencoba lagi.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Proses belum bisa dibatalkan.");
    } finally {
      setIsCancelling(false);
    }
  }

  const stage = isSubmitting ? "upload" : job?.status === "starting" ? "prepare" : job?.status === "processing" ? "process" : "idle";
  const statusTitle = isSubmitting
    ? uploadProgress ? `Mengunggah ${uploadProgress}%` : "Mengunggah foto"
    : isCancelling ? "Membatalkan proses"
    : stage === "prepare" ? "Menyiapkan foto"
    : "Memproses foto";
  const statusDetail = isCancelling ? "Mohon tunggu sebentar."
    : stage === "upload" ? "Foto sedang dikirim ke server. Kecepatan mengikuti koneksi internet Anda."
    : stage === "prepare" ? "Foto diterima. AI sedang menyiapkan proses upscale."
    : "Foto sedang diproses AI. Durasi tergantung ukuran dan skala — biasanya 30 detik sampai beberapa menit. Halaman boleh ditinggal, hasil tetap tersimpan otomatis.";
  const stageClass = (target: "upload" | "prepare" | "process" | "done") => {
    if (target === "upload") return stage === "upload" ? "text-primary" : stage === "prepare" || stage === "process" ? "text-success-intense" : "text-foreground-muted";
    if (target === "prepare") return stage === "prepare" ? "text-primary" : stage === "process" ? "text-success-intense" : "text-foreground-muted";
    if (target === "process") return stage === "process" ? "text-primary" : "text-foreground-muted";
    return job?.status === "succeeded" ? "text-success-intense" : "text-foreground-muted";
  };
  const sectionLayout = view === "library" || view === "grid"
    ? "lg:w-full lg:max-w-none"
    : focusedView
    ? "lg:mx-auto lg:w-full lg:max-w-3xl"
    : "lg:grid-cols-1";

  return (
    <main className="mx-auto grid min-h-dvh w-full max-w-6xl content-start gap-4 overflow-x-clip px-4 py-4 sm:gap-8 sm:px-6 sm:py-8 lg:px-8">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4 sm:gap-4 sm:pb-5">
        <Link className="text-base font-semibold tracking-tight text-foreground-intense sm:text-lg" href="/" aria-label="Al Hayaa Studio beranda">
          Al Hayaa <span className="text-primary">Studio</span>
        </Link>
        <div className="flex items-center gap-2">
          <Tabs
            value={view}
            onValueChange={(value) => { if ((value === "upscale" || value === "grid" || value === "library") && !(value === "library" && isWorking)) setView(value); }}
            aria-label="Navigasi studio"
          >
            <TabsList variant="pill" size="md">
              <TabsTrigger value="upscale">Upscale</TabsTrigger>
              <TabsTrigger value="grid">Grid</TabsTrigger>
              <TabsTrigger value="library" disabled={isWorking}>Library</TabsTrigger>
            </TabsList>
          </Tabs>
          <Button type="button" variant="ghost" size="icon-md" className="text-foreground-muted hover:text-foreground-intense" aria-label="Keluar dari studio" title="Keluar" onClick={signOut}>
            <Logout />
          </Button>
        </div>
      </header>

      <section className={`grid items-start gap-4 sm:gap-6 ${sectionLayout}`} aria-labelledby="studio-title">
        {view === "upscale" && !focusedView ? (
          <aside className="flex flex-wrap items-end justify-between gap-3 sm:gap-4">
            <div className="grid gap-2 sm:gap-3">
              <h1 id="studio-title" className="max-w-md text-3xl font-semibold leading-tight tracking-[-0.04em] text-foreground-intense sm:text-4xl">Upscale Gambar</h1>
            </div>
            <div className="flex max-w-full flex-nowrap gap-1 overflow-x-auto pb-1 sm:gap-2">
              <Badge variant="outline" size="sm" className="shrink-0">JPG, PNG, WebP</Badge>
              <Badge variant="outline" size="sm" className="shrink-0">Maks. 30 MB</Badge>
              <Badge variant="outline" size="sm" className="shrink-0">2× sampai 6×</Badge>
            </div>
          </aside>
        ) : null}

        <Card frame="solid" className="min-w-0 overflow-hidden" aria-label={view === "library" ? "Library hasil upscale" : view === "grid" ? "Grid foto" : focusedView ? "Status perbesar foto" : "Form perbesar foto"}>
          {view === "grid" ? <GridStudio onUpscale={handleGridUpscale} /> : null}
          {view === "library" ? <MediaLibrary /> : null}

          {showSetup ? (
            <>
              <section className="grid gap-4 p-4 sm:gap-6 sm:p-6" aria-labelledby="choose-photo-title">
                <div className="flex items-start justify-between gap-4">
                  <div className="grid gap-1">
                    <h2 id="choose-photo-title" className="text-xl font-semibold tracking-tight text-foreground-intense">Pilih foto</h2>
                    <p className="text-sm text-foreground-muted">Pilih satu foto.</p>
                  </div>
                  <Badge variant={file ? "success" : "outline"} size="sm">{file ? "Siap" : "Menunggu foto"}</Badge>
                </div>

                <div
                  className={`grid justify-items-center gap-3 rounded-2xl border-2 border-dashed p-4 text-center transition-colors sm:gap-4 sm:p-8 ${isDragging ? "border-primary bg-primary-subtle" : "border-border-strong bg-background-subtle hover:border-primary"}`}
                  aria-describedby={helpId}
                  onDragEnter={(event) => { event.preventDefault(); setIsDragging(true); }}
                  onDragOver={(event) => event.preventDefault()}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={dropFile}
                >
                  <div className="grid size-12 place-items-center rounded-xl bg-primary-subtle text-primary sm:size-14 sm:rounded-2xl">
                    <CloudUpload className="size-6 sm:size-7" />
                  </div>
                  <div className="grid gap-1">
                    <p className="max-w-full truncate font-semibold text-foreground-intense">{file ? file.name : "Tarik foto ke sini"}</p>
                    <p className="text-xs text-foreground-muted sm:text-sm">{file ? formatSize(file.size) : "Atau pilih dari perangkat"}</p>
                  </div>
                  <Button type="button" variant="primary" size="lg" disabled={isWorking} onClick={() => inputRef.current?.click()}>
                    <FileUpload data-icon="start" />
                    {file ? "Ganti foto" : "Pilih file"}
                  </Button>
                  <input id="source-file" ref={inputRef} className="sr-only" type="file" tabIndex={-1} aria-hidden="true" accept="image/jpeg,image/png,image/webp" disabled={isWorking} onChange={selectFile} />
                </div>

                {previewUrl ? (
                  <Card frame={false} className="mx-auto w-full max-w-sm" render={<div />}>
                    <CardMedia className="aspect-[4/3] bg-background-muted">
                      <Image alt="Pratinjau foto yang dipilih" src={previewUrl} unoptimized fill sizes="320px" className="object-contain" />
                    </CardMedia>
                  </Card>
                ) : null}
                <p id={helpId} className="sr-only">Foto akan dikirim saat proses dimulai.</p>
              </section>

              <section className="grid gap-6 border-t border-border p-4 sm:p-6" aria-labelledby="settings-title">
                <div className="grid gap-1">
                  <h2 id="settings-title" className="text-xl font-semibold tracking-tight text-foreground-intense">Tentukan hasil</h2>
                  <p className="text-sm text-foreground-muted">Sesuaikan skala dan karakter gambar sebelum diproses.</p>
                </div>

                <div className="grid gap-6 md:grid-cols-2">
                  <div className="grid content-start gap-3">
                    <div>
                      <p id="scale-label" className="font-medium text-foreground-intense">Ukuran hasil</p>
                      <p className="text-xs text-foreground-muted">Foto besar akan disesuaikan otomatis bila diperlukan.</p>
                    </div>
                    <RadioGroup aria-labelledby="scale-label" value={scale} onValueChange={(value) => { if (isImageScale(value)) setScale(value); }} className="grid gap-2">
                      {SCALE_OPTIONS.map((option) => (
                        <Card key={option.value} frame={false} className={`cursor-pointer transition-colors ${scale === option.value ? "border-primary bg-primary-subtle" : "hover:border-primary"} ${isWorking ? "cursor-not-allowed opacity-60" : ""}`} contentProps={{ className: "p-3" }}>
                          <div role="presentation" onClick={() => { if (!isWorking) setScale(option.value); }} className="flex items-center gap-3">
                            <Radio value={option.value} disabled={isWorking} aria-label={`${option.label} ${option.detail}`} />
                            <span className="grid gap-0.5">
                              <span className="font-medium text-foreground-intense">{option.label}</span>
                              <span className="text-xs text-foreground-muted">{option.detail}</span>
                            </span>
                          </div>
                        </Card>
                      ))}
                    </RadioGroup>
                  </div>

                  <div className="grid content-start gap-3">
                    <div>
                      <p id="model-label" className="font-medium text-foreground-intense">Jenis gambar</p>
                      <p className="text-xs text-foreground-muted">Pilih karakter detail yang paling sesuai.</p>
                    </div>
                    <RadioGroup aria-labelledby="model-label" value={modelVersion} onValueChange={(value) => { if (MODEL_OPTIONS.some((option) => option.value === value)) setModelVersion(value as RealEsrganVersion); }} className="grid gap-2">
                      {MODEL_OPTIONS.map((option) => (
                        <Card key={option.value} frame={false} className={`cursor-pointer transition-colors ${modelVersion === option.value ? "border-primary bg-primary-subtle" : "hover:border-primary"} ${isWorking ? "cursor-not-allowed opacity-60" : ""}`} contentProps={{ className: "p-3" }}>
                          <div role="presentation" onClick={() => { if (!isWorking && MODEL_OPTIONS.some((option2) => option2.value === option.value)) setModelVersion(option.value as RealEsrganVersion); }} className="flex items-center gap-3">
                            <Radio value={option.value} disabled={isWorking} aria-label={`${option.label} ${option.detail}`} />
                            <span className="grid gap-0.5">
                              <span className="font-medium text-foreground-intense">{option.label}</span>
                              <span className="text-xs text-foreground-muted">{option.detail}</span>
                            </span>
                          </div>
                        </Card>
                      ))}
                    </RadioGroup>
                  </div>
                </div>
              </section>

              {error ? <div className="border-t border-border p-4 sm:px-6"><StatusAlert variant="error" title="Gagal">{error}</StatusAlert></div> : null}
              {notice ? <div className="border-t border-border p-4 sm:px-6"><StatusAlert variant="success" title="Info">{notice}</StatusAlert></div> : null}

              <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgb(15_23_42_/_0.08)] backdrop-blur sm:static sm:border-t sm:bg-transparent sm:p-6 sm:pb-6 sm:shadow-none sm:backdrop-blur-none">
                <Button type="button" size="lg" className="w-full" onClick={start} disabled={!file || isSubmitting || processing || isCancelling} focusableWhenDisabled>
                  {isSubmitting ? <Spinner variant="dots" currentColor data-icon="start" aria-label="Mengunggah foto" /> : <Wand data-icon="start" />}
                  {isSubmitting ? "Mengunggah foto" : "Mulai upscale"}
                  {!isSubmitting ? <ArrowRight data-icon="end" /> : null}
                </Button>
              </div>
              {/* ponytail: fixed mobile CTA needs a spacer so content is never hidden behind it */}
              <div className="h-24 sm:hidden" aria-hidden="true" />
            </>
          ) : null}

          {view === "upscale" && isWorking ? (
            <section className="grid gap-6 p-4 sm:p-6" aria-labelledby="process-title" aria-busy="true">
              <div className="flex items-start gap-4">
                {previewUrl ? (
                  <div className="relative size-16 shrink-0 overflow-hidden rounded-xl bg-background-muted">
                    <Image alt="" src={previewUrl} unoptimized fill sizes="64px" className="object-cover" />
                  </div>
                ) : null}
                <div className="grid gap-1">
                  <Badge variant="primary" size="sm" className="w-fit">Sedang bekerja</Badge>
                  <h1 id="process-title" className="text-2xl font-semibold tracking-tight text-foreground-intense">{statusTitle}</h1>
                  <p className="text-sm text-foreground-muted">{file?.name ?? "Foto Anda"}, {selectedModelLabel}, {scale}</p>
                </div>
              </div>

              {error ? <StatusAlert variant="error" title="Perhatian">{error}</StatusAlert> : null}

              <div className="grid gap-4 rounded-2xl border border-border bg-background-subtle p-4 sm:p-5">
                <div className="flex items-center justify-between gap-4">
                  <span className="font-medium text-foreground-intense">{statusTitle}</span>
                  <span className="flex items-center gap-1.5 text-sm tabular-nums text-primary">
                    {isSubmitting ? (
                      `${uploadProgress}%`
                    ) : (
                      <>
                        <Clock className="size-4" />
                        {formatElapsed(elapsedSeconds)}
                      </>
                    )}
                  </span>
                </div>
                <Progress value={isSubmitting ? uploadProgress : null} aria-label={isSubmitting ? "Kemajuan unggahan foto" : "Foto sedang diproses AI"} />
                <p className="text-xs text-foreground-muted">
                  {isSubmitting ? "Persentase menunjukkan kemajuan unggahan." : "Garis bergerak artinya AI masih bekerja — durasi tidak bisa diprediksi, timer di atas menghitung lamanya."}
                </p>
                <ol className="grid grid-cols-4 gap-2 text-center text-xs">
                  <li className={stageClass("upload")}><span className="block font-semibold">Unggah</span><span className="text-foreground-muted">01</span></li>
                  <li className={stageClass("prepare")}><span className="block font-semibold">Siapkan</span><span className="text-foreground-muted">02</span></li>
                  <li className={stageClass("process")}><span className="block font-semibold">Proses</span><span className="text-foreground-muted">03</span></li>
                  <li className={stageClass("done")}><span className="block font-semibold">Hasil</span><span className="text-foreground-muted">04</span></li>
                </ol>
                {notice ? <StatusAlert variant="info" title="Foto disesuaikan">{notice}</StatusAlert> : null}
                <p className="text-sm text-foreground-muted">{statusDetail}</p>
                <div className="flex justify-end">
                  {processing ? <Button type="button" variant="ghost" size="md" className="min-h-11 text-error-intense hover:bg-error-subtle" disabled={isCancelling} onClick={cancel}>{isCancelling ? "Membatalkan..." : "Batalkan proses"}</Button> : <span />}
                </div>
              </div>
            </section>
          ) : null}

          {view === "upscale" && (job?.status === "failed" || job?.status === "aborted") ? (
            <section className="border-t border-border p-4 sm:p-6">
              <StatusAlert variant="error" title="Foto belum berhasil diproses">{job.error ?? "Foto tidak dapat diselesaikan. Coba lagi dengan foto berbeda."}</StatusAlert>
              {notice ? <div className="mt-3"><StatusAlert variant="info" title="Foto disesuaikan">{notice}</StatusAlert></div> : null}
              <div className="mt-4 flex justify-end"><Button type="button" variant="secondary" onClick={() => setJob(null)}><Refresh data-icon="start" />Coba lagi</Button></div>
            </section>
          ) : null}

          {view === "upscale" && job?.status === "canceled" ? (
            <section className="border-t border-border p-4 sm:p-6">
              <StatusAlert variant="info" title="Proses dibatalkan">Proses dihentikan sebelum selesai. Pilih foto baru untuk memulai lagi.</StatusAlert>
              <div className="mt-4 flex justify-end"><Button type="button" variant="secondary" onClick={() => setJob(null)}><CircleX data-icon="start" />Tutup</Button></div>
            </section>
          ) : null}

          {view === "upscale" && output ? (
            <section className="grid gap-6 border-t border-border p-4 sm:p-6" aria-labelledby="result-title">
              <div className="grid gap-1">
                <Badge variant="success" size="sm" className="w-fit">Selesai</Badge>
                <h1 id="result-title" className="text-2xl font-semibold tracking-tight text-foreground-intense">Foto siap diunduh</h1>
                <p className="text-sm text-foreground-muted">Unduh segera. Link hasil Replicate dapat kedaluwarsa.</p>
              </div>
              {notice ? <StatusAlert variant="info" title="Foto disesuaikan">{notice}</StatusAlert> : null}
              <Card frame={false} className="mx-auto w-full max-w-xl" render={<div />}>
                <CardMedia className="aspect-[4/3] bg-background-muted">
                  <Image alt="Hasil upscale foto" src={output} unoptimized fill sizes="(max-width: 640px) 90vw, 560px" className="object-contain" />
                </CardMedia>
              </Card>

              {librarySaveState === "saving" ? <StatusAlert variant="info" title="Menyimpan">Hasil sedang disalin ke Library.</StatusAlert> : null}
              {librarySaveState === "saved" ? <StatusAlert variant="success" title="Tersimpan">Hasil sudah tersimpan di Library.</StatusAlert> : null}
              {librarySaveState === "error" ? (
                <Alert variant="error" layout="inline">
                  <AlertIcon><AlertTriangle /></AlertIcon>
                  <AlertTitle as="div">Belum tersimpan</AlertTitle>
                  <AlertDescription className="flex flex-wrap items-center gap-2">
                    <span>Hasil belum dapat disalin ke Library.</span>
                    <Button type="button" variant="ghost" size="md" className="min-h-11" onClick={() => { savedOutputKey.current = ""; setSaveRetry((current) => current + 1); }}>Coba simpan lagi</Button>
                  </AlertDescription>
                </Alert>
              ) : null}

              <CardFooter className="flex-col gap-3 p-0 sm:flex-row sm:justify-end">
                <a className={`${buttonVariants({ variant: "primary", size: "lg" })} justify-center`} download href={output} rel="noreferrer" target="_blank">
                  <FileDownload data-icon="start" />
                  Unduh foto
                </a>
                <Button type="button" variant="secondary" size="md" className="min-h-11" onClick={reset}><Refresh data-icon="start" />Foto baru</Button>
                {librarySaveState === "saved" ? <Button type="button" variant="ghost" size="md" className="min-h-11" onClick={() => setView("library")}>Lihat Library</Button> : null}
              </CardFooter>
            </section>
          ) : null}
        </Card>
      </section>
    </main>
  );
}
