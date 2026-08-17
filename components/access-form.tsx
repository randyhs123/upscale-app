"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

function safeNext(value: string | null) {
  return value && value.startsWith("/") && !value.startsWith("//") && !value.includes("\\") ? value : "/";
}

export function AccessForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Tidak dapat masuk.");
      router.replace(safeNext(params.get("next")));
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Tidak dapat masuk.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="access-shell">
      <form className="access-card" onSubmit={submit} noValidate>
        <Link className="wordmark" href="/login" aria-label="Upscale by Harun Studio">
          Upscale <span>by Harun Studio</span>
          <span aria-hidden="true">.</span>
        </Link>

        <div>
          <p className="eyebrow" style={{ margin: "0 0 12px" }}>Masuk ke studio</p>
          <h1 className="access-title">
            Selamat datang<br />
            <em style={{ fontStyle: "italic" }}>kembali.</em>
          </h1>
        </div>

        <p className="access-copy">
          Masukkan kode akses untuk melanjutkan. Anda hanya perlu memasukkannya sekali di perangkat ini.
        </p>

        <div className="access-field">
          <label htmlFor="access-code">Kode akses</label>
          <input
            id="access-code"
            type="password"
            autoComplete="current-password"
            value={code}
            disabled={loading}
            onChange={(event) => setCode(event.target.value)}
            required
          />
        </div>

        {error ? (
          <p className="alert is-error" role="alert">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
              <path d="M12 9v4m0 4h.01M5.07 19h13.86a2 2 0 0 0 1.74-3L13.74 4a2 2 0 0 0-3.48 0L3.33 16a2 2 0 0 0 1.74 3Z" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span><b>Gagal</b> · {error}</span>
          </p>
        ) : null}

        <button
          type="submit"
          className="btn btn-primary btn-block"
          disabled={loading || code.length === 0}
        >
          {loading ? (
            <>
              <span className="btn-spinner" aria-hidden="true" />
              <span>Memeriksa…</span>
            </>
          ) : (
            <span>Masuk studio</span>
          )}
        </button>

        <div className="access-foot">
          <span>Sesi tersimpan 30 hari</span>
          <span>Harun Studio</span>
        </div>
      </form>
    </main>
  );
}
