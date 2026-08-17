"use client";

import { Alert, AlertDescription, AlertIcon, AlertTitle } from "@appica/ui-react/alert";
import { Badge } from "@appica/ui-react/badge";
import { Button, buttonVariants } from "@appica/ui-react/button";
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from "@appica/ui-react/card";
import { Input } from "@appica/ui-react/input";
import { NumberField } from "@appica/ui-react/number-field";
import {
  AlertTriangle,
  ArrowRight,
  CircleCheck,
  CloudUpload,
  FileDownload,
  FileUpload,
  Grid3x3,
  LayoutColumns,
  Refresh,
  ScanGrid,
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
type GridPreset = {
  id: string;
  label: string;
  detail: string;
  mode: GridMode;
  paper: Paper;
  rows: number;
  columns: number;
  cellMm?: CellSize;
};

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
const DEFAULT_MARGIN = 10;
const DEFAULT_GAP = 3;

const PRESETS: GridPreset[] = [
  { id: "copy-2-columns", label: "2 × 1", detail: "Salin foto", mode: "copy", paper: "source", rows: 1, columns: 2 },
  { id: "copy-3-columns", label: "3 × 1", detail: "Salin foto", mode: "copy", paper: "source", rows: 1, columns: 3 },
  { id: "copy-2-rows", label: "1 × 2", detail: "Salin foto", mode: "copy", paper: "source", rows: 2, columns: 1 },
  { id: "copy-3-rows", label: "1 × 3", detail: "Salin foto", mode: "copy", paper: "source", rows: 3, columns: 1 },
  { id: "copy-2x2", label: "2 × 2", detail: "Salin foto", mode: "copy", paper: "source", rows: 2, columns: 2 },
  { id: "copy-3x3", label: "3 × 3", detail: "Salin foto", mode: "copy", paper: "source", rows: 3, columns: 3 },
  { id: "split-2-vertical", label: "2 × 1", detail: "Bagi kiri-kanan", mode: "split", paper: "source", rows: 1, columns: 2 },
  { id: "split-2-horizontal", label: "1 × 2", detail: "Bagi atas-bawah", mode: "split", paper: "source", rows: 2, columns: 1 },
  { id: "split-3-vertical", label: "3 × 1", detail: "Bagi kiri-kanan", mode: "split", paper: "source", rows: 1, columns: 3 },
  { id: "split-3-horizontal", label: "1 × 3", detail: "Bagi atas-bawah", mode: "split", paper: "source", rows: 3, columns: 1 },
  { id: "id-2x3", label: "2 × 3 cm", detail: "ID card · A4", mode: "copy", paper: "a4", rows: 1, columns: 1, cellMm: { width: 20, height: 30 } },
  { id: "id-3x4", label: "3 × 4 cm", detail: "ID card · A4", mode: "copy", paper: "a4", rows: 1, columns: 1, cellMm: { width: 30, height: 40 } },
  { id: "id-4x6", label: "4 × 6 cm", detail: "Foto · A4", mode: "copy", paper: "a4", rows: 1, columns: 1, cellMm: { width: 40, height: 60 } },
];

const PRESET_GROUPS = [
  { label: "Salin foto", icon: Grid3x3, ids: ["copy-2-columns", "copy-3-columns", "copy-2-rows", "copy-3-rows", "copy-2x2", "copy-3x3"] },
  { label: "Bagi foto", icon: LayoutColumns, ids: ["split-2-vertical", "split-2-horizontal", "split-3-vertical", "split-3-horizontal"] },
  { label: "Siap cetak", icon: ScanGrid, ids: ["id-2x3", "id-3x4", "id-4x6"] },
] as const;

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

function getPreset(id: string) {
  return PRESETS.find((preset) => preset.id === id);
}

function buildLayout(sourceWidth: number, sourceHeight: number, options: {
  mode: GridMode;
  paper: Paper;
  orientation: Orientation;
  rows: number;
  columns: number;
  marginMm: number;
  gapMm: number;
  cellMm: CellSize | null;
}) : GridLayout {
  const margin = mmToPx(Math.max(0, options.marginMm));
  const gap = mmToPx(Math.max(0, options.gapMm));
  const cells: GridCell[] = [];
  let canvasWidth: number;
  let canvasHeight: number;
  let cellWidth: number;
  let cellHeight: number;
  let startX = margin;
  let startY = margin;

  if (options.paper === "a4") {
    const baseWidth = mmToPx(A4.width);
    const baseHeight = mmToPx(A4.height);
    canvasWidth = options.orientation === "portrait" ? baseWidth : baseHeight;
    canvasHeight = options.orientation === "portrait" ? baseHeight : baseWidth;

    if (options.cellMm) {
      cellWidth = mmToPx(options.cellMm.width);
      cellHeight = mmToPx(options.cellMm.height);
      const availableWidth = canvasWidth - margin * 2;
      const availableHeight = canvasHeight - margin * 2;
      const columns = Math.max(1, Math.floor((availableWidth + gap) / (cellWidth + gap)));
      const rows = Math.max(1, Math.floor((availableHeight + gap) / (cellHeight + gap)));
      startX = Math.max(margin, Math.round((canvasWidth - (columns * cellWidth + (columns - 1) * gap)) / 2));
      startY = Math.max(margin, Math.round((canvasHeight - (rows * cellHeight + (rows - 1) * gap)) / 2));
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

    cellWidth = (canvasWidth - margin * 2 - (options.columns - 1) * gap) / options.columns;
    cellHeight = (canvasHeight - margin * 2 - (options.rows - 1) * gap) / options.rows;
  } else {
    const sourceCellWidth = options.mode === "split" ? sourceWidth / options.columns : sourceWidth;
    const sourceCellHeight = options.mode === "split" ? sourceHeight / options.rows : sourceHeight;
    cellWidth = sourceCellWidth;
    cellHeight = sourceCellHeight;
    canvasWidth = margin * 2 + options.columns * cellWidth + (options.columns - 1) * gap;
    canvasHeight = margin * 2 + options.rows * cellHeight + (options.rows - 1) * gap;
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
  marginMm: number;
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
  return <div className="grid gap-1"><ControlLabel>Jarak (mm)</ControlLabel><NumberField value={value} min={0} max={20} size="sm" onValueChange={onValueChange} /></div>;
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
            <Button key={option.value} type="button" variant={selected ? "primary" : "outline"} size="sm" className={`h-auto min-h-9 justify-center px-2 text-center focus-visible:ring-2 focus-visible:ring-foreground-intense ${selected ? "border-primary bg-primary text-primary-foreground hover:border-primary hover:bg-primary hover:text-primary-foreground" : "border-border-strong bg-background text-foreground-intense hover:border-border-strong hover:bg-background-subtle hover:text-foreground-intense"}`} aria-pressed={selected} onClick={() => onValueChange(option.value)}>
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

function CustomGridSettings({
  rows,
  columns,
  mode,
  paper,
  orientation,
  marginMm,
  fit,
  onRowsChange,
  onColumnsChange,
  onModeChange,
  onPaperChange,
  onOrientationChange,
  onMarginChange,
  onFitChange,
}: {
  rows: number;
  columns: number;
  mode: GridMode;
  paper: Paper;
  orientation: Orientation;
  marginMm: number;
  fit: FitMode;
  onRowsChange: (value: number | null) => void;
  onColumnsChange: (value: number | null) => void;
  onModeChange: (value: GridMode) => void;
  onPaperChange: (value: Paper) => void;
  onOrientationChange: (value: Orientation) => void;
  onMarginChange: (value: number | null) => void;
  onFitChange: (value: FitMode) => void;
}) {
  return (
    <div className="grid gap-4 rounded-2xl border border-border bg-background-subtle p-4 sm:p-5">
      <div className="grid gap-1"><h4 className="font-semibold text-foreground-intense">Pengaturan grid</h4><p className="text-sm text-foreground-muted">Atur susunan tanpa membuka menu dropdown.</p></div>
      <ChoiceButtons
        label="Cara mengisi"
        value={mode}
        options={[{ value: "copy", label: "Salin foto", detail: "Foto sama di setiap sel" }, { value: "split", label: "Potong foto", detail: "Bagian berbeda per sel" }]}
        onValueChange={(value) => onModeChange(value as GridMode)}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1"><ControlLabel>Jumlah baris</ControlLabel><NumberField value={rows} min={1} max={12} size="sm" onValueChange={onRowsChange} inputProps={{ "aria-label": "Jumlah baris" }} /></div>
        <div className="grid gap-1"><ControlLabel>Jumlah kolom</ControlLabel><NumberField value={columns} min={1} max={12} size="sm" onValueChange={onColumnsChange} inputProps={{ "aria-label": "Jumlah kolom" }} /></div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <ChoiceButtons label="Media hasil" value={paper} options={[{ value: "source", label: "Mengikuti foto" }, { value: "a4", label: "A4 siap cetak" }]} onValueChange={(value) => onPaperChange(value as Paper)} />
        <ChoiceButtons label="Isi sel" value={fit} options={[{ value: "cover", label: "Isi penuh" }, { value: "contain", label: "Tampilkan utuh" }]} onValueChange={(value) => onFitChange(value as FitMode)} />
      </div>
      {paper === "a4" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <ChoiceButtons label="Orientasi" value={orientation} options={[{ value: "portrait", label: "Portrait" }, { value: "landscape", label: "Landscape" }]} onValueChange={(value) => onOrientationChange(value as Orientation)} />
          <div className="grid gap-1"><ControlLabel>Margin (mm)</ControlLabel><NumberField value={marginMm} min={0} max={30} size="sm" onValueChange={onMarginChange} /></div>
        </div>
      ) : null}
    </div>
  );
}

function StepHeading({ number, title, description }: { number: string; title: string; description: string }) {
  return (
    <div className="flex items-start gap-3">
      <Badge variant="primary" size="sm" className="mt-0.5">{number}</Badge>
      <div className="grid gap-1">
        <h3 className="text-lg font-semibold tracking-tight text-foreground-intense">{title}</h3>
        <p className="text-sm text-foreground-muted">{description}</p>
      </div>
    </div>
  );
}

function LayoutPreview({ rows, columns, mode, paper }: Pick<GridPreset, "rows" | "columns" | "mode" | "paper">) {
  const previewRows = paper === "a4" ? 4 : Math.min(rows, 4);
  const previewColumns = paper === "a4" ? 5 : Math.min(columns, 4);
  return (
    <span
      aria-hidden="true"
      className="grid aspect-[4/3] w-full gap-0.5 rounded-md border border-border bg-background-subtle p-1"
      style={{ gridTemplateColumns: `repeat(${previewColumns}, minmax(0, 1fr))` }}
    >
      {Array.from({ length: previewRows * previewColumns }, (_, index) => (
        <span key={index} className={`rounded-[2px] border ${mode === "split" ? "border-primary/40 bg-primary-subtle" : "border-border bg-background"}`} />
      ))}
    </span>
  );
}

export function GridStudio({ onUpscale }: { onUpscale: (file: File) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [presetId, setPresetId] = useState("");
  const [isEditingSelection, setIsEditingSelection] = useState(false);
  const [selectionConfirmed, setSelectionConfirmed] = useState(false);
  const [mode, setMode] = useState<GridMode>("copy");
  const [paper, setPaper] = useState<Paper>("source");
  const [orientation, setOrientation] = useState<Orientation>("portrait");
  const [rows, setRows] = useState(2);
  const [columns, setColumns] = useState(2);
  const [marginMm, setMarginMm] = useState(DEFAULT_MARGIN);
  const [gapMm, setGapMm] = useState(DEFAULT_GAP);
  const [cellMm, setCellMm] = useState<CellSize | null>(null);
  const [fit, setFit] = useState<FitMode>("contain");
  const [format, setFormat] = useState<OutputFormat>("jpg");
  const [isDragging, setIsDragging] = useState(false);
  const [renderStatus, setRenderStatus] = useState<RenderStatus>("idle");
  const [error, setError] = useState("");
  const [output, setOutput] = useState<Blob | null>(null);
  const [librarySaveState, setLibrarySaveState] = useState<LibrarySaveState>("idle");
  const [libraryError, setLibraryError] = useState("");
  const [renderInfo, setRenderInfo] = useState<{ width: number; height: number; count: number; scale: number } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const renderVersion = useRef(0);
  const helpId = useId();
  const sourceUrl = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  const outputUrl = useMemo(() => (output ? URL.createObjectURL(output) : null), [output]);
  const selectedPreset = getPreset(presetId);
  const hasSelection = Boolean(presetId);
  const showPresetPicker = !hasSelection || isEditingSelection;
  const showSelectionConfirmation = hasSelection && !selectionConfirmed && !isEditingSelection;
  const selectedLabel = presetId === "custom" ? "Custom grid" : selectedPreset?.label ?? "";
  const selectedDetail = presetId === "custom"
    ? `${rows} × ${columns} · ${mode === "copy" ? "Salin foto" : "Potong foto"}`
    : selectedPreset?.detail ?? "";
  const selectedRows = selectedPreset?.rows ?? rows;
  const selectedColumns = selectedPreset?.columns ?? columns;
  const selectedMode = selectedPreset?.mode ?? mode;
  const selectedPaper = selectedPreset?.paper ?? paper;
  const previewDimensions = renderInfo ? {
    width: Math.max(1, Math.round(renderInfo.width * renderInfo.scale)),
    height: Math.max(1, Math.round(renderInfo.height * renderInfo.scale)),
  } : null;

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
    renderGrid(sourceUrl, { mode, paper, orientation, rows, columns, marginMm, gapMm, cellMm, fit, format })
      .then((result) => {
        if (!active || version !== renderVersion.current) return;
        setOutput(result.blob);
        setRenderInfo({ width: result.layout.width, height: result.layout.height, count: result.layout.cells.length, scale: result.scale });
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
  }, [sourceUrl, mode, paper, orientation, rows, columns, marginMm, gapMm, cellMm, fit, format]);

  const markCustom = useCallback(() => {
    setPresetId("custom");
    setCellMm(null);
  }, []);

  const updateRows = useCallback((value: number | null) => {
    markCustom();
    setRows(clampInt(value, 1, 12));
  }, [markCustom]);

  const updateColumns = useCallback((value: number | null) => {
    markCustom();
    setColumns(clampInt(value, 1, 12));
  }, [markCustom]);

  const applyPreset = useCallback((id: string) => {
    const preset = getPreset(id);
    if (!preset) return;
    setPresetId(id);
    setMode(preset.mode);
    setPaper(preset.paper);
    setRows(preset.rows);
    setColumns(preset.columns);
    setCellMm(preset.cellMm ?? null);
    setFit(preset.cellMm ? "cover" : preset.mode === "split" ? "cover" : "contain");
    setOrientation("portrait");
    setIsEditingSelection(false);
    setSelectionConfirmed(false);
    setError("");
  }, []);

  const selectCustom = useCallback(() => {
    setPresetId("custom");
    setMode("copy");
    setPaper("source");
    setRows(2);
    setColumns(2);
    setCellMm(null);
    setFit("contain");
    setIsEditingSelection(false);
    setSelectionConfirmed(false);
    setError("");
  }, []);

  const editSelection = useCallback(() => {
    setIsEditingSelection(true);
    setSelectionConfirmed(false);
    setError("");
  }, []);

  const confirmSelection = useCallback(() => {
    if (!hasSelection) return;
    setIsEditingSelection(false);
    setSelectionConfirmed(true);
    setError("");
  }, [hasSelection]);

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
    setLibrarySaveState("idle");
    setLibraryError("");
  }, []);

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
    setLibrarySaveState("idle");
    setLibraryError("");
    setError("");
    if (inputRef.current) inputRef.current.value = "";
  }

  function downloadName() {
    return `${fileStem(file?.name)}-${presetId === "custom" ? "custom-grid" : presetId}-grid.${format}`;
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
      formData.set("model", `Grid · ${selectedLabel}`);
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
              <h2 id="grid-title" className="text-xl font-semibold tracking-tight text-foreground-intense sm:text-2xl">Grid foto</h2>
              <Badge variant="primary" size="sm">Percetakan</Badge>
            </div>
            <p className="text-sm text-foreground-muted">Pilih susunan, masukkan foto, lalu unduh hasilnya.</p>
          </div>
          <Badge variant={selectionConfirmed && file && renderStatus === "ready" ? "success" : "outline"} size="sm">{!selectionConfirmed ? "Langkah 1 dari 3" : file ? (renderStatus === "rendering" ? "Membuat preview" : "Foto siap") : "Langkah 2 dari 3"}</Badge>
        </div>
      </section>

      {(!selectionConfirmed || isEditingSelection) ? (
      <section className="grid gap-5 border-t border-border p-4 sm:gap-6 sm:p-6" aria-labelledby="grid-presets-title">
        {showPresetPicker ? (
          <>
            <StepHeading number="1" title="Pilih susunan" description="Pilih hasil yang ingin dibuat. Anda bisa mengatur sendiri lewat Custom grid." />
            <div id="grid-presets-title" className="grid gap-4">
              {PRESET_GROUPS.map((group) => {
                const GroupIcon = group.icon;
                return (
                  <div key={group.label} className="grid gap-2">
                    <div className="flex items-center gap-2 text-sm font-medium text-foreground-intense"><GroupIcon className="size-4 text-primary" />{group.label}</div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                      {group.ids.map((id) => {
                        const preset = getPreset(id);
                        if (!preset) return null;
                        const selected = presetId === preset.id;
                        return (
                          <Card
                            key={preset.id}
                            frame={false}
                            render={<button type="button" />}
                            className={`text-left transition-[transform,box-shadow] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${selected ? "ring-2 ring-primary" : "hover:-translate-y-0.5"}`}
                            contentProps={{ className: `relative grid gap-2 p-3 ${selected ? "bg-primary-subtle" : "hover:bg-background-subtle"}` }}
                            onClick={() => applyPreset(preset.id)}
                            aria-pressed={selected}
                          >
                            <LayoutPreview rows={preset.rows} columns={preset.columns} mode={preset.mode} paper={preset.paper} />
                            <span className="flex items-start justify-between gap-2">
                              <span className="grid gap-1">
                                <span className="text-sm font-semibold text-foreground-intense">{preset.label}</span>
                                <span className="text-xs text-foreground-muted">{preset.detail}</span>
                              </span>
                              {selected ? <CircleCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-label="Dipilih" /> : null}
                            </span>
                          </Card>
                        );
                      })}
                      {group.label === "Salin foto" ? (
                        <Card
                          frame={false}
                          render={<button type="button" />}
                          className={`text-left transition-[transform,box-shadow] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${presetId === "custom" ? "ring-2 ring-primary" : "hover:-translate-y-0.5"}`}
                          contentProps={{ className: `relative grid gap-2 p-3 ${presetId === "custom" ? "bg-primary-subtle" : "hover:bg-background-subtle"}` }}
                          onClick={selectCustom}
                          aria-pressed={presetId === "custom"}
                        >
                          <LayoutPreview rows={2} columns={2} mode="copy" paper="source" />
                          <span className="flex items-start justify-between gap-2"><span className="grid gap-1"><span className="text-sm font-semibold text-foreground-intense">Custom grid</span><span className="text-xs text-foreground-muted">Atur sendiri</span></span>{presetId === "custom" ? <CircleCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-label="Dipilih" /> : null}</span>
                        </Card>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <StepHeading number="1" title="Susunan dipilih" description="Periksa pilihan ini, lalu lanjutkan ke upload foto." />
              <Button type="button" variant="secondary" size="sm" onClick={editSelection}>Ubah susunan</Button>
            </div>
            <Card frame={false} className="overflow-hidden" render={<div />}>
              <div className="grid gap-4 p-4 sm:grid-cols-[12rem_1fr] sm:items-center sm:p-5">
                <LayoutPreview rows={selectedRows} columns={selectedColumns} mode={selectedMode} paper={selectedPaper} />
                <div className="grid gap-2">
                  <Badge variant="success" size="sm" className="w-fit">Siap dilanjutkan</Badge>
                  <div className="grid gap-1"><h4 className="font-semibold text-foreground-intense">{selectedLabel}</h4><p className="text-sm text-foreground-muted">{selectedDetail}</p></div>
                  <p className="text-sm text-foreground-muted">Foto bisa ditambahkan pada langkah berikutnya.</p>
                </div>
              </div>
            </Card>
          </>
        )}

        {presetId === "custom" ? (
          <CustomGridSettings
            rows={rows}
            columns={columns}
            mode={mode}
            paper={paper}
            orientation={orientation}
            marginMm={marginMm}
            fit={fit}
            onRowsChange={updateRows}
            onColumnsChange={updateColumns}
            onModeChange={(value) => { markCustom(); setMode(value); if (value === "split") setPaper("source"); }}
            onPaperChange={(value) => { markCustom(); setPaper(value); }}
            onOrientationChange={setOrientation}
            onMarginChange={(value) => setMarginMm(clampInt(value, 0, 30))}
            onFitChange={(value) => { markCustom(); setFit(value); }}
          />
        ) : null}

        {hasSelection && presetId !== "custom" && paper === "a4" ? (
          <div className="grid gap-3 rounded-2xl border border-border bg-background-subtle p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end sm:p-5">
            <div className="sm:col-span-3"><h4 className="font-semibold text-foreground-intense">Opsi cetak</h4><p className="text-sm text-foreground-muted">Pengaturan tambahan untuk lembar A4.</p></div>
            <ChoiceButtons label="Orientasi" value={orientation} options={[{ value: "portrait", label: "Portrait" }, { value: "landscape", label: "Landscape" }]} onValueChange={(value) => setOrientation(value as Orientation)} />
            <div className="grid gap-1"><ControlLabel>Margin (mm)</ControlLabel><NumberField value={marginMm} min={0} max={30} size="sm" onValueChange={(value) => setMarginMm(clampInt(value, 0, 30))} /></div>
            <Badge variant="soft" size="sm" className="w-fit">A4 siap cetak</Badge>
          </div>
        ) : null}
        {hasSelection ? (
          <div className="grid gap-3 rounded-2xl border border-border bg-background-subtle p-4 sm:grid-cols-[minmax(0,1fr)_12rem] sm:items-end sm:p-5">
            <div className="grid gap-1"><h4 className="font-semibold text-foreground-intense">Jarak antar foto</h4><p className="text-sm text-foreground-muted">Atur ruang di antara setiap sel. Preview dan file unduhan akan mengikuti nilai ini.</p></div>
            <GapControl value={gapMm} onValueChange={(value) => setGapMm(clampInt(value, 0, 20))} />
          </div>
        ) : null}
      </section>
      ) : null}

      {showSelectionConfirmation ? (
        <>
          <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgb(15_23_42_/_0.08)] backdrop-blur sm:static sm:border-t sm:bg-transparent sm:p-6 sm:pb-6 sm:shadow-none sm:backdrop-blur-none">
            <div className="mx-auto flex max-w-4xl items-center justify-between gap-3">
              <div className="hidden min-w-0 gap-0.5 sm:grid"><span className="text-sm font-medium text-foreground-intense">{selectedLabel}</span><span className="truncate text-xs text-foreground-muted">{selectedDetail}</span></div>
              <Button type="button" variant="primary" size="md" className="w-full sm:ml-auto sm:w-auto" onClick={confirmSelection}><span>Lanjutkan</span><ArrowRight data-icon="end" /></Button>
            </div>
          </div>
          <div className="h-24 sm:hidden" aria-hidden="true" />
        </>
      ) : null}

      {selectionConfirmed && hasSelection ? (
        <section className="grid gap-4 border-t border-border p-4 sm:gap-5 sm:p-6" aria-labelledby="grid-upload-title">
          <Input ref={inputRef} className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" aria-describedby={helpId} onChange={selectFile} />
          {file ? (
            <div className="flex flex-col gap-4 rounded-2xl border border-border bg-background-subtle p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
              <div className="flex min-w-0 items-center gap-3">
                <div className="relative size-14 shrink-0 overflow-hidden rounded-xl border border-border bg-background sm:size-16">
                  {sourceUrl ? <Image src={sourceUrl} alt="Thumbnail foto terpilih" fill unoptimized sizes="64px" className="object-cover" /> : null}
                </div>
                <div className="grid min-w-0 gap-1"><Badge variant="success" size="sm" className="w-fit">Foto siap</Badge><p className="truncate font-medium text-foreground-intense">{file.name}</p><p className="text-xs text-foreground-muted">{formatBytes(file.size)}</p></div>
              </div>
              <div className="grid gap-2 sm:flex sm:shrink-0">
                <Button type="button" variant="primary" size="sm" onClick={() => inputRef.current?.click()}><FileUpload data-icon="start" />Ubah foto</Button>
                <Button type="button" variant="secondary" size="sm" onClick={editSelection}>Ubah susunan</Button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <StepHeading number="2" title="Masukkan foto" description={`Pilih foto untuk ${selectedLabel}${presetId === "custom" ? ` (${rows} × ${columns})` : ""}.`} />
                <Button type="button" variant="secondary" size="sm" onClick={editSelection}>Ubah susunan</Button>
              </div>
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
                <Button type="button" variant="primary" size="sm" onClick={() => inputRef.current?.click()}><FileUpload data-icon="start" />Pilih file</Button>
              </div>
              <p id={helpId} className="text-xs text-foreground-muted">JPG, PNG, atau WebP · Maks. 30 MB</p>
            </>
          )}
          {error ? <Alert variant="error" layout="inline"><AlertIcon><AlertTriangle /></AlertIcon><AlertTitle as="div">Grid bermasalah</AlertTitle><AlertDescription>{error}</AlertDescription></Alert> : null}
          <div className="grid gap-3 rounded-2xl border border-border bg-background-subtle p-4 sm:grid-cols-[minmax(0,1fr)_12rem] sm:items-end sm:p-5">
            <div className="grid gap-1"><h4 className="font-semibold text-foreground-intense">Jarak antar foto</h4><p className="text-sm text-foreground-muted">Atur ruang di antara setiap sel. Preview dan file unduhan akan mengikuti nilai ini.</p></div>
            <GapControl value={gapMm} onValueChange={(value) => setGapMm(clampInt(value, 0, 20))} />
          </div>
          {presetId === "custom" ? (
            <CustomGridSettings
              rows={rows}
              columns={columns}
              mode={mode}
              paper={paper}
              orientation={orientation}
              marginMm={marginMm}
              fit={fit}
              onRowsChange={updateRows}
              onColumnsChange={updateColumns}
              onModeChange={(value) => { markCustom(); setMode(value); if (value === "split") setPaper("source"); }}
              onPaperChange={(value) => { markCustom(); setPaper(value); }}
              onOrientationChange={setOrientation}
              onMarginChange={(value) => setMarginMm(clampInt(value, 0, 30))}
              onFitChange={(value) => { markCustom(); setFit(value); }}
            />
          ) : null}
          {paper === "a4" && presetId !== "custom" ? (
            <div className="grid gap-3 rounded-2xl border border-border bg-background-subtle p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end sm:p-5">
              <div className="sm:col-span-3"><h4 className="font-semibold text-foreground-intense">Opsi cetak</h4><p className="text-sm text-foreground-muted">Pengaturan tambahan untuk lembar A4.</p></div>
              <ChoiceButtons label="Orientasi" value={orientation} options={[{ value: "portrait", label: "Portrait" }, { value: "landscape", label: "Landscape" }]} onValueChange={(value) => setOrientation(value as Orientation)} />
              <div className="grid gap-1"><ControlLabel>Margin (mm)</ControlLabel><NumberField value={marginMm} min={0} max={30} size="sm" onValueChange={(value) => setMarginMm(clampInt(value, 0, 30))} /></div>
              <Badge variant="soft" size="sm" className="w-fit">A4 siap cetak</Badge>
            </div>
          ) : null}
        </section>
      ) : null}

      {selectionConfirmed && hasSelection && file ? (
        <section className="grid gap-4 border-t border-border p-4 sm:gap-5 sm:p-6" aria-labelledby="grid-preview-title">
          <StepHeading number="3" title="Periksa dan pilih aksi" description="Pastikan susunannya sudah sesuai, lalu pilih tindakan berikutnya." />
          <Card frame={false} inset={false} className="mx-auto w-full max-w-4xl rounded-none" contentProps={{ className: "rounded-none border-0 p-0" }} render={<div />}>
            <div className={`relative w-full bg-background-subtle ${previewDimensions ? "" : "aspect-[4/3]"}`}>
              {outputUrl && previewDimensions ? <Image src={outputUrl} alt="Preview hasil grid" width={previewDimensions.width} height={previewDimensions.height} unoptimized className="block h-auto w-full" /> : sourceUrl ? <Image src={sourceUrl} alt="Foto yang dipilih" fill unoptimized sizes="(max-width: 1024px) 94vw, 800px" className="object-contain opacity-40" /> : <div className="grid h-full place-items-center p-8 text-center"><div className="grid justify-items-center gap-2"><Grid3x3 className="size-10 text-foreground-muted" /><p id="grid-preview-title" className="font-medium text-foreground-intense">Preview akan muncul di sini</p><p className="text-sm text-foreground-muted">Pilih susunan dan upload foto untuk melihat hasilnya.</p></div></div>}
              {renderStatus === "rendering" ? <Badge variant="primary" size="sm" className="absolute left-3 top-3">Membuat preview…</Badge> : null}
            </div>
          </Card>

          <Card frame={false} className="mx-auto w-full max-w-4xl" render={<div />}>
            <CardHeader className="gap-2 p-3 sm:p-4"><CardTitle className="text-base" render={<h4 />}>{renderStatus === "ready" ? "Grid siap diunduh" : "Preview grid"}</CardTitle><CardDescription>{renderInfo ? `${renderInfo.count} sel · ${renderInfo.width} × ${renderInfo.height} px${renderInfo.scale < 1 ? " · preview diperkecil agar ringan" : ""}` : "Belum ada hasil grid."}</CardDescription></CardHeader>
            {hasSelection ? <div className="grid gap-3 border-t border-border p-3 sm:grid-cols-[minmax(0,1fr)_18rem] sm:items-end sm:p-4"><div className="grid gap-0.5"><span className="text-sm font-medium text-foreground-intense">Simpan sebagai</span><span className="text-xs text-foreground-muted">JPG lebih kecil, PNG lebih tajam.</span></div><ChoiceButtons label="Format file" value={format} options={[{ value: "jpg", label: "JPG" }, { value: "png", label: "PNG" }]} onValueChange={(value) => { if (value === "jpg" || value === "png") setFormat(value); }} /></div> : null}
          </Card>

          <Card frame={false} className="mx-auto w-full max-w-4xl" render={<div />}>
            {librarySaveState === "saving" ? <p className="px-3 pt-3 text-sm text-foreground-muted" role="status">Menyimpan hasil ke Library…</p> : null}
            {librarySaveState === "saved" ? <p className="flex items-center gap-2 px-3 pt-3 text-sm text-success-intense" role="status"><CircleCheck className="size-4" />Tersimpan di Library.</p> : null}
            {librarySaveState === "error" ? <div className="flex flex-wrap items-center gap-2 px-3 pt-3 text-sm text-error-intense" role="alert"><span>{libraryError}</span><Button type="button" variant="ghost" size="sm" onClick={saveToLibrary}>Coba lagi</Button></div> : null}
            <CardFooter className="grid gap-2 p-3 sm:grid-cols-2 sm:p-4 lg:grid-cols-4">
              {outputUrl ? <a className={`${buttonVariants({ variant: "primary", size: "md" })} w-full justify-center`} download={downloadName()} href={outputUrl}><FileDownload data-icon="start" />Unduh grid</a> : <Button type="button" variant="primary" size="md" disabled className="w-full justify-center"><FileDownload data-icon="start" />Unduh grid</Button>}
              <Button type="button" variant="secondary" size="md" disabled={!output} onClick={upscaleGrid} className="w-full justify-center"><Sparkles data-icon="start" />Upscale hasil</Button>
              <Button type="button" variant="outline" size="md" disabled={!output || librarySaveState === "saving" || librarySaveState === "saved"} onClick={saveToLibrary} className="w-full justify-center"><CircleCheck data-icon="start" />{librarySaveState === "saved" ? "Tersimpan" : "Simpan di Library"}</Button>
              <Button type="button" variant="ghost" size="md" onClick={clearFile} className="w-full justify-center"><Refresh data-icon="start" />Foto baru</Button>
            </CardFooter>
          </Card>
        </section>
      ) : null}
    </>
  );
}
