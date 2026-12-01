"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, X } from "lucide-react";

/** CSS px of the on-screen crop circle. */
const VIEWPORT_SIZE = 288;
/**
 * Stored square size: PHOTO_SHORT_EDGE (lib/image-shrink.ts). The reciter
 * page draws the photo 402pt wide, ~1206px on a 3x phone; it was 512 when the
 * largest use was a 44pt avatar.
 */
const OUTPUT_SIZE = 1200;
const MAX_ZOOM_MULTIPLIER = 3;
const DOUBLE_TAP_ZOOM_MULTIPLIER = 2;
/** Matches the double-tap window already established in track-trim-sheet.tsx. */
const DOUBLE_TAP_WINDOW_MS = 300;
/** Per-frame velocity decay for the post-drag glide. */
const MOMENTUM_FRICTION = 0.92;
/** px/frame below which the glide is imperceptible and can stop. */
const MOMENTUM_MIN_VELOCITY = 0.5;

/**
 * Largest short edge kept after decoding. The saved square is OUTPUT_SIZE at
 * up to MAX_ZOOM_MULTIPLIER over the cover scale, so no more than this many
 * source pixels can ever reach it. A 48MP phone photo held at full size is
 * ~190MB of bitmap — near what iOS Safari allows all canvases together — and
 * was repainted from on every frame of a pan.
 */
// Capped at 2400 rather than OUTPUT_SIZE * MAX_ZOOM_MULTIPLIER (3600) since
// OUTPUT_SIZE went to 1200: a 3:4 photo at 3600 is ~69MB of bitmap, at 2400
// ~31MB. Zoomed past 2x the saved square is upscaled slightly, which a crop
// that tight on a phone photo already was.
const DECODE_SHORT_EDGE = Math.min(OUTPUT_SIZE * MAX_ZOOM_MULTIPLIER, 2400);

/** Cap the backing store at 3x — beyond that the memory cost buys nothing visible. */
const MAX_PIXEL_RATIO = 3;

type Metrics = { naturalWidth: number; naturalHeight: number };
type Offset = { x: number; y: number };

/** Keeps the image from ever showing empty space inside the viewport. */
function clampOffset(offset: number, contentSize: number, viewportSize: number) {
  const min = viewportSize - contentSize;
  return Math.min(0, Math.max(min, offset));
}

/**
 * The smallest scale that still covers the circle — the floor for every zoom.
 *
 * `clampOffset` can only hold the invariant "no empty space" while the content
 * is at least as large as the viewport; below that its bounds invert and it
 * pins the image to the left, which is what an under-covering scale looks like
 * on screen. Deriving the floor in one place and clamping to it means no code
 * path can produce that state.
 */
function coverScaleFor(metrics: Metrics) {
  return VIEWPORT_SIZE / Math.min(metrics.naturalWidth, metrics.naturalHeight);
}

/** Re-anchors on the given viewport point, so zooming doesn't jump the image toward a corner. */
function anchoredZoom(
  nextScale: number,
  anchorX: number,
  anchorY: number,
  currentScale: number,
  currentOffset: Offset,
  metrics: Metrics,
): Offset {
  const contentX = (anchorX - currentOffset.x) / currentScale;
  const contentY = (anchorY - currentOffset.y) / currentScale;
  return {
    x: clampOffset(anchorX - contentX * nextScale, metrics.naturalWidth * nextScale, VIEWPORT_SIZE),
    y: clampOffset(anchorY - contentY * nextScale, metrics.naturalHeight * nextScale, VIEWPORT_SIZE),
  };
}

/** Paints the pan/zoom state into the circle. Shared by the preview and the baked crop. */
function paint(
  ctx: CanvasRenderingContext2D,
  bitmap: ImageBitmap,
  offset: Offset,
  scale: number,
  size: number,
) {
  const pixelsPerCssPx = size / VIEWPORT_SIZE;
  ctx.clearRect(0, 0, size, size);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(
    bitmap,
    offset.x * pixelsPerCssPx,
    offset.y * pixelsPerCssPx,
    bitmap.width * scale * pixelsPerCssPx,
    bitmap.height * scale * pixelsPerCssPx,
  );
}

/**
 * Drag-to-pan, slider-to-zoom crop, baked into a square JPEG before upload.
 *
 * Uses Pointer Events (unifies mouse and touch) plus a zoom slider rather than
 * a pinch gesture — this codebase has a documented history of subtle
 * multi-touch timing bugs, and a slider sidesteps that class of bug entirely
 * while staying just as usable one-handed. Double-tap-to-zoom and momentum on
 * release are both single-pointer, so neither reopens that risk; double-tap
 * reuses the tap-timing pattern already proven in track-trim-sheet.tsx.
 *
 * The photo is decoded to an `ImageBitmap` and painted onto a canvas rather
 * than shown in an `<img>` laid out at its natural size. An `<img>` leaves the
 * fit to the browser, and the crop math has to assume the picture exactly fills
 * a naturalWidth x naturalHeight box — an assumption phone photos break, since
 * they carry an EXIF rotation that browsers disagree about applying to the
 * reported natural size, to the laid-out box, and to `drawImage`. When those
 * disagree the picture is letterboxed inside the box the maths believes in, and
 * the circle shows a crescent of empty space that no amount of panning closes.
 * Decoding once, with the orientation resolved (`from-image`), gives one set of
 * dimensions that the preview, the pan bounds and the baked JPEG all share, so
 * what is in the circle is what gets saved.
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
  const [bitmap, setBitmap] = useState<ImageBitmap | null>(null);
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState<Offset>({ x: 0, y: 0 });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    lastX: number;
    lastY: number;
    vx: number;
    vy: number;
  } | null>(null);
  /** Double-tap bookkeeping, same shape as track-trim-sheet.tsx's tapRef. */
  const tapRef = useRef({ at: 0 });
  const momentumRef = useRef<number | null>(null);

  function stopMomentum() {
    if (momentumRef.current != null) {
      cancelAnimationFrame(momentumRef.current);
      momentumRef.current = null;
    }
  }

  useEffect(() => stopMomentum, []);

  useEffect(() => {
    // `cancelled` rather than an abort: the decoded bitmap holds GPU-backed
    // memory that has to be closed by the same effect invocation that opened
    // it, so Strict Mode's dev-only mount->cleanup->mount replay can't leave a
    // *different* invocation's bitmap alive or close one still on screen.
    let cancelled = false;
    let opened: ImageBitmap | null = null;

    createImageBitmap(file, { imageOrientation: "from-image" })
      .then(async (full) => {
        // Scaled from the decoded bitmap rather than with resize options on
        // the file: its width and height are already after the EXIF rotation,
        // which is the one set of dimensions this component trusts (above).
        const short = Math.min(full.width, full.height);
        if (cancelled || short <= DECODE_SHORT_EDGE) return full;
        const k = DECODE_SHORT_EDGE / short;
        const small = await createImageBitmap(full, {
          resizeWidth: Math.round(full.width * k),
          resizeHeight: Math.round(full.height * k),
          resizeQuality: "high",
        }).catch(() => null);
        // A browser that can't resize keeps the full one: slower, not wrong.
        if (!small) return full;
        full.close();
        return small;
      })
      .then(
        (next) => {
          if (cancelled) {
            next.close();
            return;
          }
          opened = next;

          const initialScale = coverScaleFor({
            naturalWidth: next.width,
            naturalHeight: next.height,
          });
          setBitmap(next);
          setScale(initialScale);
          setOffset({
            x: (VIEWPORT_SIZE - next.width * initialScale) / 2,
            y: (VIEWPORT_SIZE - next.height * initialScale) / 2,
          });
        },
        () => {
          if (!cancelled) setFailed(true);
        },
      );

    return () => {
      cancelled = true;
      opened?.close();
    };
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

  const metrics: Metrics | null = bitmap
    ? { naturalWidth: bitmap.width, naturalHeight: bitmap.height }
    : null;
  const baseScale = metrics ? coverScaleFor(metrics) : 1;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !bitmap) return;

    const size = Math.round(VIEWPORT_SIZE * Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO));
    // Assigning width/height resets the context, so only touch them on a change.
    if (canvas.width !== size) canvas.width = size;
    if (canvas.height !== size) canvas.height = size;

    const ctx = canvas.getContext("2d");
    if (ctx) paint(ctx, bitmap, offset, scale, size);
  }, [bitmap, offset, scale]);

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (!metrics) return;
    stopMomentum();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: offset.x,
      originY: offset.y,
      lastX: e.clientX,
      lastY: e.clientY,
      vx: 0,
      vy: 0,
    };
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId || !metrics) return;

    // Velocity as px moved since the last event — pointermove fires at
    // roughly display refresh rate during a drag, so this doubles as a
    // px/frame estimate without needing a timestamp-based physics model.
    drag.vx = e.clientX - drag.lastX;
    drag.vy = e.clientY - drag.lastY;
    drag.lastX = e.clientX;
    drag.lastY = e.clientY;

    const contentWidth = metrics.naturalWidth * scale;
    const contentHeight = metrics.naturalHeight * scale;
    setOffset({
      x: clampOffset(drag.originX + (e.clientX - drag.startX), contentWidth, VIEWPORT_SIZE),
      y: clampOffset(drag.originY + (e.clientY - drag.startY), contentHeight, VIEWPORT_SIZE),
    });
  }

  function onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;
    if (metrics) startMomentum(offset, scale, drag.vx, drag.vy);
  }

  /** Post-release glide, so panning doesn't stop dead the instant a finger lifts. */
  function startMomentum(initialOffset: Offset, atScale: number, vx0: number, vy0: number) {
    if (!metrics) return;
    const speed = Math.hypot(vx0, vy0);
    if (speed < MOMENTUM_MIN_VELOCITY) return;

    const contentWidth = metrics.naturalWidth * atScale;
    const contentHeight = metrics.naturalHeight * atScale;
    let x = initialOffset.x;
    let y = initialOffset.y;
    let vx = vx0;
    let vy = vy0;

    function step() {
      vx *= MOMENTUM_FRICTION;
      vy *= MOMENTUM_FRICTION;

      const rawX = x + vx;
      const rawY = y + vy;
      x = clampOffset(rawX, contentWidth, VIEWPORT_SIZE);
      y = clampOffset(rawY, contentHeight, VIEWPORT_SIZE);
      if (x !== rawX) vx = 0;
      if (y !== rawY) vy = 0;

      setOffset({ x, y });

      momentumRef.current =
        Math.hypot(vx, vy) > MOMENTUM_MIN_VELOCITY ? requestAnimationFrame(step) : null;
    }

    momentumRef.current = requestAnimationFrame(step);
  }

  function onZoomChange(e: React.ChangeEvent<HTMLInputElement>) {
    if (!metrics) return;
    stopMomentum();
    // Floored rather than trusted: the slider's own `min` is the same number,
    // but a value read back off a DOM element is the one input here that isn't
    // ours, and under-covering is the one state the circle must never reach.
    const nextScale = Math.max(baseScale, Number(e.target.value));
    setOffset(anchoredZoom(nextScale, VIEWPORT_SIZE / 2, VIEWPORT_SIZE / 2, scale, offset, metrics));
    setScale(nextScale);
  }

  /** Double-tap zooms in on the tapped point, or back out if already zoomed — same feel as iOS's own photo crop. */
  function onContainerClick(e: React.MouseEvent<HTMLDivElement>) {
    if (!metrics) return;
    const now = Date.now();
    const isDoubleTap = now - tapRef.current.at < DOUBLE_TAP_WINDOW_MS;
    tapRef.current.at = isDoubleTap ? 0 : now;
    if (!isDoubleTap) return;

    stopMomentum();
    const rect = e.currentTarget.getBoundingClientRect();
    const anchorX = e.clientX - rect.left;
    const anchorY = e.clientY - rect.top;
    const target =
      scale > baseScale * 1.5 ? baseScale : Math.min(baseScale * DOUBLE_TAP_ZOOM_MULTIPLIER, baseScale * MAX_ZOOM_MULTIPLIER);

    setOffset(anchoredZoom(target, anchorX, anchorY, scale, offset, metrics));
    setScale(target);
  }

  function onSave() {
    if (!bitmap || busy) return;
    setBusy(true);

    const canvas = document.createElement("canvas");
    canvas.width = OUTPUT_SIZE;
    canvas.height = OUTPUT_SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      setBusy(false);
      return;
    }

    // The same paint as the preview, only at output resolution — so the saved
    // square is the circle's bounding box exactly as it was on screen.
    paint(ctx, bitmap, offset, scale, OUTPUT_SIZE);

    canvas.toBlob(
      (blob) => {
        setBusy(false);
        if (blob) onConfirm(blob);
      },
      "image/jpeg",
      0.9,
    );
  }

  // At the top of the page, as BottomSheet is: opened from the reciter
  // page's `relative z-10` row it was held under the tab bar (z-40), which
  // covered its buttons. Only ever opened by picking a file, so never on the
  // server.
  return createPortal(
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
            // Ringed rather than bordered: a border would sit inside the 288px box and
            // leave a 286px content area, so the visible circle would disagree with the
            // VIEWPORT_SIZE the crop math and the baked output are both derived from.
            className="relative touch-none overflow-hidden rounded-full bg-surface-2 ring-1 ring-border"
            style={{ width: VIEWPORT_SIZE, height: VIEWPORT_SIZE }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onClick={onContainerClick}
          >
            <canvas
              ref={canvasRef}
              // The backing store is devicePixelRatio-sized; these are CSS px, so
              // the element and the crop viewport stay the same 288px box.
              style={{ width: VIEWPORT_SIZE, height: VIEWPORT_SIZE }}
              className="pointer-events-none block select-none"
            />
            {failed && (
              <p className="absolute inset-0 flex items-center justify-center px-8 text-center text-xs text-muted">
                That image couldn&apos;t be opened. Try a JPEG or PNG.
              </p>
            )}
          </div>

          <p className="text-xs text-muted">Drag to reposition · double-tap to zoom</p>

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
    </div>,
    document.body,
  );
}
