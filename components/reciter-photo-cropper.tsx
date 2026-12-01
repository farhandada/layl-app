"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, ZoomIn, ZoomOut } from "lucide-react";
import { lockScroll } from "@/lib/scroll-lock";

/** CSS px of the on-screen crop frame, a square. */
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
 * The smallest scale that still covers the frame — the floor for every zoom.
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

/** Paints the pan/zoom state into the frame. Shared by the preview and the baked crop. */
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
 * Drag to pan, pinch, double-tap or slide to zoom, baked into a square JPEG.
 *
 * Square, with the page's corners scaled up, because the reciter page draws
 * the photo as a square (ReciterCover): it was a circle until Nov 30 2026,
 * when the page's photo became a square and the circle hid the four corners
 * that the page then showed (the owner: "make the cropper square to match
 * the page").
 *
 * Pinch came the same day ("make as intuitive as possible"): it is what a
 * thumb on an iPhone tries first, and with only a slider the picture sat
 * still under two fingers. It is two Pointer Events tracked by id, not
 * gesture events, so one model covers drag, pinch and the hand-over between
 * them: the content point under the fingers' midpoint at the pinch's start
 * stays under the midpoint, so a pinch pans as well as zooms, as Photos does.
 * A finger lifted mid-pinch carries on as a drag from where the picture is.
 * The slider stays for one hand; double-tap reuses the tap timing of
 * track-trim-sheet.tsx.
 *
 * The photo is decoded to an `ImageBitmap` and painted onto a canvas rather
 * than shown in an `<img>` laid out at its natural size. An `<img>` leaves the
 * fit to the browser, and the crop math has to assume the picture exactly fills
 * a naturalWidth x naturalHeight box — an assumption phone photos break, since
 * they carry an EXIF rotation that browsers disagree about applying to the
 * reported natural size, to the laid-out box, and to `drawImage`. When those
 * disagree the picture is letterboxed inside the box the maths believes in, and
 * the frame shows a crescent of empty space that no amount of panning closes.
 * Decoding once, with the orientation resolved (`from-image`), gives one set of
 * dimensions that the preview, the pan bounds and the baked JPEG all share, so
 * what is in the frame is what gets saved.
 *
 * `onConfirm` is the upload, and the cropper stays up until it settles: it
 * used to close on Save and leave a spinner on the 20px camera, with a failure
 * as a line of red text and the crop gone. Now Save reads "Saving…", the
 * frame holds still, and a failure is said here with the crop kept to try
 * again.
 */
export default function ReciterPhotoCropper({
  file,
  onCancel,
  onConfirm,
}: {
  file: File;
  onCancel: () => void;
  /** Resolves to an error to show, or null once the photo is saved. */
  onConfirm: (blob: Blob) => Promise<string | null>;
}) {
  const [bitmap, setBitmap] = useState<ImageBitmap | null>(null);
  const [scale, setScaleState] = useState(1);
  const [offset, setOffsetState] = useState<Offset>({ x: 0, y: 0 });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The thirds grid shows while a finger is on the picture, as in Photos. */
  const [touching, setTouching] = useState(false);

  // The latest view, for handlers that run between renders (a pinch's
  // pointermoves, momentum frames, the hand-over from pinch to drag).
  const view = useRef({ offset: { x: 0, y: 0 } as Offset, scale: 1 });
  function setView(nextOffset: Offset, nextScale = view.current.scale) {
    view.current = { offset: nextOffset, scale: nextScale };
    setOffsetState(nextOffset);
    setScaleState(nextScale);
  }

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  /** Every finger on the picture, by pointer id, where it is now. */
  const pointers = useRef(new Map<number, { x: number; y: number }>());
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
  const pinchRef = useRef<{
    distance: number;
    scale: number;
    /** The content point (in bitmap px) under the midpoint at the start. */
    contentX: number;
    contentY: number;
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
          setView(
            {
              x: (VIEWPORT_SIZE - next.width * initialScale) / 2,
              y: (VIEWPORT_SIZE - next.height * initialScale) / 2,
            },
            initialScale,
          );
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

  // While saving, nothing closes it: the upload is under way, and closing
  // would leave it finishing behind a page that looks as if it was cancelled.
  const cancel = () => {
    if (!busy) onCancel();
  };
  const cancelRef = useRef(cancel);
  useEffect(() => {
    cancelRef.current = cancel;
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") cancelRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // The page holds still behind it, on iOS too: `overflow: hidden` on the
  // body, which this used, iOS ignores (lib/scroll-lock.ts).
  useEffect(() => lockScroll(), []);

  const metrics: Metrics | null = bitmap
    ? { naturalWidth: bitmap.width, naturalHeight: bitmap.height }
    : null;
  const baseScale = metrics ? coverScaleFor(metrics) : 1;
  const maxScale = baseScale * MAX_ZOOM_MULTIPLIER;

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

  /** A point in the frame's own px. */
  function local(el: HTMLElement, x: number, y: number) {
    const rect = el.getBoundingClientRect();
    return { x: x - rect.left, y: y - rect.top };
  }

  function startDrag(pointerId: number, x: number, y: number) {
    dragRef.current = {
      pointerId,
      startX: x,
      startY: y,
      originX: view.current.offset.x,
      originY: view.current.offset.y,
      lastX: x,
      lastY: y,
      vx: 0,
      vy: 0,
    };
  }

  function startPinch(el: HTMLElement) {
    const [a, b] = [...pointers.current.values()];
    const mid = local(el, (a.x + b.x) / 2, (a.y + b.y) / 2);
    const { offset: o, scale: s } = view.current;
    pinchRef.current = {
      distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
      scale: s,
      contentX: (mid.x - o.x) / s,
      contentY: (mid.y - o.y) / s,
    };
    dragRef.current = null;
  }

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (!metrics || busy) return;
    stopMomentum();
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    setTouching(true);
    if (pointers.current.size === 2) startPinch(e.currentTarget);
    else if (pointers.current.size === 1) startDrag(e.pointerId, e.clientX, e.clientY);
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!metrics || !pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    const pinch = pinchRef.current;
    if (pinch && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      const nextScale = Math.min(maxScale, Math.max(baseScale, pinch.scale * (distance / pinch.distance)));
      const mid = local(e.currentTarget, (a.x + b.x) / 2, (a.y + b.y) / 2);
      setView(
        {
          x: clampOffset(mid.x - pinch.contentX * nextScale, metrics.naturalWidth * nextScale, VIEWPORT_SIZE),
          y: clampOffset(mid.y - pinch.contentY * nextScale, metrics.naturalHeight * nextScale, VIEWPORT_SIZE),
        },
        nextScale,
      );
      return;
    }

    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    // Velocity as px moved since the last event — pointermove fires at
    // roughly display refresh rate during a drag, so this doubles as a
    // px/frame estimate without needing a timestamp-based physics model.
    drag.vx = e.clientX - drag.lastX;
    drag.vy = e.clientY - drag.lastY;
    drag.lastX = e.clientX;
    drag.lastY = e.clientY;

    const s = view.current.scale;
    setView({
      x: clampOffset(drag.originX + (e.clientX - drag.startX), metrics.naturalWidth * s, VIEWPORT_SIZE),
      y: clampOffset(drag.originY + (e.clientY - drag.startY), metrics.naturalHeight * s, VIEWPORT_SIZE),
    });
  }

  function onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (!pointers.current.delete(e.pointerId)) return;
    if (pinchRef.current) {
      // One finger left of a pinch carries on as a drag from here; none, and
      // it simply stops (no glide after a pinch, which would read as a slip).
      pinchRef.current = null;
      const [rest] = [...pointers.current.entries()];
      if (rest) startDrag(rest[0], rest[1].x, rest[1].y);
    } else {
      const drag = dragRef.current;
      dragRef.current = null;
      if (drag && drag.pointerId === e.pointerId) startMomentum(drag.vx, drag.vy);
    }
    if (pointers.current.size === 0) setTouching(false);
  }

  /** Post-release glide, so panning doesn't stop dead the instant a finger lifts. */
  function startMomentum(vx0: number, vy0: number) {
    if (!metrics) return;
    if (Math.hypot(vx0, vy0) < MOMENTUM_MIN_VELOCITY) return;

    const atScale = view.current.scale;
    const contentWidth = metrics.naturalWidth * atScale;
    const contentHeight = metrics.naturalHeight * atScale;
    let { x, y } = view.current.offset;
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

      setView({ x, y });

      momentumRef.current =
        Math.hypot(vx, vy) > MOMENTUM_MIN_VELOCITY ? requestAnimationFrame(step) : null;
    }

    momentumRef.current = requestAnimationFrame(step);
  }

  function zoomTo(nextScale: number, anchorX = VIEWPORT_SIZE / 2, anchorY = VIEWPORT_SIZE / 2) {
    if (!metrics) return;
    stopMomentum();
    // Floored and capped here, whoever asks: under-covering is the one state
    // the frame must never reach, and a value read back off the slider is the
    // one input that isn't ours.
    const s = Math.min(maxScale, Math.max(baseScale, nextScale));
    const { offset: o, scale: current } = view.current;
    setView(anchoredZoom(s, anchorX, anchorY, current, o, metrics), s);
  }

  /** Double-tap zooms in on the tapped point, or back out if already zoomed — same feel as iOS's own photo crop. */
  function onContainerClick(e: React.MouseEvent<HTMLDivElement>) {
    if (!metrics || busy) return;
    const now = Date.now();
    const isDoubleTap = now - tapRef.current.at < DOUBLE_TAP_WINDOW_MS;
    tapRef.current.at = isDoubleTap ? 0 : now;
    if (!isDoubleTap) return;

    const at = local(e.currentTarget, e.clientX, e.clientY);
    zoomTo(view.current.scale > baseScale * 1.5 ? baseScale : baseScale * DOUBLE_TAP_ZOOM_MULTIPLIER, at.x, at.y);
  }

  async function onSave() {
    if (!bitmap || busy) return;
    stopMomentum();
    setBusy(true);
    setError(null);

    const canvas = document.createElement("canvas");
    canvas.width = OUTPUT_SIZE;
    canvas.height = OUTPUT_SIZE;
    const ctx = canvas.getContext("2d");
    // The same paint as the preview, only at output resolution — so the saved
    // square is the frame exactly as it was on screen.
    if (ctx) paint(ctx, bitmap, view.current.offset, view.current.scale, OUTPUT_SIZE);
    const blob = ctx
      ? await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9))
      : null;

    const problem = blob ? await onConfirm(blob) : "Couldn’t save the crop.";
    // On success the owner closes it; only a failure needs this one back.
    if (problem) {
      setError(problem);
      setBusy(false);
    }
  }

  // At the top of the page, as BottomSheet is: opened from the reciter
  // page's `relative z-10` row it was held under the tab bar (z-40), which
  // covered its buttons. Only ever opened by picking a file, so never on the
  // server.
  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center sm:p-6"
      onClick={cancel}
      role="presentation"
    >
      {/* Its own layer, fading in under the panel as it rises, like every
          other sheet (bottom-sheet.tsx): this dialog arrived in one frame. */}
      <div aria-hidden className="sheet-dim-in absolute inset-0 bg-black/60 backdrop-blur-sm" />
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Crop photo"
        className="sheet-rise relative w-full max-w-md rounded-t-2xl border-t border-border bg-surface px-5 pt-4 pb-safe sm:rounded-2xl sm:border"
      >
        {/* Cancel and Save across the top, as Photos' own crop has them,
            where the frame below leaves the thumb free to pan. */}
        <div className="mb-3 flex items-center justify-between">
          <button
            type="button"
            onClick={cancel}
            disabled={busy}
            className="-ml-3 min-h-12 px-3 text-[15px] text-muted transition hover:text-text disabled:opacity-40"
          >
            Cancel
          </button>
          <h2 className="text-[15px] font-semibold">Crop photo</h2>
          <button
            type="button"
            onClick={onSave}
            disabled={!metrics || busy}
            className="-mr-3 flex min-h-12 items-center gap-1.5 px-3 text-[15px] font-semibold text-accent transition disabled:opacity-40"
          >
            {busy && <Loader2 size={15} className="animate-spin" />}
            {busy ? "Saving…" : "Save"}
          </button>
        </div>

        <div className="flex flex-col items-center">
          <div
            // Ringed rather than bordered: a border would sit inside the 288px
            // box and leave a 286px content area, so the visible frame would
            // disagree with the VIEWPORT_SIZE the crop math and the baked
            // output are both derived from. The corners are the page's 14px
            // on its 184px square, scaled to this one (22px), so the frame is
            // the photo as the page will show it.
            className={`relative touch-none select-none overflow-hidden rounded-[22px] bg-surface-2 ring-1 ring-border transition-opacity ${busy ? "opacity-60" : ""}`}
            style={{ width: VIEWPORT_SIZE, height: VIEWPORT_SIZE }}
            data-crop-frame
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
              className="pointer-events-none block"
            />
            <div
              aria-hidden
              className={`pointer-events-none absolute inset-0 transition-opacity duration-200 ${touching ? "opacity-100" : "opacity-0"} bg-[linear-gradient(90deg,transparent_calc(33.333%-0.5px),rgb(255_255_255/0.45)_calc(33.333%-0.5px),rgb(255_255_255/0.45)_calc(33.333%+0.5px),transparent_calc(33.333%+0.5px),transparent_calc(66.667%-0.5px),rgb(255_255_255/0.45)_calc(66.667%-0.5px),rgb(255_255_255/0.45)_calc(66.667%+0.5px),transparent_calc(66.667%+0.5px)),linear-gradient(transparent_calc(33.333%-0.5px),rgb(255_255_255/0.45)_calc(33.333%-0.5px),rgb(255_255_255/0.45)_calc(33.333%+0.5px),transparent_calc(33.333%+0.5px),transparent_calc(66.667%-0.5px),rgb(255_255_255/0.45)_calc(66.667%-0.5px),rgb(255_255_255/0.45)_calc(66.667%+0.5px),transparent_calc(66.667%+0.5px))]`}
            />
            {!metrics && !failed && (
              <div className="absolute inset-0 flex items-center justify-center text-muted">
                <Loader2 size={22} className="animate-spin" />
              </div>
            )}
            {failed && (
              <p className="absolute inset-0 flex items-center justify-center px-8 text-center text-sm text-muted">
                Couldn’t open this image
              </p>
            )}
          </div>

          {/* The slider for one hand, between the two magnifiers that say
              which way is in; each magnifier is a step of a third. */}
          <div className="mt-3 flex w-full max-w-[18rem] items-center">
            <button
              type="button"
              aria-label="Zoom out"
              onClick={() => zoomTo(view.current.scale - (maxScale - baseScale) / 3)}
              disabled={!metrics || busy}
              className="-ml-3 flex h-12 w-12 shrink-0 items-center justify-center text-muted disabled:opacity-40"
            >
              <ZoomOut size={18} />
            </button>
            <input
              type="range"
              aria-label="Zoom"
              min={baseScale}
              max={maxScale}
              step={baseScale / 100}
              value={scale}
              onChange={(e) => zoomTo(Number(e.target.value))}
              disabled={!metrics || busy}
              className="h-12 min-w-0 flex-1 accent-accent disabled:opacity-40"
            />
            <button
              type="button"
              aria-label="Zoom in"
              onClick={() => zoomTo(view.current.scale + (maxScale - baseScale) / 3)}
              disabled={!metrics || busy}
              className="-mr-3 flex h-12 w-12 shrink-0 items-center justify-center text-muted disabled:opacity-40"
            >
              <ZoomIn size={18} />
            </button>
          </div>

          <p role="status" className={`min-h-5 pb-3 text-center text-[13px] ${error ? "text-red-400" : "text-muted"}`}>
            {error ?? "Drag to move · pinch to zoom"}
          </p>
        </div>
      </div>
    </div>,
    document.body,
  );
}
