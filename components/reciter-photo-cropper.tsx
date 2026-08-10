"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, X } from "lucide-react";

/** CSS px of the on-screen crop circle. */
const VIEWPORT_SIZE = 288;
/** Stored square size — headroom over the largest on-screen avatar (44 * 4 = 176 @ 4x). */
const OUTPUT_SIZE = 512;
const MAX_ZOOM_MULTIPLIER = 3;

type Metrics = { naturalWidth: number; naturalHeight: number };
type Offset = { x: number; y: number };

/** Keeps the image from ever showing empty space inside the viewport. */
function clampOffset(offset: number, contentSize: number, viewportSize: number) {
  const min = viewportSize - contentSize;
  return Math.min(0, Math.max(min, offset));
}

/**
 * Drag-to-pan, slider-to-zoom crop, baked into a square JPEG before upload.
 *
 * Uses Pointer Events (unifies mouse and touch) plus a zoom slider rather than
 * a pinch gesture — this codebase has a documented history of subtle
 * multi-touch timing bugs, and a slider sidesteps that class of bug entirely
 * while staying just as usable one-handed.
 */
export default function ReciterPhotoCropper({
  file,
  onCancel,
  onConfirm,
}: {
  file: File;
  onCancel: () => void;
  onConfirm: (blob: Blob) => void;
}) {
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState<Offset>({ x: 0, y: 0 });
  const [busy, setBusy] = useState(false);

  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  useEffect(() => {
    // Assigned imperatively rather than through state/props: the object URL
    // is an external resource whose lifetime must match this exact effect
    // invocation, so Strict Mode's dev-only mount->cleanup->mount replay
    // can't revoke a URL a *different* invocation's cleanup owns.
    const url = URL.createObjectURL(file);
    if (imgRef.current) imgRef.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    document.addEventListener("keydown", onKey);

    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [onCancel]);

  const baseScale = metrics
    ? VIEWPORT_SIZE / Math.min(metrics.naturalWidth, metrics.naturalHeight)
    : 1;

  function onImageLoad() {
    const img = imgRef.current;
    if (!img) return;

    const next = { naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight };
    const initialScale = VIEWPORT_SIZE / Math.min(next.naturalWidth, next.naturalHeight);

    setMetrics(next);
    setScale(initialScale);
    setOffset({
      x: (VIEWPORT_SIZE - next.naturalWidth * initialScale) / 2,
      y: (VIEWPORT_SIZE - next.naturalHeight * initialScale) / 2,
    });
  }

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (!metrics) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: offset.x,
      originY: offset.y,
    };
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId || !metrics) return;

    const contentWidth = metrics.naturalWidth * scale;
    const contentHeight = metrics.naturalHeight * scale;
    setOffset({
      x: clampOffset(drag.originX + (e.clientX - drag.startX), contentWidth, VIEWPORT_SIZE),
      y: clampOffset(drag.originY + (e.clientY - drag.startY), contentHeight, VIEWPORT_SIZE),
    });
  }

  function onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (dragRef.current?.pointerId === e.pointerId) dragRef.current = null;
  }

  /** Re-anchors on the point currently at the viewport's center, so zooming doesn't jump the image toward a corner. */
  function onZoomChange(e: React.ChangeEvent<HTMLInputElement>) {
    if (!metrics) return;
    const nextScale = Number(e.target.value);
    const centerX = (VIEWPORT_SIZE / 2 - offset.x) / scale;
    const centerY = (VIEWPORT_SIZE / 2 - offset.y) / scale;

    setScale(nextScale);
    setOffset({
      x: clampOffset(
        VIEWPORT_SIZE / 2 - centerX * nextScale,
        metrics.naturalWidth * nextScale,
        VIEWPORT_SIZE,
      ),
      y: clampOffset(
        VIEWPORT_SIZE / 2 - centerY * nextScale,
        metrics.naturalHeight * nextScale,
        VIEWPORT_SIZE,
      ),
    });
  }

  function onSave() {
    const img = imgRef.current;
    if (!metrics || !img || busy) return;
    setBusy(true);

    const canvas = document.createElement("canvas");
    canvas.width = OUTPUT_SIZE;
    canvas.height = OUTPUT_SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      setBusy(false);
      return;
    }

    const sSize = VIEWPORT_SIZE / scale;
    ctx.drawImage(img, -offset.x / scale, -offset.y / scale, sSize, sSize, 0, 0, OUTPUT_SIZE, OUTPUT_SIZE);

    canvas.toBlob(
      (blob) => {
        setBusy(false);
        if (blob) onConfirm(blob);
      },
      "image/jpeg",
      0.9,
    );
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/60 p-0 backdrop-blur-sm sm:items-center sm:p-6"
      onClick={onCancel}
      role="presentation"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Crop photo"
        className="w-full max-w-md rounded-t-2xl border border-border bg-surface p-5 pb-safe sm:rounded-2xl"
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Crop photo</h2>
          <button
            onClick={onCancel}
            aria-label="Cancel"
            className="rounded-full p-1.5 text-muted transition hover:text-text"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex flex-col items-center gap-4">
          <div
            className="relative touch-none overflow-hidden rounded-full border border-border bg-surface-2"
            style={{ width: VIEWPORT_SIZE, height: VIEWPORT_SIZE }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              ref={imgRef}
              alt=""
              draggable={false}
              onLoad={onImageLoad}
              className="pointer-events-none absolute left-0 top-0 origin-top-left select-none"
              style={
                metrics
                  ? {
                      width: metrics.naturalWidth,
                      height: metrics.naturalHeight,
                      transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
                    }
                  : { opacity: 0 }
              }
            />
          </div>

          <input
            type="range"
            aria-label="Zoom"
            min={baseScale}
            max={baseScale * MAX_ZOOM_MULTIPLIER}
            step={baseScale / 100}
            value={scale}
            onChange={onZoomChange}
            disabled={!metrics}
            className="w-full max-w-72 accent-accent disabled:opacity-40"
          />
        </div>

        <div className="mt-5 flex gap-2">
          <button
            type="button"
            onClick={onSave}
            disabled={!metrics || busy}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-black transition hover:brightness-110 disabled:opacity-40"
          >
            {busy && <Loader2 size={16} className="animate-spin" />}
            {busy ? "Saving…" : "Save"}
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl px-4 py-3 text-sm text-muted transition hover:text-text"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
