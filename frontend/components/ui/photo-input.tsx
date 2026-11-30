"use client";

import { useId } from "react";
import type { RefObject } from "react";
import { PICTURE_TYPES } from "@/lib/profile-validation";
import { buttonClass } from "./button";
import { IconImage } from "./icons";

/* Full class names are listed so Tailwind can detect them. */

// The input before it is hidden but takes the focus, so the label shows its ring.
const labelClass =
  "cursor-pointer peer-focus-visible:inset-ring peer-focus-visible:inset-ring-ink/72 peer-focus-visible:ring-4 peer-focus-visible:ring-accent/40 peer-disabled:cursor-not-allowed peer-disabled:opacity-50";

type PhotoInputProps = {
  label: string;
  inputRef: RefObject<HTMLInputElement | null>;
  onFile: (file: File) => void;
  variant?: "secondary" | "ghost";
  disabled?: boolean;
  invalid: boolean;
  describedBy?: string;
};

/** A file input that looks like a button. */
export function PhotoInput({
  label,
  inputRef,
  onFile,
  variant = "secondary",
  disabled,
  invalid,
  describedBy,
}: PhotoInputProps) {
  const id = useId();
  return (
    <>
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept={PICTURE_TYPES.join(",")}
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Cleared, so choosing the same file again is a change.
          event.target.value = "";
          if (file) onFile(file);
        }}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        className="peer sr-only"
      />
      <label htmlFor={id} className={buttonClass(variant, "md", labelClass)}>
        <IconImage />
        {label}
      </label>
    </>
  );
}
