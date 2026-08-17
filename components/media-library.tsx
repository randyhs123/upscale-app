"use client";

import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { clearMediaItems, deleteMediaItem, listMediaItems, type MediaItem } from "@/lib/media-library";

function formatBytes(size: number) {
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`;
  return `${(size / 1024 / 1024).toFixed(size >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
}

function formatDate(timestamp: number) {
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(timestamp);
}

function MediaCard({ item, onDelete }: { item: MediaItem; onDelete: (id: string) => void }) {
  const imageUrl = useMemo(() => URL.createObjectURL(item.blob), [item.blob]);

  useEffect(() => () => URL.revokeObjectURL(imageUrl), [imageUrl]);

  return (
    <article className="library-card">
      <div className="library-image">
        <Image src={imageUrl} alt={item.filename} unoptimized fill sizes="(max-width: 699px) 45vw, 190px" />
      </div>
      <div className="library-card-body">
        <p className="library-filename" title={item.filename}>{item.filename}</p>
        <p className="library-meta">{item.width && item.height ? `${item.width} × ${item.height} px · ` : ""}{formatBytes(item.size)}</p>
        <p className="library-meta">{item.model} · {item.scale} · {formatDate(item.createdAt)}</p>
        <div className="library-actions">
          <a className="library-download" href={imageUrl} download={item.filename}>Unduh</a>
          <button type="button" className="text-link is-danger" onClick={() => onDelete(item.id)}>Hapus</button>
        </div>
      </div>
    </article>
  );
}

export function MediaLibrary() {
  const [items, setItems] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    listMediaItems()
      .then((savedItems) => { if (active) setItems(savedItems); })
      .catch(() => { if (active) setError("Library lokal tidak dapat dibuka di browser ini."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function removeItem(id: string) {
    if (!window.confirm("Hapus foto ini dari Library?")) return;
    try {
      await deleteMediaItem(id);
      setItems((current) => current.filter((item) => item.id !== id));
    } catch {
      setError("Foto belum dapat dihapus dari Library.");
    }
  }

  async function removeAll() {
    if (!window.confirm("Hapus semua foto dari Library lokal?")) return;
    try {
      await clearMediaItems();
      setItems([]);
    } catch {
      setError("Library belum dapat dikosongkan.");
    }
  }

  const totalSize = items.reduce((total, item) => total + item.size, 0);

  return (
    <div className="section library-section">
      <div className="library-toolbar">
        <div>
          <p className="section-number">Library</p>
          <p className="library-summary">{items.length} foto{items.length ? ` · ${formatBytes(totalSize)}` : ""} tersimpan di browser ini</p>
        </div>
        {items.length ? <button type="button" className="text-link is-danger" onClick={removeAll}>Hapus semua</button> : null}
      </div>

      {error ? <p className="alert is-error" role="alert">{error}</p> : null}
      {loading ? <div className="library-empty" aria-live="polite"><b>Membuka Library...</b></div> : null}
      {!loading && !items.length ? <div className="library-empty"><b>Belum ada hasil upscale</b><p>Hasil berikutnya akan tersimpan otomatis di browser ini.</p></div> : null}
      {items.length ? <div className="library-grid">{items.map((item) => <MediaCard key={item.id} item={item} onDelete={removeItem} />)}</div> : null}
      <p className="field-hint">Foto tetap berada di perangkat ini. Menghapus data browser dapat menghapus isi Library.</p>
    </div>
  );
}
