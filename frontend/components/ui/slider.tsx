"use client";

import type { CSSProperties } from "react";

type SliderProps = {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  /** What assistive technology reads, e.g. "150%". */
  valueText: string;
  onChange: (value: number) => void;
  disabled?: boolean;
};

export function Slider({ label, min, max, step, value, valueText, onChange, disabled }: SliderProps) {
  return (
    <input
      type="range"
      aria-label={label}
      aria-valuetext={valueText}
      min={min}
      max={max}
      step={step}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.valueAsNumber)}
      style={{ "--slider-value": (value - min) / (max - min) } as CSSProperties}
      className="min-w-0 flex-1 rounded-full slider focus-ring disabled:cursor-not-allowed disabled:opacity-50"
    />
  );
}
