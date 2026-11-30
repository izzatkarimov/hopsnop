"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent, ReactNode, Ref } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { PasswordField } from "@/components/auth/password-field";
import { Button } from "@/components/ui/button";
import { CodeInput } from "@/components/ui/code-input";
import { Dialog } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import { IconCopy } from "@/components/ui/icons";
import { Notice } from "@/components/ui/notice";
import { QrCode } from "@/components/ui/qr-code";
import { isApiError, unexpectedErrorMessage } from "@/lib/api";
import {
  confirmTwoFactor,
  isInvalidCodeError,
  isNoPendingTwoFactorError,
  isTwoFactorAlreadyOnError,
  isWrongCurrentPasswordError,
  startTwoFactor,
} from "@/lib/auth";
import { validateAppCode } from "@/lib/auth-validation";
import type { TwoFactorSetup } from "@/lib/types";
import { useCopy } from "./use-copy";

type FieldErrors = { password?: string; code?: string };

/** Spaces every 4 characters; apps take the key with or without them. */
function grouped(secret: string): string {
  return secret.match(/.{1,4}/g)?.join(" ") ?? secret;
}

type TwoFactorSetupDialogProps = {
  onEnabled: (recoveryCodes: string[]) => void;
  onClose: () => void;
  /** Turned on elsewhere meanwhile. */
  onOutOfDate: () => void;
};

/**
 * The password is kept from the first step until confirm, which needs it again,
 * and goes with this component when the dialog closes.
 */
export function TwoFactorSetupDialog({
  onEnabled,
  onClose,
  onOutOfDate,
}: TwoFactorSetupDialogProps) {
  const { expireSession } = useAuth();
  const [password, setPassword] = useState("");
  const [setup, setSetup] = useState<TwoFactorSetup | null>(null);
  const [code, setCode] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // A ref: `submitting` only changes on the next render.
  const inFlight = useRef(false);
  const passwordRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const scanRef = useRef<HTMLHeadingElement>(null);
  const formId = useId();
  const scanning = setup !== null;
  const wasScanning = useRef(false);

  useEffect(() => {
    if (scanning === wasScanning.current) return;
    wasScanning.current = scanning;
    (scanning ? scanRef.current : passwordRef.current)?.focus();
  }, [scanning]);

  function startOver(found: FieldErrors, message: string | null) {
    setSetup(null);
    setPassword("");
    setCode("");
    setErrors(found);
    setFormError(message);
  }

  function handleFailure(error: unknown): boolean {
    if (isApiError(error) && error.kind === "unauthenticated") {
      expireSession();
      return true;
    }
    if (isTwoFactorAlreadyOnError(error)) {
      onOutOfDate();
      return true;
    }
    return false;
  }

  async function handleStart(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;

    setFormError(null);
    if (password === "") {
      setErrors({ password: "Enter your password." });
      passwordRef.current?.focus();
      return;
    }
    setErrors({});

    inFlight.current = true;
    setSubmitting(true);
    try {
      // Sent exactly as typed.
      setSetup(await startTwoFactor(password));
    } catch (error) {
      if (handleFailure(error)) return;
      const rejected = isWrongCurrentPasswordError(error)
        ? "Your password is incorrect."
        : isApiError(error) && error.kind === "validation"
          ? error.fieldErrors.password
          : undefined;
      if (rejected) {
        setErrors({ password: rejected });
        passwordRef.current?.focus();
      } else {
        setFormError(unexpectedErrorMessage(error));
      }
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  async function handleConfirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;

    setFormError(null);
    const invalid = validateAppCode(code);
    if (invalid) {
      setErrors({ code: invalid });
      codeRef.current?.focus();
      return;
    }
    setErrors({});

    inFlight.current = true;
    setSubmitting(true);
    let recoveryCodes: string[];
    try {
      recoveryCodes = await confirmTwoFactor(password, code);
    } catch (error) {
      inFlight.current = false;
      setSubmitting(false);
      if (handleFailure(error)) return;
      if (isInvalidCodeError(error)) {
        setErrors({ code: "That code didn't work. Enter the newest code from the app." });
        codeRef.current?.focus();
      } else if (isNoPendingTwoFactorError(error)) {
        startOver({}, "The setup expired. Enter your password to start again.");
      } else if (isWrongCurrentPasswordError(error)) {
        startOver({ password: "Your password is incorrect." }, null);
      } else {
        setFormError(unexpectedErrorMessage(error));
      }
      return;
    }
    onEnabled(recoveryCodes);
  }

  return (
    <Dialog
      title="Two-factor login"
      onClose={onClose}
      dismissible={!submitting}
      initialFocus={passwordRef}
      size="form"
      headerEnd={scanning ? "Step 2 of 3" : "Step 1 of 3"}
      footer={
        <>
          <Button onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form={formId} variant="primary" disabled={submitting}>
            {scanning
              ? submitting
                ? "Turning on…"
                : "Turn on"
              : submitting
                ? "Checking…"
                : "Continue"}
          </Button>
        </>
      }
    >
      {setup === null ? (
        // method="post": before JS loads, GET would put the password in the URL.
        <form
          key="password"
          id={formId}
          method="post"
          noValidate
          onSubmit={handleStart}
          className="flex flex-col gap-4"
        >
          <p className="text-body text-secondary">
            You&apos;ll need an authenticator app on your phone. Logging in will then ask for a code
            from it as well as your password. Turning it on logs you out of all your other sessions.
          </p>
          {formError && <Notice tone="error">{formError}</Notice>}
          <PasswordField
            ref={passwordRef}
            label="Password"
            name="setupPassword"
            hint="Enter your password to confirm it's you."
            value={password}
            error={errors.password}
            onChange={(event) => {
              setPassword(event.target.value);
              setErrors({});
            }}
            autoComplete="current-password"
            required
          />
        </form>
      ) : (
        <form
          key="code"
          id={formId}
          method="post"
          noValidate
          onSubmit={handleConfirm}
          className="flex flex-col gap-6"
        >
          {formError && <Notice tone="error">{formError}</Notice>}
          <SetupStep
            number={1}
            title="Scan this QR code"
            headingRef={scanRef}
            text="Use an authenticator app like 1Password, Authy or Google Authenticator."
          >
            <div className="w-full max-w-56 overflow-clip rounded-field bg-white shadow-[0_8px_24px] shadow-black/32">
              <QrCode
                value={setup.otpauthUri}
                label="QR code for your authenticator app. If you can't scan it, enter the setup key shown below it instead."
              />
            </div>
            <SetupKey secret={setup.secret} />
          </SetupStep>
          <SetupStep
            number={2}
            title="Enter the 6-digit code"
            text="Your app shows a new code every 30 seconds."
          >
            <CodeInput
              ref={codeRef}
              label="6-digit code from the app"
              labelHidden
              name="setupCode"
              value={code}
              error={errors.code}
              readOnly={submitting}
              onChange={(value) => {
                setCode(value);
                setErrors({});
              }}
            />
          </SetupStep>
        </form>
      )}
    </Dialog>
  );
}

type SetupStepProps = {
  number: number;
  title: string;
  text: string;
  headingRef?: Ref<HTMLHeadingElement>;
  children: ReactNode;
};

function SetupStep({ number, title, text, headingRef, children }: SetupStepProps) {
  return (
    <section className="flex flex-col gap-4">
      <div className="flex gap-3">
        <span
          aria-hidden="true"
          className="flex size-6 shrink-0 items-center justify-center rounded-full bg-accent/32 text-meta font-semibold text-ink inset-ring inset-ring-ink/32"
        >
          {number}
        </span>
        <div className="flex min-w-0 flex-col gap-1">
          <h3
            ref={headingRef}
            tabIndex={-1}
            className="rounded-sm text-body font-semibold text-primary"
          >
            {title}
          </h3>
          <p className="text-body text-secondary">{text}</p>
        </div>
      </div>
      <div className="flex flex-col gap-4 sm:pl-9">{children}</div>
    </section>
  );
}

function SetupKey({ secret }: { secret: string }) {
  const { copy, status } = useCopy(secret);

  return (
    <div className="flex flex-col gap-2">
      <p className="text-meta font-medium text-muted">Can&apos;t scan it? Type this key instead:</p>
      <div className="flex items-center gap-2 rounded-item surface-well py-2 pr-2 pl-3">
        {/* translate="no": page translation would send it to a third party. */}
        <code
          translate="no"
          className="min-w-0 flex-1 font-mono text-body font-medium text-primary wrap-break-word"
        >
          {grouped(secret)}
        </code>
        <IconButton label="Copy key" icon={<IconCopy size={16} />} size="sm" onClick={copy} />
      </div>
      <p role="status" className="text-meta font-medium text-secondary">
        {status}
      </p>
    </div>
  );
}
