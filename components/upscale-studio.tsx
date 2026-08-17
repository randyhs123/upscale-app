"use client";

import { upload } from "@vercel/blob/client";
import Image from "next/image";
import { ChangeEvent, DragEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { MediaLibrary } from "@/components/media-library";
import { requestPersistentStorage, saveMediaItem } from "@/lib/media-library";
import { DEFAULT_REAL_ESRGAN_VERSION, type RealEsrganVersion } from "@/lib/prediction";

type Job = { id: string; cleanup: string; status: string; output?: string | string[]; error?: string };
type StoredJob = Job & { createdAt: number };
type StudioView = "upscale" | "library";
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
  { value: "General - RealESRGANplus", label: "General Plus", detail: "Rekomendasi untuk pattern, artwork, dan tekstur" },
  { value: "Anime - anime6B", label: "Anime / ilustrasi", detail: "Untuk artwork cartoon/anime dengan garis tegas" },
  { value: "General - v3", label: "General v3", detail: "Lebih ringan dengan detail lebih lembut" },
] as const satisfies ReadonlyArray<{ value: RealEsrganVersion; label: string; detail: string }>;

function outputUrl(output?: string | string[]) {
  if (typeof output === "string" && /^https:\/\//i.test(output)) return output;
  if (Array.isArray(output) && /^https:\/\//i.test(output[0] ?? "")) return output[0] ?? null;
  return null;
}
function formatSize(size: number) {
  return `${(size / 1024 / 1024).toFixed(size >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
}
function isFinished(status?: string) {
  return ["succeeded", "failed", "canceled", "aborted"].includes(status ?? "");
}

function outputFilename(sourceName: string | undefined, mime: string, scale: string) {
  const base = (sourceName ?? "foto").replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "foto";
  const extension = mime.includes("jpeg") ? "jpg" : mime.includes("webp") ? "webp" : "png";
  return `${base}-${scale}-upscaled.${extension}`;
}

function IconAlert() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M12 9v4m0 4h.01M5.07 19h13.86a2 2 0 0 0 1.74-3L13.74 4a2 2 0 0 0-3.48 0L3.33 16a2 2 0 0 0 1.74 3Z" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}
function IconCheck() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="m5 13 4 4L19 7" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}
function IconDownload() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M12 4v12m0 0-4-4m4 4 4-4M4 20h16" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}
function IconRefresh() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5M21 12a9 9 0 0 1-15 6.7L3 16M3 21v-5h5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

export function UpscaleStudio() {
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
  const inputRef = useRef<HTMLInputElement>(null);
  const requestVersion = useRef(0);
  const savedOutputKey = useRef("");
  const helpId = useId();

  useEffect(() => {
    // Remove jobs persisted by the previous version.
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
        const response = await fetch(`/api/predictions/${encodeURIComponent(job.id)}`, {
          cache: "no-store",
          headers: job.cleanup ? { "X-Cleanup-Token": job.cleanup } : undefined,
        });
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
  const focusedView = view === "library" || isWorking || Boolean(job && isFinished(job.status));
  const showSetup = view === "upscale" && !focusedView;
  const selectedModelLabel = MODEL_OPTIONS.find((option) => option.value === modelVersion)?.label ?? "Real-ESRGAN";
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
      const response = await fetch(`/api/predictions/${encodeURIComponent(jobId)}/file`, { cache: "no-store" });
      if (!response.ok) {
        const result = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(result.error ?? "Hasil belum dapat disimpan ke Library.");
      }
      const blob = await response.blob();
      let width = 0;
      let height = 0;
      try {
        const bitmap = await createImageBitmap(blob);
        width = bitmap.width;
        height = bitmap.height;
        bitmap.close();
      } catch {
        // Dimensions are optional metadata; the image blob remains usable.
      }
      await saveMediaItem({
        id: jobId,
        blob,
        filename: outputFilename(file?.name, blob.type, scale),
        createdAt: Date.now(),
        model: selectedModelLabel,
        scale,
        width,
        height,
        size: blob.size,
        mime: blob.type,
      });
      await requestPersistentStorage().catch(() => false);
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

  const selectFile = useCallback((event: ChangeEvent<HTMLInputElement>) => applyFile(event.target.files?.[0] ?? null), [applyFile]);
  const dropFile = useCallback((event: DragEvent<HTMLLabelElement>) => {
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
    try {
      const isLocalDevelopment = process.env.NODE_ENV !== "production";
      const response = isLocalDevelopment ? await submitDirectlyToReplicate(file, modelVersion) : await submitThroughBlob(file, modelVersion);
      const result = (await response.json()) as Job & { error?: string };
      if (!response.ok || !result.id) throw new Error(result.error ?? "Real-ESRGAN belum bisa memulai proses.");
      setJob(result);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Foto belum dapat diproses.");
    } finally {
      setIsSubmitting(false);
    }
  }

  function submitDirectlyToReplicate(source: File, model: RealEsrganVersion) {
    const formData = new FormData();
    formData.set("file", source);
    formData.set("scale", scale);
    formData.set("modelVersion", model);
    return fetch("/api/predictions/direct", { method: "POST", body: formData });
  }

  async function submitThroughBlob(source: File, model: RealEsrganVersion) {
    const blob = await upload(`source/image-${Date.now()}-${source.name.replace(/[^a-zA-Z0-9._-]/g, "-")}`, source, {
      access: "public",
      handleUploadUrl: "/api/blob/upload",
      clientPayload: JSON.stringify({ type: "image" }),
      multipart: source.size > 4 * 1024 * 1024,
      onUploadProgress: ({ percentage }) => setUploadProgress(Math.round(percentage)),
    });
    return fetch("/api/predictions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
      body: JSON.stringify({ type: "image", fileUrl: blob.url, settings: { scale, modelVersion: model } }),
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

  async function cancel() {
    if (!job || isCancelling || !processing) return;
    setError("");
    setIsCancelling(true);
    try {
      const response = await fetch(`/api/predictions/${encodeURIComponent(job.id)}/cancel`, {
        method: "POST",
        headers: job.cleanup ? { "X-Cleanup-Token": job.cleanup } : undefined,
      });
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
  const progressPct = isSubmitting ? uploadProgress : processing ? null : 0;
  const statusTitle = isSubmitting
    ? uploadProgress ? `Mengunggah ${uploadProgress}%` : "Mengunggah foto"
    : isCancelling ? "Membatalkan proses"
    : stage === "prepare" ? "Menyiapkan foto"
    : "Memproses foto";
  const statusDetail = isCancelling ? "Mohon tunggu sebentar." : stage === "upload" ? "Foto sedang dikirim dengan aman." : stage === "prepare" ? "AI sedang menyiapkan foto Anda." : "Foto sedang diproses. Biasanya perlu beberapa saat.";
  const stageClass = (target: "upload" | "prepare" | "process" | "done") => {
    if (target === "upload") return stage === "upload" ? "is-now" : stage === "prepare" || stage === "process" ? "is-done" : "";
    if (target === "prepare") return stage === "prepare" ? "is-now" : stage === "process" ? "is-done" : "";
    if (target === "process") return stage === "process" ? "is-now" : "";
    if (target === "done") return job?.status === "succeeded" ? "is-done" : "";
    return "";
  };

  return (
    <main className="studio-shell">
      <div className="studio-nameplate">
        <Link className="wordmark" href="/" aria-label="cetak naik beranda">cetak<span className="slash"> / </span>naik<span aria-hidden="true">.</span></Link>
        <nav className="studio-nav" aria-label="Navigasi studio">
          <button type="button" className={view === "upscale" ? "is-active" : ""} aria-pressed={view === "upscale"} onClick={() => setView("upscale")}>Upscale</button>
          <button type="button" className={view === "library" ? "is-active" : ""} aria-pressed={view === "library"} disabled={isWorking} onClick={() => setView("library")}>Library</button>
        </nav>
      </div>

      <section className={`studio-grid${focusedView ? " is-focused" : ""}`} aria-labelledby="studio-title">
        {focusedView ? <h1 id="studio-title" className="sr-only">{view === "library" ? "Library hasil upscale" : "Status upscale foto"}</h1> : null}
        {view === "upscale" && !focusedView ? <aside className="intro-panel">
          <div className="eyebrow-line eyebrow">Alat perbesar foto</div>
          <h1 id="studio-title" className="hero-title">Perbesar foto<br />dengan <em>mudah.</em></h1>
          <p className="hero-copy">Pilih foto, pilih ukuran, lalu tekan tombol mulai. Sesederhana itu.</p>
          <p className="hero-meta"><span><b>Format</b> · JPG, PNG, WebP</span><span><b>Batas</b> · 30 MB</span></p>
        </aside> : null}

        <section className={`work-panel${focusedView ? " is-focused" : ""}`} aria-label={view === "library" ? "Library hasil upscale" : focusedView ? "Status perbesar foto" : "Form perbesar foto"}>
          {view === "library" ? <MediaLibrary /> : null}
          {showSetup ? <>
          <div className="section">
            <div className="section-head"><p className="section-number">Pilih foto</p><p className="section-hint">{file ? "Siap diproses" : "Belum ada foto"}</p></div>
            <label className={`drop-zone${file ? " has-file" : ""}${isDragging ? " is-dragging" : ""}`} htmlFor="source-file" aria-describedby={helpId} onDragEnter={(event) => { event.preventDefault(); setIsDragging(true); }} onDragOver={(event) => event.preventDefault()} onDragLeave={() => setIsDragging(false)} onDrop={dropFile}>
              <div className="drop-row"><span className="drop-prompt">{file ? "Ganti foto" : "Pilih foto"}</span><span className="drop-action">{file ? "Pilih foto lain" : "Pilih file"}</span></div>
              <p className="drop-detail">{file ? `${file.name}, ${formatSize(file.size)}` : "JPG, PNG, atau WebP. Maksimal 30 MB."}</p>
              {file && !previewUrl ? <div className="file-line" aria-hidden="true"><span className="file-name">{file.name}</span><span className="file-meta">{formatSize(file.size)}</span></div> : null}
              <input id="source-file" ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" aria-describedby={helpId} disabled={isWorking} onChange={selectFile} />
            </label>
            {previewUrl ? <div className="preview-frame" aria-hidden="true"><Image alt="" src={previewUrl} unoptimized fill sizes="320px" style={{ objectFit: "contain" }} /></div> : null}
            <p id={helpId} className="field-hint">Foto tidak dikirim sebelum Anda menekan tombol mulai.</p>
          </div>

          <div className="section">
            <div className="section-head"><p className="section-number">Ukuran hasil</p><p className="section-hint">Seberapa besar?</p></div>
            <fieldset className="specs"><legend className="sr-only">Skala pembesaran</legend>{SCALE_OPTIONS.map((option) => <label key={option.value} className="spec-row"><input type="radio" name="scale" value={option.value} checked={scale === option.value} disabled={isWorking} onChange={() => setScale(option.value)} /><span className="marker" aria-hidden="true" /><span><span className="spec-label">{option.label}</span><span className="spec-detail">{option.detail}</span></span></label>)}</fieldset>
          </div>

          <div className="section">
            <div className="section-head"><p className="section-number">Jenis gambar</p><p className="section-hint">Pilih model AI</p></div>
            <fieldset className="specs"><legend className="sr-only">Preset Real-ESRGAN</legend>{MODEL_OPTIONS.map((option) => <label key={option.value} className="spec-row"><input type="radio" name="model-version" value={option.value} checked={modelVersion === option.value} disabled={isWorking} onChange={() => setModelVersion(option.value)} /><span className="marker" aria-hidden="true" /><span><span className="spec-label">{option.label}</span><span className="spec-detail">{option.detail}</span></span></label>)}</fieldset>
            <p className="field-hint">Untuk pattern/ilustrasi seperti contoh Anda, gunakan General Plus. Anime cocok untuk gaya cartoon/anime.</p>
          </div>

          {error ? <div className="section" style={{ paddingBlock: 0, borderTop: 0 }}><p className="alert is-error" role="alert"><IconAlert /><span><b>Gagal:</b> {error}</span></p></div> : null}
          {notice ? <div className="section" style={{ paddingBlock: 0, borderTop: 0 }}><p className="alert is-notice" role="status"><IconCheck /><span><b>Info:</b> {notice}</span></p></div> : null}
          <div className="section" style={{ borderTop: 0 }}><button type="button" className="btn btn-primary btn-block" onClick={start} disabled={!file || isSubmitting || processing || isCancelling}><span>Mulai upscale foto</span></button></div>
          </> : null}

          {view === "upscale" && isWorking ? <div className="section section-focus"><div className="section-head"><p className="section-number">Sedang diproses</p><p className="section-hint">Mohon tunggu</p></div><div className="process-summary">{previewUrl ? <span className="process-thumb" aria-hidden="true"><Image alt="" src={previewUrl} unoptimized fill sizes="56px" style={{ objectFit: "cover" }} /></span> : null}<span className="process-file"><b>{file?.name ?? "Foto Anda"}</b><small>{selectedModelLabel}, {scale}</small></span></div>{error ? <p className="alert is-error" role="alert"><IconAlert /><span><b>Perhatian:</b> {error}</span></p> : null}<div className="process" aria-live="polite" aria-busy="true"><div className="process-head"><p className="process-status">{statusTitle}</p><p className="process-pct">{typeof progressPct === "number" ? `${progressPct}%` : "..."}</p></div><div className={`progress${progressPct === null ? " is-indeterminate" : ""}`} role="presentation"><span style={typeof progressPct === "number" ? { width: `${progressPct}%` } : undefined} /></div><ol className="stages"><li className={stageClass("upload")}><span className="num">01</span> Unggah</li><li className={stageClass("prepare")}><span className="num">02</span> Siapkan</li><li className={stageClass("process")}><span className="num">03</span> Proses</li><li className={stageClass("done")}><span className="num">04</span> Hasil</li></ol><p className="field-hint">{statusDetail}</p><div className="process-foot">{processing ? <button className="text-link is-danger" disabled={isCancelling} onClick={cancel} type="button">{isCancelling ? "Membatalkan..." : "Batalkan proses"}</button> : <span />}</div></div></div> : null}

          {view === "upscale" && (job?.status === "failed" || job?.status === "aborted") ? <div className="section"><div className="result"><div className="result-head"><p className="section-number">Upscale gagal</p><h2 className="result-title is-error">Foto belum berhasil diproses</h2></div><p className="result-copy">{job.error ?? "Foto tidak dapat diselesaikan. Coba lagi dengan foto berbeda."}</p><div className="result-row"><button type="button" className="btn btn-secondary" onClick={() => setJob(null)}><IconRefresh /><span>Coba lagi</span></button></div></div></div> : null}

          {view === "upscale" && job?.status === "canceled" ? <div className="section"><div className="result"><div className="result-head"><p className="section-number">Proses dibatalkan</p><h2 className="result-title">Tidak diproses</h2></div><p className="result-copy">Proses dihentikan sebelum selesai. Pilih foto baru untuk memulai lagi.</p><div className="result-row"><button type="button" className="btn btn-secondary" onClick={() => setJob(null)}><IconRefresh /><span>Tutup</span></button></div></div></div> : null}

          {view === "upscale" && output ? <div className="section"><div className="result"><div className="result-head"><p className="section-number">Selesai</p><h2 className="result-title">Foto siap diunduh</h2></div><p className="result-copy">Unduh segera. Link hasil akan kedaluwarsa setelah beberapa waktu.</p><div className="preview-frame"><Image alt="Hasil upscale foto" src={output} unoptimized fill sizes="320px" style={{ objectFit: "contain" }} /></div><div className={`library-save-status is-${librarySaveState}`} role="status">{librarySaveState === "saving" ? <span>Menyimpan ke Library...</span> : null}{librarySaveState === "saved" ? <><span><IconCheck /> Tersimpan di Library</span><button type="button" className="text-link" onClick={() => setView("library")}>Lihat Library</button></> : null}{librarySaveState === "error" ? <><span>Belum tersimpan di Library.</span><button type="button" className="text-link" onClick={() => { savedOutputKey.current = ""; setSaveRetry((current) => current + 1); }}>Coba simpan</button></> : null}</div><div className="result-row"><a className="btn btn-primary" download href={output} rel="noreferrer" target="_blank"><IconDownload /><span>Unduh foto</span></a><button type="button" className="btn btn-secondary" onClick={reset}><IconRefresh /><span>Foto baru</span></button></div></div></div> : null}
        </section>
      </section>
    </main>
  );
}
