"use client";

import { upload } from "@vercel/blob/client";
import { ChangeEvent, useEffect, useMemo, useState } from "react";
import Link from "next/link";

type JobKind = "image" | "video";
type Job = { id: string; cleanup: string; status: string; output?: string | string[] };

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/webm"];
const IMAGE_LIMIT = 30 * 1024 * 1024;
const VIDEO_LIMIT = 250 * 1024 * 1024;
const SCALE_OPTIONS: Array<"2x" | "4x" | "6x"> = ["2x", "4x", "6x"];
const VIDEO_SIZE_OPTIONS: Array<{ label: string; value: "1080p" | "4k" }> = [
  { label: "HD", value: "1080p" },
  { label: "4K", value: "4k" },
];

function outputUrl(output?: string | string[]) {
  if (typeof output === "string") return output;
  return output?.[0] ?? null;
}

function formatSize(size: number) {
  return `${(size / 1024 / 1024).toFixed(size >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
}

function isFinished(status?: string) {
  return status === "succeeded" || status === "failed" || status === "canceled" || status === "aborted";
}

export function UpscaleStudio() {
  const [kind, setKind] = useState<JobKind>("image");
  const [file, setFile] = useState<File | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [scale, setScale] = useState<"2x" | "4x" | "6x">("4x");
  const [resolution, setResolution] = useState<"1080p" | "4k">("1080p");

  const output = outputUrl(job?.output);
  const processing = Boolean(job && !isFinished(job.status));
  const isWorking = isSubmitting || processing;
  const accepts = kind === "image" ? "image/jpeg,image/png,image/webp" : "video/mp4,video/quicktime,video/webm";
  const fileLimit = kind === "image" ? IMAGE_LIMIT : VIDEO_LIMIT;

  const fileMessage = useMemo(() => {
    if (!file) return kind === "image" ? "JPG, PNG, atau WebP sampai 30 MB." : "MP4, MOV, atau WebM sampai 250 MB.";
    return `${file.name} (${formatSize(file.size)})`;
  }, [file, kind]);

  useEffect(() => {
    if (!job || isFinished(job.status)) return;
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/predictions/${job.id}?cleanup=${encodeURIComponent(job.cleanup)}`, { cache: "no-store" });
        const result = (await response.json()) as { status?: string; output?: string | string[]; error?: string };
        if (!response.ok) throw new Error(result.error ?? "Status proses tidak dapat diperiksa.");
        setJob((current) => current ? { ...current, status: result.status ?? current.status, output: result.output } : null);
        if (result.error) setError(result.error);
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "Status proses tidak dapat diperiksa.");
      }
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [job]);

  function chooseKind(nextKind: JobKind) {
    setKind(nextKind);
    setFile(null);
    setJob(null);
    setError("");
    setNotice("");
  }

  function selectFile(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files?.[0] ?? null;
    setError("");
    setNotice("");
    setJob(null);
    if (!selected) {
      setFile(null);
      return;
    }
    const allowed = kind === "image" ? IMAGE_TYPES : VIDEO_TYPES;
    if (!allowed.includes(selected.type)) {
      setFile(null);
      setError("Format file belum didukung.");
      return;
    }
    if (selected.size > fileLimit) {
      setFile(null);
      setError(`Ukuran file melebihi batas ${formatSize(fileLimit)}.`);
      return;
    }
    setFile(selected);
  }

  async function start() {
    if (!file || isSubmitting) return;
    setError("");
    setNotice("");
    setJob(null);
    setIsSubmitting(true);
    try {
      const isLocalDevelopment = process.env.NODE_ENV !== "production";
      const response = isLocalDevelopment
        ? await submitDirectlyToReplicate(file)
        : await submitThroughBlob(file);
      const result = (await response.json()) as Job & { error?: string };
      if (!response.ok || !result.id) throw new Error(result.error ?? "Topaz belum bisa memulai proses.");
      setJob(result);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "File belum dapat diproses.");
    } finally {
      setIsSubmitting(false);
    }
  }

  function submitDirectlyToReplicate(source: File) {
    const formData = new FormData();
    formData.set("file", source);
    formData.set("type", kind);
    formData.set("scale", scale);
    formData.set("resolution", resolution);
    return fetch("/api/predictions/direct", { method: "POST", body: formData });
  }

  async function submitThroughBlob(source: File) {
    const blob = await upload(`source/${kind}-${Date.now()}-${source.name}`, source, {
      access: "public",
      handleUploadUrl: "/api/blob/upload",
      clientPayload: JSON.stringify({ type: kind }),
      multipart: source.size > 4 * 1024 * 1024,
    });
    return fetch("/api/predictions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: kind,
        fileUrl: blob.url,
        settings: kind === "image" ? { scale } : { resolution },
      }),
    });
  }

  function reset() {
    setFile(null);
    setJob(null);
    setError("");
    setNotice("");
  }

  async function cancel() {
    if (!job || isCancelling) return;
    setError("");
    setIsCancelling(true);
    try {
      const response = await fetch(`/api/predictions/${job.id}/cancel?cleanup=${encodeURIComponent(job.cleanup)}`, {
        method: "POST",
      });
      const result = (await response.json()) as { status?: string; error?: string };
      if (!response.ok) throw new Error(result.error ?? "Proses belum bisa dibatalkan.");
      setJob((current) => current ? { ...current, status: result.status ?? "canceled" } : null);
      setFile(null);
      setNotice("Proses dibatalkan. Pilih file baru untuk memulai lagi.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Proses belum bisa dibatalkan.");
    } finally {
      setIsCancelling(false);
    }
  }

  const progressCopy = isSubmitting
    ? { title: "Mengunggah file", detail: "File sedang dikirim ke proses upscale." }
    : job?.status === "starting"
      ? { title: "Menyiapkan upscale", detail: "AI sedang menyiapkan file Anda." }
      : { title: "Upscaling", detail: "File sedang diproses. Biasanya perlu beberapa saat." };

  return (
    <main className="studio-shell">
      <header className="studio-header">
        <Link className="brand-mark" href="/">UPSCALE</Link>
        <p>Image &amp; video upscale</p>
      </header>

      <section className="studio-grid" aria-labelledby="studio-title">
        <div className="intro-panel">
          <h1 id="studio-title">Upscale file untuk cetak.</h1>
          <p className="intro-copy">Pilih file, pilih ukuran, lalu unduh saat proses selesai.</p>
        </div>

        <section className="work-panel" aria-label="Form perbesar file">
          <div className="mode-switch" role="tablist" aria-label="Jenis file">
            <button aria-selected={kind === "image"} className={kind === "image" ? "selected" : ""} onClick={() => chooseKind("image")} role="tab" type="button">
              Foto
            </button>
            <button aria-selected={kind === "video"} className={kind === "video" ? "selected" : ""} onClick={() => chooseKind("video")} role="tab" type="button">
              Video
            </button>
          </div>

          <label className={`drop-zone${file ? " has-file" : ""}`} htmlFor="source-file">
            <span className="drop-title">Pilih {kind === "image" ? "foto" : "video"}</span>
            <span className="drop-copy">{fileMessage}</span>
            <span className="file-button">{file ? "Ganti file" : "Cari file"}</span>
            <input accept={accepts} id="source-file" onChange={selectFile} type="file" />
          </label>

          {kind === "image" ? (
            <fieldset className="settings choice-field">
              <legend>Scale</legend>
              <div className="quick-options quick-options-three">
                {SCALE_OPTIONS.map((option) => (
                  <button
                    aria-pressed={scale === option}
                    className={scale === option ? "selected" : ""}
                    key={option}
                    onClick={() => setScale(option)}
                    type="button"
                  >
                    {option}
                  </button>
                ))}
              </div>
            </fieldset>
          ) : (
            <fieldset className="settings choice-field">
              <legend>Output size</legend>
              <div className="quick-options">
                {VIDEO_SIZE_OPTIONS.map((option) => (
                  <button
                    aria-pressed={resolution === option.value}
                    className={resolution === option.value ? "selected" : ""}
                    key={option.value}
                    onClick={() => setResolution(option.value)}
                    type="button"
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </fieldset>
          )}

          {error ? <p className="form-error" role="alert">{error}</p> : null}
          {notice ? <p className="form-notice" role="status">{notice}</p> : null}

          {isWorking ? (
            <section aria-busy="true" aria-live="polite" className="progress-status" role="status">
              <div className="progress-copy">
                <strong>{isCancelling ? "Membatalkan proses" : progressCopy.title}</strong>
                <span>{isCancelling ? "Mohon tunggu sebentar." : progressCopy.detail}</span>
              </div>
              <div aria-hidden="true" className="indeterminate-progress"><span /></div>
              {processing ? (
                <button className="text-button" disabled={isCancelling} onClick={cancel} type="button">
                  {isCancelling ? "Membatalkan..." : "Batalkan"}
                </button>
              ) : null}
            </section>
          ) : !output ? (
            <button className="primary-button process-button" disabled={!file || isSubmitting || processing} onClick={start} type="button">
              Upscale {kind === "image" ? "foto" : "video"}
            </button>
          ) : (
            <div className="result-box" aria-live="polite">
              <strong>Hasil siap diunduh</strong>
              <div className="result-actions">
                <a className="primary-button" href={output} rel="noreferrer" target="_blank">Unduh hasil</a>
                <button className="secondary-button" onClick={reset} type="button">File baru</button>
              </div>
            </div>
          )}

        </section>
      </section>

    </main>
  );
}
