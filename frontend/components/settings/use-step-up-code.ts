import { useEffect, useRef, useState } from "react";
import { isApiError } from "@/lib/api";
import { isInvalidCodeError, isTwoFactorCodeRequiredError } from "@/lib/auth";
import { validateAppOrRecoveryCode } from "@/lib/auth-validation";

const WRONG_CODE = "That code didn't work. Check it and try again.";

export function useStepUpCode(twoFactorOn: boolean) {
  const [asked, setAsked] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  const focusPending = useRef(false);
  const shown = twoFactorOn || asked;

  useEffect(() => {
    if (focusPending.current && ref.current) {
      focusPending.current = false;
      ref.current.focus();
    }
  });

  function show(message: string) {
    setError(message);
    focusPending.current = true;
    ref.current?.focus();
  }

  return {
    shown,
    check(): boolean {
      const invalid = shown ? validateAppOrRecoveryCode(code) : null;
      setError(invalid);
      return invalid !== null;
    },
    focus() {
      ref.current?.focus();
    },
    sent(): string | undefined {
      return shown ? code : undefined;
    },
    refused(failure: unknown): boolean {
      if (isTwoFactorCodeRequiredError(failure)) {
        setAsked(true);
        show(validateAppOrRecoveryCode("") ?? WRONG_CODE);
        return true;
      }
      if (isInvalidCodeError(failure)) {
        show(WRONG_CODE);
        return true;
      }
      const invalid = isApiError(failure) && failure.kind === "validation" && failure.fieldErrors.code;
      if (invalid) {
        show(invalid);
        return true;
      }
      return false;
    },
    fieldProps: {
      ref,
      value: code,
      error,
      onChange(value: string) {
        setCode(value);
        setError(null);
      },
    },
  };
}
