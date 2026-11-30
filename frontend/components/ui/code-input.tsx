"use client";

import { Fragment, useId, useState } from "react";
import type { Ref } from "react";

const LENGTH = 6;

type CodeInputProps = {
  label: string;
  /** Kept for assistive technology only. */
  labelHidden?: boolean;
  name: string;
  /** Digits only, at most 6. */
  value: string;
  onChange: (value: string) => void;
  error?: string | null;
  readOnly?: boolean;
  ref?: Ref<HTMLInputElement>;
};

/** One real input for a 6-digit code; the boxes only draw what is in it. */
export function CodeInput({
  label,
  labelHidden,
  name,
  value,
  onChange,
  error,
  readOnly,
  ref,
}: CodeInputProps) {
  const id = useId();
  const messageId = useId();
  const [focused, setFocused] = useState(false);
  const [caret, setCaret] = useState(0);
  const active = focused ? Math.min(caret, LENGTH - 1) : -1;

  return (
    <div className="flex flex-col gap-2">
      <label
        htmlFor={id}
        className={labelHidden ? "sr-only" : "text-meta font-medium text-secondary"}
      >
        {label}
      </label>
      <div className="relative w-full max-w-87">
        <div aria-hidden="true" className="flex items-center gap-1.5 sm:gap-2">
          {Array.from({ length: LENGTH }, (_, index) => (
            <Fragment key={index}>
              {index === LENGTH / 2 && (
                <span className="h-0.5 w-3 shrink-0 rounded-full bg-(--fg-muted)" />
              )}
              <span
                data-active={index === active || undefined}
                className={`flex h-14 min-w-0 flex-1 items-center justify-center rounded-field bg-well text-title font-semibold text-primary inset-ring inset-shadow-well motion-safe:transition-shadow ${
                  error ? "inset-ring-danger/56" : "inset-ring-edge/6"
                } ${
                  error
                    ? "data-active:ring-4 data-active:ring-danger-solid/32"
                    : "data-active:inset-ring-ink/72 data-active:ring-4 data-active:ring-accent/40"
                }`}
              >
                {value[index] ??
                  (index === active && (
                    <span className="h-6 w-0.5 rounded-full bg-ink motion-safe:animate-pulse" />
                  ))}
              </span>
            </Fragment>
          ))}
        </div>
        {/* No maxLength: it would cut a pasted "123 456" short. */}
        <input
          ref={ref}
          id={id}
          name={name}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          autoCorrect="off"
          spellCheck={false}
          required
          readOnly={readOnly}
          value={value}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? messageId : undefined}
          onChange={(event) => {
            const digits = event.target.value.replace(/\D/g, "").slice(0, LENGTH);
            // Pasting and autofill press no keys, so onSelect may not follow.
            setCaret(Math.min(event.target.selectionStart ?? LENGTH, digits.length));
            onChange(digits);
          }}
          onSelect={(event) => setCaret(event.currentTarget.selectionStart ?? value.length)}
          onFocus={(event) => {
            setFocused(true);
            setCaret(event.currentTarget.selectionStart ?? value.length);
          }}
          onBlur={() => setFocused(false)}
          className="absolute inset-0 size-full cursor-text opacity-0"
        />
      </div>
      {error && (
        <p id={messageId} className="text-meta font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
