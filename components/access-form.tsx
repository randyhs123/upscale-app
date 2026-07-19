"use client";

import { FormEvent, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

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
      router.replace(params.get("next") || "/");
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Tidak dapat masuk.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="access-shell">
      <form className="access-card" onSubmit={submit}>
        <p className="brand-mark">UPSCALE</p>
        <h1>Masuk ke studio</h1>
        <p>Masukkan kode akses untuk memproses file pelanggan.</p>
        <label htmlFor="access-code">Kode akses</label>
        <input
          autoComplete="current-password"
          id="access-code"
          onChange={(event) => setCode(event.target.value)}
          required
          type="password"
          value={code}
        />
        {error ? <p className="form-error" role="alert">{error}</p> : null}
        <button className="primary-button" disabled={loading} type="submit">
          {loading ? "Memeriksa..." : "Masuk"}
        </button>
      </form>
    </main>
  );
}
