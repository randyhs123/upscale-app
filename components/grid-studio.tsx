"use client";

import { Alert, AlertDescription, AlertIcon, AlertTitle } from "@appica/ui-react/alert";
import { Badge } from "@appica/ui-react/badge";
import { Button, buttonVariants } from "@appica/ui-react/button";
import { Card, CardFooter } from "@appica/ui-react/card";
import { Input } from "@appica/ui-react/input";
import { NumberField } from "@appica/ui-react/number-field";
import {
  AlertTriangle,
  ChevronDown,
  CircleCheck,
  CloudUpload,
  FileDownload,
  FileUpload,
  Refresh,
  Sparkles,
} from "@appica/icons-react";
import Image from "next/image";
import { ChangeEvent, DragEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";

type GridMode = "copy" | "split";
type Paper = "source" | "a4";
type Orientation = "portrait" | "landscape";
type FitMode = "cover" | "contain";
type OutputFormat = "jpg" | "png";
type RenderStatus = "idle" | "rendering" | "ready" | "error";
type LibrarySaveState = "idle" | "saving" | "saved" | "error";

type CellSize = { width: number; height: number };

type GridCell = {
  x: number;
  y: number;
  width: number;
  height: number;
  sourceX: number;
  sourceY: number;
  sourceWidth: number;
  sourceHeight: number;
};

type GridLayout = {
  width: number;
  height: number;
  cells: GridCell[];
};

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const IMAGE_LIMIT = 30 * 1024 * 1024;
const PRINT_DPI = 300;
const MAX_CANVAS_EDGE = 8000;
const MAX_CANVAS_PIXELS = 36_000_000;
const A4 = { width: 210, height: 297 };
const DEFAULT_GAP = 3;

const SIZE_CHIPS = [
  { label: "1 × 2", rows: 1, columns: 2 },
  { label: "2 × 1", rows: 2, columns: 1 },
  { label: "2 × 2", rows: 2, columns: 2 },
  { label: "2 × 3", rows: 2, columns: 3 },
  { label: "3 × 2", rows: 3, columns: 2 },
  { label: "3 × 3", rows: 3, columns: 3 },
];

const PRINT_SIZES = [
  { label: "2 × 3 cm", width: 20, height: 30 },
  { label: "3 × 4 cm", width: 30, height: 40 },
  { label: "4 × 6 cm", width: 40, height: 60 },
];

function clampInt(value: number | null, min: number, max: number) {
  return Math.min(max, Math.max(min, Math.round(value ?? min)));
}

function mmToPx(mm: number) {
  return Math.round((mm / 25.4) * PRINT_DPI);
}

function formatBytes(size: number) {
  return `${(size / 1024 / 1024).toFixed(size >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
}

function fileStem(name: string | undefined) {
  return (name ?? "foto").replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "foto";
}

function buildLayout(sourceWidth: number, sourceHeight: number, options: {
  mode: GridMode;
  paper: Paper;
  orientation: Orientation;
  rows: number;
  columns: number;
  gapMm: number;
  cellMm: CellSize | null;
}) : GridLayout {
  const gap = mmToPx(Math.max(0, options.gapMm));
  const cells: GridCell[] = [];
  let canvasWidth: number;
  let canvasHeight: number;
  let cellWidth: number;
  let cellHeight: number;
  let startX = 0;
  let startY = 0;

  if (options.paper === "a4") {
    const baseWidth = mmToPx(A4.width);
    const baseHeight = mmToPx(A4.height);
    canvasWidth = options.orientation === "portrait" ? baseWidth : baseHeight;
    canvasHeight = options.orientation === "portrait" ? baseHeight : baseWidth;

    if (options.cellMm) {
      cellWidth = mmToPx(options.cellMm.width);
      cellHeight = mmToPx(options.cellMm.height);
      const availableWidth = canvasWidth;
      const availableHeight = canvasHeight;
      const columns = Math.max(1, Math.floor((availableWidth + gap) / (cellWidth + gap)));
      const rows = Math.max(1, Math.floor((availableHeight + gap) / (cellHeight + gap)));
      startX = Math.max(0, Math.round((canvasWidth - (columns * cellWidth + (columns - 1) * gap)) / 2));
      startY = Math.max(0, Math.round((canvasHeight - (rows * cellHeight + (rows - 1) * gap)) / 2));
      for (let row = 0; row < rows; row += 1) {
        for (let column = 0; column < columns; column += 1) {
          cells.push({
            x: startX + column * (cellWidth + gap),
            y: startY + row * (cellHeight + gap),
            width: cellWidth,
            height: cellHeight,
            sourceX: options.mode === "split" ? (column / columns) * sourceWidth : 0,
            sourceY: options.mode === "split" ? (row / rows) * sourceHeight : 0,
            sourceWidth: options.mode === "split" ? sourceWidth / columns : sourceWidth,
            sourceHeight: options.mode === "split" ? sourceHeight / rows : sourceHeight,
          });
        }
      }
      return { width: canvasWidth, height: canvasHeight, cells };
    }

    cellWidth = (canvasWidth - (options.columns - 1) * gap) / options.columns;
    cellHeight = (canvasHeight - (options.rows - 1) * gap) / options.rows;
  } else {
    const sourceCellWidth = options.mode === "split" ? sourceWidth / options.columns : sourceWidth;
    const sourceCellHeight = options.mode === "split" ? sourceHeight / options.rows : sourceHeight;
    cellWidth = sourceCellWidth;
    cellHeight = sourceCellHeight;
    canvasWidth = options.columns * cellWidth + (options.columns - 1) * gap;
    canvasHeight = options.rows * cellHeight + (options.rows - 1) * gap;
  }

  if (cellWidth < 1 || cellHeight < 1) throw new Error("Grid terlalu padat untuk ukuran kertas ini.");

  for (let row = 0; row < options.rows; row += 1) {
    for (let column = 0; column < options.columns; column += 1) {
      cells.push({
        x: startX + column * (cellWidth + gap),
        y: startY + row * (cellHeight + gap),
        width: cellWidth,
        height: cellHeight,
        sourceX: options.mode === "split" ? (column / options.columns) * sourceWidth : 0,
        sourceY: options.mode === "split" ? (row / options.rows) * sourceHeight : 0,
        sourceWidth: options.mode === "split" ? sourceWidth / options.columns : sourceWidth,
        sourceHeight: options.mode === "split" ? sourceHeight / options.rows : sourceHeight,
      });
    }
  }

  return { width: canvasWidth, height: canvasHeight, cells };
}

function loadImage(source: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new window.Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Foto belum dapat dibaca."));
    image.src = source;
  });
}

function drawCell(context: CanvasRenderingContext2D, image: HTMLImageElement, cell: GridCell, fit: FitMode) {
  const scale = fit === "cover"
    ? Math.max(cell.width / cell.sourceWidth, cell.height / cell.sourceHeight)
    : Math.min(cell.width / cell.sourceWidth, cell.height / cell.sourceHeight);
  const width = cell.sourceWidth * scale;
  const height = cell.sourceHeight * scale;
  const x = cell.x + (cell.width - width) / 2;
  const y = cell.y + (cell.height - height) / 2;
  context.save();
  context.beginPath();
  context.rect(cell.x, cell.y, cell.width, cell.height);
  context.clip();
  context.drawImage(image, cell.sourceX, cell.sourceY, cell.sourceWidth, cell.sourceHeight, x, y, width, height);
  context.restore();
}

async function renderGrid(source: string, options: {
  mode: GridMode;
  paper: Paper;
  orientation: Orientation;
  rows: number;
  columns: number;
  gapMm: number;
  cellMm: CellSize | null;
  fit: FitMode;
  format: OutputFormat;
}) {
  const image = await loadImage(source);
  const layout = buildLayout(image.naturalWidth, image.naturalHeight, options);
  // ponytail: cap browser canvas output; add worker tiling when print jobs exceed this ceiling.
  const scale = Math.min(1, MAX_CANVAS_EDGE / Math.max(layout.width, layout.height), Math.sqrt(MAX_CANVAS_PIXELS / (layout.width * layout.height)));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(layout.width * scale));
  canvas.height = Math.max(1, Math.round(layout.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Pratinjau grid belum dapat dibuat.");
  context.scale(scale, scale);
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, layout.width, layout.height);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  layout.cells.forEach((cell) => drawCell(context, image, cell, options.fit));
  const mime = options.format === "jpg" ? "image/jpeg" : "image/png";
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => result ? resolve(result) : reject(new Error("Hasil grid belum dapat dibuat.")), mime, 0.92);
  });
  return { blob, layout, scale };
}

function ControlLabel({ children, htmlFor }: { children: React.ReactNode; htmlFor?: string }) {
  return <label htmlFor={htmlFor} className="grid gap-1 text-sm font-medium text-foreground-intense">{children}</label>;
}

function GapControl({ value, onValueChange }: { value: number; onValueChange: (value: number | null) => void }) {
  return <div className="grid gap-1"><ControlLabel>Jarak antar foto (mm)</ControlLabel><NumberField value={value} min={0} max={20} size="lg" onValueChange={onValueChange} /></div>;
}

type ChoiceOption = { value: string; label: string; detail?: string };

function ChoiceButtons({ label, value, options, onValueChange }: { label: string; value: string; options: ChoiceOption[]; onValueChange: (value: string) => void }) {
  return (
    <div className="grid gap-1">
      <ControlLabel>{label}</ControlLabel>
      <div role="group" aria-label={label} className="grid grid-cols-2 gap-2">
        {options.map((option) => {
          const selected = value === option.value;
          return (
            <Button key={option.value} type="button" variant={selected ? "primary" : "outline"} size="md" className={`h-auto min-h-11 justify-center px-3 text-center focus-visible:ring-2 focus-visible:ring-foreground-intense ${selected ? "border-primary bg-primary text-primary-foreground hover:border-primary hover:bg-primary hover:text-primary-foreground" : "border-border-strong bg-background text-foreground-intense hover:border-border-strong hover:bg-background-subtle hover:text-foreground-intense"}`} aria-pressed={selected} onClick={() => onValueChange(option.value)}>
              <span className="grid gap-0.5">
                <span>{option.label}</span>
                {option.detail ? <span className={`text-xs ${selected ? "opacity-80" : "text-foreground-muted"}`}>{option.detail}</span> : null}
              </span>
            </Button>
          );
        })}
      </div>
    </div>
  );
}

export function GridStudio({ onUpscale }: { onUpscale: (file: File) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<GridMode>("copy");
  const [paper, setPaper] = useState<Paper>("source");
  const [orientation, setOrientation] = useState<Orientation>("portrait");
  const [rows, setRows] = useState(2);
  const [columns, setColumns] = useState(2);
  const [gapMm, setGapMm] = useState(DEFAULT_GAP);
  const [cellMm, setCellMm] = useState<CellSize | null>(null);
  const [isCustomSize, setIsCustomSize] = useState(false);
  const [isCustomPrint, setIsCustomPrint] = useState(false);
  const [fit, setFit] = useState<FitMode>("contain");
  const [format, setFormat] = useState<OutputFormat>("jpg");
  const [isDragging, setIsDragging] = useState(false);
  const [renderStatus, setRenderStatus] = useState<RenderStatus>("idle");
  const [error, setError] = useState("");
  const [output, setOutput] = useState<Blob | null>(null);
  const [librarySaveState, setLibrarySaveState] = useState<LibrarySaveState>("idle");
  const [libraryError, setLibraryError] = useState("");
  const [renderInfo, setRenderInfo] = useState<{ width: number; height: number; count: number; scale: number; cells: GridCell[] } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const renderVersion = useRef(0);
  const helpId = useId();
  const sourceUrl = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  const outputUrl = useMemo(() => (output ? URL.createObjectURL(output) : null), [output]);
  const previewDimensions = renderInfo ? {
    width: Math.max(1, Math.round(renderInfo.width * renderInfo.scale)),
    height: Math.max(1, Math.round(renderInfo.height * renderInfo.scale)),
  } : null;
  const summary = paper === "a4"
    ? cellMm
      ? `Cetak ${cellMm.width / 10} × ${cellMm.height / 10} cm`
      : `A4 · ${rows} × ${columns}`
    : `${rows} × ${columns} · ${mode === "copy" ? "Salin" : "Potong"}`;

  useEffect(() => () => { if (sourceUrl) URL.revokeObjectURL(sourceUrl); }, [sourceUrl]);
  useEffect(() => () => { if (outputUrl) URL.revokeObjectURL(outputUrl); }, [outputUrl]);

  useEffect(() => {
    if (!sourceUrl) return;
    const version = ++renderVersion.current;
    let active = true;
    const statusTimer = window.setTimeout(() => {
      if (active) {
        setRenderStatus("rendering");
        setError("");
      }
    }, 0);
    renderGrid(sourceUrl, { mode, paper, orientation, rows, columns, gapMm, cellMm, fit, format })
      .then((result) => {
        if (!active || version !== renderVersion.current) return;
        setOutput(result.blob);
        setRenderInfo({ width: result.layout.width, height: result.layout.height, count: result.layout.cells.length, scale: result.scale, cells: result.layout.cells });
        setRenderStatus("ready");
        setLibrarySaveState("idle");
        setLibraryError("");
      })
      .catch((reason: unknown) => {
        if (!active || version !== renderVersion.current) return;
        setOutput(null);
        setRenderInfo(null);
        setRenderStatus("error");
        setLibrarySaveState("idle");
        setLibraryError("");
        setError(reason instanceof Error ? reason.message : "Grid belum dapat dibuat.");
      });
    return () => { active = false; window.clearTimeout(statusTimer); };
  }, [sourceUrl, mode, paper, orientation, rows, columns, gapMm, cellMm, fit, format]);

  const resetLibraryState = useCallback(() => {
    setLibrarySaveState("idle");
    setLibraryError("");
  }, []);

  const applyFile = useCallback((selected: File | null) => {
    setError("");
    if (!selected) return;
    if (!IMAGE_TYPES.includes(selected.type) || selected.size > IMAGE_LIMIT) {
      setError(!IMAGE_TYPES.includes(selected.type) ? "Format foto belum didukung." : `Ukuran foto melebihi batas ${formatBytes(IMAGE_LIMIT)}.`);
      return;
    }
    setFile(selected);
    setOutput(null);
    setRenderInfo(null);
    setRenderStatus("idle");
    resetLibraryState();
  }, [resetLibraryState]);

  const selectFile = useCallback((event: ChangeEvent<HTMLInputElement>) => applyFile(event.target.files?.[0] ?? null), [applyFile]);
  const dropFile = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    applyFile(event.dataTransfer.files?.[0] ?? null);
  }, [applyFile]);

  function clearFile() {
    setFile(null);
    setOutput(null);
    setRenderInfo(null);
    setRenderStatus("idle");
    setError("");
    resetLibraryState();
    if (inputRef.current) inputRef.current.value = "";
  }

  const changeMode = useCallback((value: string) => {
    if (value !== "copy" && value !== "split") return;
    setMode(value);
    if (value === "split") {
      setPaper("source");
      setCellMm(null);
      setIsCustomPrint(false);
      setFit("cover");
    } else {
      setFit("contain");
    }
  }, []);

  const changePaper = useCallback((value: string) => {
    if (value !== "source" && value !== "a4") return;
    setPaper(value);
    if (value === "source") {
      setCellMm(null);
      setIsCustomPrint(false);
    }
  }, []);

  const selectPrintSize = useCallback((size: CellSize | null) => {
    setIsCustomPrint(false);
    setCellMm(size ? { ...size } : null);
    if (size) setFit("cover");
  }, []);

  const selectCustomPrint = useCallback(() => {
    setIsCustomPrint(true);
    setCellMm((current) => current ?? { width: 30, height: 40 });
  }, []);

  function downloadName() {
    const sizeLabel = cellMm ? `${cellMm.width * 10}x${cellMm.height * 10}mm-a4` : `${rows}x${columns}`;
    return `${fileStem(file?.name)}-${sizeLabel}-grid.${format}`;
  }

  function upscaleGrid() {
    if (!output) return;
    onUpscale(new File([output], downloadName(), { type: output.type || (format === "jpg" ? "image/jpeg" : "image/png") }));
  }

  async function saveToLibrary() {
    if (!output || librarySaveState === "saving" || librarySaveState === "saved") return;
    setLibrarySaveState("saving");
    setLibraryError("");
    try {
      const formData = new FormData();
      formData.set("file", output, downloadName());
      formData.set("model", `Grid · ${summary}`);
      formData.set("scale", "Grid");
      const response = await fetch("/api/library", { method: "POST", body: formData });
      const result = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Hasil belum dapat disimpan ke Library.");
      setLibrarySaveState("saved");
    } catch (reason) {
      setLibrarySaveState("error");
      setLibraryError(reason instanceof Error ? reason.message : "Hasil belum dapat disimpan ke Library.");
    }
  }

  return (
    <>
      <section className="grid gap-4 p-4 sm:gap-6 sm:p-6" aria-labelledby="grid-title">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="grid gap-1">
            <div className="flex items-center gap-3">
              <h1 id="grid-title" className="text-xl font-semibold tracking-tight text-foreground-intense sm:text-2xl">Grid foto</h1>
              <Badge variant="primary" size="sm">Percetakan</Badge>
            </div>
            <p className="text-sm text-foreground-muted">Masukkan foto, atur susunan, dan lihat hasilnya secara langsung.</p>
          </div>
          {file ? <Badge variant={renderStatus === "ready" ? "success" : "outline"} size="sm">{summary}</Badge> : null}
        </div>
      </section>

      {!file ? (
        <section className="grid gap-4 border-t border-border p-4 sm:gap-5 sm:p-6" aria-label="Masukkan foto">
          <Input ref={inputRef} className="sr-only" type="file" tabIndex={-1} aria-hidden="true" accept="image/jpeg,image/png,image/webp" onChange={selectFile} />
          <div
            className={`grid justify-items-center gap-3 rounded-2xl border-2 border-dashed p-4 text-center transition-colors sm:gap-4 sm:p-8 ${isDragging ? "border-primary bg-primary-subtle" : "border-border-strong bg-background-subtle hover:border-primary"}`}
            aria-describedby={helpId}
            onDragEnter={(event) => { event.preventDefault(); setIsDragging(true); }}
            onDragOver={(event) => event.preventDefault()}
            onDragLeave={() => setIsDragging(false)}
            onDrop={dropFile}
          >
            <div className="grid size-12 place-items-center rounded-xl bg-primary-subtle text-primary sm:size-14 sm:rounded-2xl"><CloudUpload className="size-6 sm:size-7" /></div>
            <div className="grid gap-1"><p className="font-semibold text-foreground-intense">Tarik foto ke sini</p><p className="text-xs text-foreground-muted sm:text-sm">Atau pilih dari perangkat</p></div>
            <Button type="button" variant="primary" size="lg" className="min-h-11" onClick={() => inputRef.current?.click()}><FileUpload data-icon="start" />Pilih file</Button>
          </div>
          <p id={helpId} className="text-xs text-foreground-muted">JPG, PNG, atau WebP · Maks. 30 MB</p>
          {error ? <Alert variant="error" layout="inline"><AlertIcon><AlertTriangle /></AlertIcon><AlertTitle as="div">Foto bermasalah</AlertTitle><AlertDescription>{error}</AlertDescription></Alert> : null}
        </section>
      ) : (
        <>
          <div className="items-start gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_440px] xl:gap-8">
          <section className="grid gap-3 p-4 sm:gap-4 sm:p-6" aria-label="Preview grid">
            <Card frame={false} inset={false} className="mx-auto w-full max-w-4xl rounded-none" contentProps={{ className: "rounded-none border-0 p-0" }} render={<div />}>
              <div className={`relative w-full bg-background-subtle ${previewDimensions ? "" : "aspect-[4/3]"}`}>
                {outputUrl && previewDimensions && renderInfo ? (
                  <>
                    <Image src={outputUrl} alt="Preview hasil grid" width={previewDimensions.width} height={previewDimensions.height} unoptimized className="block h-auto w-full" />
                    <svg viewBox={`0 0 ${renderInfo.width} ${renderInfo.height}`} preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
                      {renderInfo.cells.map((cell, index) => (
                        <rect
                          key={index}
                          x={cell.x}
                          y={cell.y}
                          width={cell.width}
                          height={cell.height}
                          fill="none"
                          stroke="#0f172a"
                          strokeOpacity="0.35"
                          strokeWidth={Math.max(renderInfo.width, renderInfo.height) / 500}
                        />
                      ))}
                    </svg>
                  </>
                ) : (
                  <Image src={sourceUrl ?? ""} alt="Foto yang dipilih" fill unoptimized sizes="(max-width: 1024px) 94vw, 800px" className="object-contain opacity-40" />
                )}
                {renderStatus === "rendering" ? <Badge variant="primary" size="sm" className="absolute left-3 top-3">Menyusun…</Badge> : null}
              </div>
            </Card>
            <div className="mx-auto flex w-full max-w-4xl flex-wrap items-center justify-between gap-2 px-1">
              <p className="text-sm text-foreground-muted" role="status">
                {renderInfo ? `${renderInfo.count} sel · ${renderInfo.width} × ${renderInfo.height} px${renderInfo.scale < 1 ? " · diperkecil agar ringan" : ""}` : "Menyiapkan preview…"}
              </p>
              <p className="text-xs text-foreground-muted sm:hidden">{summary}</p>
            </div>
            <p className="mx-auto w-full max-w-4xl px-1 text-xs text-foreground-muted">Garis tipis pada preview hanya penanda batas sel dan margin — tidak ikut tersimpan di file.</p>
          </section>
          <div className="border-t border-border lg:border-t-0 lg:border-l">
          <section className="grid gap-4 p-4 sm:gap-5 sm:p-6" aria-labelledby="grid-settings-title">
            <h2 id="grid-settings-title" className="sr-only">Pengaturan grid</h2>
            {!(paper === "a4" && cellMm) ? (
              <div className="grid gap-1">
                <ControlLabel>Ukuran grid</ControlLabel>
                <div role="group" aria-label="Preset ukuran grid" className="flex flex-wrap gap-2">
                  {SIZE_CHIPS.map((chip) => {
                    const selected = !isCustomSize && cellMm === null && rows === chip.rows && columns === chip.columns;
                    return (
                      <Button key={chip.label} type="button" variant={selected ? "primary" : "outline"} size="md" className="min-h-11 px-4" aria-pressed={selected} onClick={() => { setRows(chip.rows); setColumns(chip.columns); setIsCustomSize(false); }}>{chip.label}</Button>
                    );
                  })}
                  <Button type="button" variant={isCustomSize ? "primary" : "outline"} size="md" className="min-h-11 px-4" aria-pressed={isCustomSize} onClick={() => setIsCustomSize(true)}>Custom</Button>
                </div>
                {isCustomSize ? (
                  <div className="grid grid-cols-2 gap-3 sm:max-w-xs">
                    <div className="grid gap-1"><ControlLabel>Baris</ControlLabel><NumberField value={rows} min={1} max={12} size="lg" onValueChange={(value) => setRows(clampInt(value, 1, 12))} inputProps={{ "aria-label": "Jumlah baris" }} /></div>
                    <div className="grid gap-1"><ControlLabel>Kolom</ControlLabel><NumberField value={columns} min={1} max={12} size="lg" onValueChange={(value) => setColumns(clampInt(value, 1, 12))} inputProps={{ "aria-label": "Jumlah kolom" }} /></div>
                  </div>
                ) : null}
              </div>
            ) : null}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
              <ChoiceButtons
                label="Cara mengisi"
                value={mode}
                options={[
                  { value: "copy", label: "Salin foto", detail: "Foto sama di setiap sel" },
                  { value: "split", label: "Potong foto", detail: "Foto dibagi ke beberapa sel" },
                ]}
                onValueChange={changeMode}
              />
              <ChoiceButtons
                label="Media hasil"
                value={paper}
                options={[
                  { value: "source", label: "Ikuti foto", detail: "Mengikuti ukuran asli" },
                  { value: "a4", label: "A4 penuh", detail: "Pas dengan kertas A4" },
                ]}
                onValueChange={changePaper}
              />
            </div>
            {paper === "a4" ? (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
                <ChoiceButtons label="Orientasi" value={orientation} options={[{ value: "portrait", label: "Portrait" }, { value: "landscape", label: "Landscape" }]} onValueChange={(value) => { if (value === "portrait" || value === "landscape") setOrientation(value); }} />
                <div className="grid gap-1">
                  <ControlLabel>Ukuran cetak</ControlLabel>
                  <div role="group" aria-label="Ukuran cetak" className="flex flex-wrap gap-2">
                    <Button type="button" variant={!cellMm ? "primary" : "outline"} size="md" className="min-h-11 px-4" aria-pressed={!cellMm} onClick={() => selectPrintSize(null)}>Bebas</Button>
                    {PRINT_SIZES.map((size) => (
                      <Button key={size.label} type="button" variant={cellMm?.width === size.width && cellMm?.height === size.height ? "primary" : "outline"} size="md" className="min-h-11 px-4" aria-pressed={Boolean(cellMm?.width === size.width && cellMm?.height === size.height)} onClick={() => selectPrintSize(size)}>{size.label}</Button>
                    ))}
                    <Button type="button" variant={isCustomPrint || (cellMm !== null && !PRINT_SIZES.some((size) => size.width === cellMm.width && size.height === cellMm.height)) ? "primary" : "outline"} size="md" className="min-h-11 px-4" aria-pressed={isCustomPrint} onClick={selectCustomPrint}>Custom</Button>
                  </div>
                  {cellMm && (isCustomPrint || !PRINT_SIZES.some((size) => size.width === cellMm.width && size.height === cellMm.height)) ? (
                    <div className="grid grid-cols-2 gap-3 sm:max-w-xs">
                      <div className="grid gap-1"><ControlLabel>Lebar (cm)</ControlLabel><NumberField value={cellMm.width / 10} min={1} max={29} size="lg" onValueChange={(value) => setCellMm({ width: clampInt(value, 1, 29) * 10, height: cellMm.height })} inputProps={{ "aria-label": "Lebar cetakan dalam cm" }} /></div>
                      <div className="grid gap-1"><ControlLabel>Tinggi (cm)</ControlLabel><NumberField value={cellMm.height / 10} min={1} max={29} size="lg" onValueChange={(value) => setCellMm({ width: cellMm.width, height: clampInt(value, 1, 29) * 10 })} inputProps={{ "aria-label": "Tinggi cetakan dalam cm" }} /></div>
                    </div>
                  ) : null}
                  {cellMm ? <p className="text-xs text-foreground-muted">Jumlah sel otomatis mengikuti ukuran kertas.</p> : null}
                </div>
              </div>
            ) : null}
            <details className="group rounded-xl border border-border bg-background-subtle">
              <summary className="flex min-h-11 cursor-pointer select-none items-center justify-between gap-2 px-4 py-3 text-sm font-medium text-foreground-intense [&::-webkit-details-marker]:hidden">
                Opsi lanjutan
                <ChevronDown className="size-4 text-foreground-muted transition-transform group-open:rotate-180" />
              </summary>
              <div className="grid gap-4 border-t border-border p-4">
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
                  <ChoiceButtons label="Isi sel" value={fit} options={[{ value: "cover", label: "Isi penuh" }, { value: "contain", label: "Tampilkan utuh" }]} onValueChange={(value) => { if (value === "cover" || value === "contain") setFit(value); }} />
                  <GapControl value={gapMm} onValueChange={(value) => setGapMm(clampInt(value, 0, 20))} />
                </div>
                <div className="grid gap-1">
                  <ControlLabel>Format file</ControlLabel>
                  <div role="group" aria-label="Format file" className="grid grid-cols-2 gap-2">
                    {(["jpg", "png"] as const).map((value) => (
                      <Button
                        key={value}
                        type="button"
                        variant={format === value ? "primary" : "outline"}
                        size="md"
                        className="min-h-11 uppercase"
                        aria-pressed={format === value}
                        onClick={() => setFormat(value)}
                      >
                        {value}
                      </Button>
                    ))}
                  </div>
                </div>
              </div>
            </details>
            {error ? <Alert variant="error" layout="inline"><AlertIcon><AlertTriangle /></AlertIcon><AlertTitle as="div">Grid bermasalah</AlertTitle><AlertDescription>{error}</AlertDescription></Alert> : null}
          </section>
          <section className="border-t border-border p-4 sm:p-6" aria-label="Unduh dan simpan">
            <Card frame={false} className="mx-auto w-full max-w-4xl" render={<div />}>
              {librarySaveState === "saving" ? <p className="px-3 pt-3 text-sm text-foreground-muted" role="status">Menyimpan hasil ke Library…</p> : null}
              {librarySaveState === "saved" ? <p className="flex items-center gap-2 px-3 pt-3 text-sm text-success-intense" role="status"><CircleCheck className="size-4" />Tersimpan di Library.</p> : null}
              {librarySaveState === "error" ? <div className="flex flex-wrap items-center gap-2 px-3 pt-3 text-sm text-error-intense" role="alert"><span>{libraryError}</span><Button type="button" variant="ghost" size="md" onClick={saveToLibrary}>Coba lagi</Button></div> : null}
              <CardFooter className="grid gap-3 p-3 sm:p-4">
                {outputUrl ? (
                  <a className={`${buttonVariants({ variant: "primary", size: "lg" })} w-full justify-center`} download={downloadName()} href={outputUrl}><FileDownload data-icon="start" />Unduh grid</a>
                ) : (
                  <Button type="button" variant="primary" size="lg" disabled className="w-full justify-center"><FileDownload data-icon="start" />Unduh grid</Button>
                )}
                <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-1">
                  <Button type="button" variant="secondary" size="lg" disabled={!output} onClick={upscaleGrid} className="w-full justify-center"><Sparkles data-icon="start" />Upscale hasil</Button>
                  <Button type="button" variant="outline" size="lg" disabled={!output || librarySaveState === "saving" || librarySaveState === "saved"} onClick={saveToLibrary} className="w-full justify-center"><CircleCheck data-icon="start" />{librarySaveState === "saved" ? "Tersimpan" : "Simpan di Library"}</Button>
                  <Button type="button" variant="ghost" size="lg" onClick={clearFile} className="w-full justify-center"><Refresh data-icon="start" />Foto baru</Button>
                </div>
              </CardFooter>
            </Card>
          </section>
          </div>
          </div>
        </>
      )}
    </>
  );
}
