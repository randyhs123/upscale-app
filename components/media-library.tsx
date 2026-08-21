"use client";

import {
  Alert,
  AlertDescription,
  AlertIcon,
  AlertTitle,
} from "@appica/ui-react/alert";
import {
  AlertDialog,
  AlertDialogBody,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@appica/ui-react/alert-dialog";
import { Badge } from "@appica/ui-react/badge";
import { Button, buttonVariants } from "@appica/ui-react/button";
import {
  Card,
  CardDescription,
  CardFooter,
  CardHeader,
  CardMedia,
  CardTitle,
} from "@appica/ui-react/card";
import { Skeleton } from "@appica/ui-react/skeleton";
import { AlertTriangle, CircleCheck, FileDownload, Trash } from "@appica/icons-react";
import Image from "next/image";
import { useEffect, useState } from "react";
import type { MediaItem } from "@/lib/media-library";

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
  const imageUrl = `/api/library/${encodeURIComponent(item.id)}/file`;
  const thumbnailUrl = `/api/library/${encodeURIComponent(item.id)}/thumbnail`;

  return (
    <Card frame="solid" render={<article />} className="min-w-0">
      <CardMedia className="aspect-square bg-background-muted sm:aspect-[4/3]">
        <Image src={thumbnailUrl} alt={item.filename} fill unoptimized loading="lazy" sizes="(max-width: 639px) 46vw, (max-width: 1100px) 42vw, 280px" />
      </CardMedia>
      <CardHeader className="gap-1 p-3 sm:gap-2 sm:p-4">
        <CardTitle className="truncate text-sm sm:text-base" title={item.filename}>{item.filename}</CardTitle>
        <CardDescription className="truncate text-xs sm:text-sm">{item.model}</CardDescription>
        <div className="flex flex-wrap gap-1 sm:gap-2">
          <Badge variant="soft" size="sm">{item.scale}</Badge>
          <Badge variant="outline" size="sm">{formatBytes(item.size)}</Badge>
          <Badge variant="outline" size="sm">{formatDate(item.createdAt)}</Badge>
        </div>
      </CardHeader>
      <CardFooter className="flex-col items-stretch gap-1 p-3 sm:flex-row sm:items-center sm:justify-between sm:gap-2 sm:p-4">
        <a
          className={`${buttonVariants({ variant: "soft", size: "sm" })} w-full justify-center sm:w-auto`}
          href={`${imageUrl}?download=1`}
          download={item.filename}
        >
          <FileDownload data-icon="start" />
          Unduh
        </a>
        <Button type="button" variant="ghost" size="sm" className="w-full justify-center text-error-intense hover:bg-error-subtle sm:w-auto" onClick={() => onDelete(item.id)}>
          <Trash data-icon="start" />
          Hapus
        </Button>
      </CardFooter>
    </Card>
  );
}

function MediaListRow({ item, onDelete }: { item: MediaItem; onDelete: (id: string) => void }) {
  const imageUrl = `/api/library/${encodeURIComponent(item.id)}/file`;
  const thumbnailUrl = `/api/library/${encodeURIComponent(item.id)}/thumbnail`;

  return (
    <li className="flex items-center gap-3 rounded-xl border border-border bg-background p-2">
      <div className="relative size-12 shrink-0 overflow-hidden rounded-lg bg-background-muted">
        <Image src={thumbnailUrl} alt="" fill unoptimized loading="lazy" sizes="48px" className="object-cover" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-foreground-intense">{item.filename}</p>
        <p className="truncate text-xs text-foreground-muted">{item.model} · {item.scale} · {formatBytes(item.size)}</p>
      </div>
      <a
        className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
        href={`${imageUrl}?download=1`}
        download={item.filename}
        aria-label={`Unduh ${item.filename}`}
      >
        <FileDownload />
      </a>
      <Button type="button" variant="ghost" size="icon-sm" className="text-error-intense hover:bg-error-subtle" aria-label={`Hapus ${item.filename}`} onClick={() => onDelete(item.id)}>
        <Trash />
      </Button>
    </li>
  );
}

function LoadingCard() {
  return (
    <Card frame="solid" className="min-w-0">
      <Skeleton className="aspect-square rounded-(--card-radius) sm:aspect-[4/3]" />
      <CardHeader className="p-3 sm:p-4">
        <Skeleton className="h-5 w-3/4" />
        <Skeleton className="h-4 w-1/2" />
      </CardHeader>
    </Card>
  );
}

type DeleteTarget = { kind: "item"; id: string } | { kind: "all" };

export function MediaLibrary() {
  const [items, setItems] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/library", { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json() as { items?: MediaItem[]; error?: string };
        if (!response.ok) throw new Error(result.error);
        if (active) setItems(result.items ?? []);
      })
      .catch(() => { if (active) setError("Library tidak dapat dibuka."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  function askRemoveItem(id: string) {
    setError("");
    setDeleteTarget({ kind: "item", id });
  }

  function askRemoveAll() {
    setError("");
    setDeleteTarget({ kind: "all" });
  }

  async function confirmRemove() {
    if (!deleteTarget || deleting) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    setDeleting(true);
    try {
      const query = target.kind === "item" ? `?id=${encodeURIComponent(target.id)}` : "";
      const response = await fetch(`/api/library${query}`, { method: "DELETE" });
      if (!response.ok) throw new Error("Delete failed");
      if (target.kind === "item") setItems((current) => current.filter((item) => item.id !== target.id));
      else setItems([]);
    } catch {
      setError(target.kind === "item" ? "Foto belum dapat dihapus dari Library." : "Library belum dapat dikosongkan.");
    } finally {
      setDeleting(false);
    }
  }

  const totalSize = items.reduce((total, item) => total + item.size, 0);

  return (
    <>
      <section className="grid gap-4 p-3 sm:gap-8 sm:p-6" aria-labelledby="library-title">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="grid gap-1">
            <div className="flex items-center gap-3">
              <h2 id="library-title" className="text-xl font-semibold tracking-tight text-foreground-intense sm:text-2xl">Library</h2>
              <Badge variant="primary" size="sm">Privat</Badge>
            </div>
            <p className="text-xs text-foreground-muted sm:text-sm">
              {items.length} foto{items.length ? `, ${formatBytes(totalSize)}` : ""} tersimpan.
            </p>
          </div>
          {items.length ? (
            <Button type="button" variant="destructive" size="sm" disabled={deleting} onClick={askRemoveAll}>
              <Trash data-icon="start" />
              Hapus semua
            </Button>
          ) : null}
        </div>

        {error ? (
          <Alert variant="error" layout="inline">
            <AlertIcon><AlertTriangle /></AlertIcon>
            <AlertTitle as="div">Library bermasalah</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}

        {loading ? (
          <div className="grid grid-cols-3 gap-2 sm:gap-4 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6" aria-live="polite">
            {[0, 1, 2, 3, 4, 5].map((item) => <LoadingCard key={item} />)}
          </div>
        ) : null}

        {!loading && !items.length ? (
          <Card frame={false} className="border-dashed" render={<div />}>
            <CardHeader className="items-center p-4 text-center sm:p-6">
              <div className="grid size-12 place-items-center rounded-full bg-primary-subtle text-primary">
                <CircleCheck className="size-6" />
              </div>
              <CardTitle className="text-sm sm:text-base" render={<h3 />}>Belum ada hasil tersimpan</CardTitle>
              <CardDescription>Hasil upscale dan grid yang Anda simpan akan muncul di sini.</CardDescription>
            </CardHeader>
          </Card>
        ) : null}

        {items.length ? (
          <>
            <ul className="grid gap-2 sm:hidden">
              {items.map((item) => <MediaListRow key={item.id} item={item} onDelete={askRemoveItem} />)}
            </ul>
            <div className="hidden grid-cols-3 gap-3 sm:grid md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
              {items.map((item) => <MediaCard key={item.id} item={item} onDelete={askRemoveItem} />)}
            </div>
          </>
        ) : null}

      </section>

      <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(open) => { if (!open && !deleting) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{deleteTarget?.kind === "all" ? "Hapus semua foto?" : "Hapus foto ini?"}</AlertDialogTitle>
            <AlertDialogDescription>
              Tindakan ini menghapus foto dan tidak dapat dibatalkan.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogBody />
          <AlertDialogFooter>
            <AlertDialogClose className={buttonVariants({ variant: "secondary", size: "sm" })} disabled={deleting}>Batal</AlertDialogClose>
            <Button type="button" variant="destructive" size="sm" disabled={deleting} onClick={confirmRemove} focusableWhenDisabled>
              {deleting ? "Menghapus..." : "Ya, hapus"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
