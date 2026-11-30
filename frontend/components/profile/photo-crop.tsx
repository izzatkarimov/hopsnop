"use client";

import { useId, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent, RefObject } from "react";
import { IconButton } from "@/components/ui/icon-button";
import { IconMinus, IconPlus } from "@/components/ui/icons";
import { Slider } from "@/components/ui/slider";
import { MAX_ZOOM, MIN_ZOOM, cropSide, moveCrop, zoomCrop } from "@/lib/crop";
import type { Crop, Size } from "@/lib/crop";

/** The circle's width where there is room. */
const CIRCLE = 280;
/** Screen pixels per key press. */
const STEP = 8;
const LARGE_STEP = 32;
const ZOOM_STEP = 0.1;

const MOVES: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

type PhotoCropProps = {
  src: string;
  imageRef: RefObject<HTMLImageElement | null>;
  /** Null until the picture has loaded. */
  picture: { size: Size; crop: Crop } | null;
  onLoad: (size: Size) => void;
  onUnreadable: () => void;
  onChange: (change: (size: Size, crop: Crop) => Crop) => void;
  disabled: boolean;
};

export function PhotoCrop({
  src,
  imageRef,
  picture,
  onLoad,
  onUnreadable,
  onChange,
  disabled,
}: PhotoCropProps) {
  const circleRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const helpId = useId();
  const zoom = picture?.crop.zoom ?? MIN_ZOOM;

  function moveBy(dx: number, dy: number) {
    const circle = circleRef.current?.getBoundingClientRect().width || CIRCLE;
    onChange((size, crop) => {
      const scale = circle / cropSide(size, crop.zoom);
      return moveCrop(size, crop, dx / scale, dy / scale);
    });
  }

  function zoomBy(step: number) {
    onChange((size, crop) => zoomCrop(size, crop, Math.round((crop.zoom + step) * 100) / 100));
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (disabled || drag.current || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
    setDragging(true);
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointerId !== event.pointerId) return;
    const { x, y } = drag.current;
    drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
    if (!disabled) moveBy(event.clientX - x, event.clientY - y);
  }

  function handlePointerEnd(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointerId !== event.pointerId) return;
    drag.current = null;
    setDragging(false);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    // Left to the browser, e.g. its own zoom.
    if (disabled || event.ctrlKey || event.metaKey || event.altKey) return;

    const move = MOVES[event.key];
    if (move) {
      const step = event.shiftKey ? LARGE_STEP : STEP;
      event.preventDefault();
      moveBy(move[0] * step, move[1] * step);
    } else if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      zoomBy(ZOOM_STEP);
    } else if (event.key === "-" || event.key === "_") {
      event.preventDefault();
      zoomBy(-ZOOM_STEP);
    }
  }

  let imageStyle;
  if (picture) {
    const { size, crop } = picture;
    const side = cropSide(size, crop.zoom);
    imageStyle = {
      width: `${(size.width / side) * 100}%`,
      height: `${(size.height / side) * 100}%`,
      left: `${(0.5 - crop.x / side) * 100}%`,
      top: `${(0.5 - crop.y / side) * 100}%`,
    };
  }

  return (
    <div className="flex flex-col gap-5">
      <div
        role="application"
        aria-label="Photo position"
        aria-describedby={helpId}
        tabIndex={0}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onKeyDown={handleKeyDown}
        className={`flex h-80 touch-none items-center justify-center overflow-clip rounded-field bg-black select-none focus-ring sm:h-90 ${
          dragging ? "cursor-grabbing" : "cursor-grab"
        }`}
      >
        <div ref={circleRef} className="relative aspect-square w-full max-w-70 shrink-0">
          {/* A blob: address of the file just chosen, on this device. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            ref={imageRef}
            src={src}
            alt="Preview of the chosen photo"
            draggable={false}
            onLoad={(event) => {
              const { naturalWidth: width, naturalHeight: height } = event.currentTarget;
              if (width > 0 && height > 0) onLoad({ width, height });
              else onUnreadable();
            }}
            onError={onUnreadable}
            style={imageStyle}
            className={`pointer-events-none absolute max-w-none ${picture ? "" : "opacity-0"}`}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-full inset-ring-2 inset-ring-white/88 shadow-[0_0_0_100vmax] shadow-black/56"
          />
        </div>
      </div>
      <p id={helpId} className="sr-only">
        The arrow keys move the photo, plus and minus zoom.
      </p>

      <div className="flex items-center gap-1.5">
        <IconButton
          label="Zoom out"
          icon={<IconMinus />}
          size="sm"
          onClick={() => zoomBy(-ZOOM_STEP)}
          disabled={disabled}
          className="-ml-1.5"
        />
        <Slider
          label="Zoom"
          min={MIN_ZOOM}
          max={MAX_ZOOM}
          step={0.01}
          value={zoom}
          valueText={`${Math.round(zoom * 100)}%`}
          onChange={(value) => onChange((size, crop) => zoomCrop(size, crop, value))}
          disabled={disabled}
        />
        <IconButton
          label="Zoom in"
          icon={<IconPlus />}
          size="sm"
          onClick={() => zoomBy(ZOOM_STEP)}
          disabled={disabled}
          className="-mr-1.5"
        />
      </div>
    </div>
  );
}
