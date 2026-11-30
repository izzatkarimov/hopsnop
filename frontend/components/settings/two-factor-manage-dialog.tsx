"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { PasswordField } from "@/components/auth/password-field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { CodeInput } from "@/components/ui/code-input";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { IconButton } from "@/components/ui/icon-button";
import { IconArrowLeft, IconKey, IconShieldCheck } from "@/components/ui/icons";
import { Notice } from "@/components/ui/notice";
import { isApiError, unexpectedErrorMessage } from "@/lib/api";
import {
  disableTwoFactor,
  isInvalidCodeError,
  isTwoFactorOffError,
  isWrongCurrentPasswordError,
  replaceRecoveryCodes,
} from "@/lib/auth";
import { validateAppCode, validateAppOrRecoveryCode } from "@/lib/auth-validation";
import { SettingsRow } from "./settings-row";

/** At or below this, new codes are asked for. */
export const LOW_RECOVERY_CODES = 3;

/** Null while there are enough. */
export function lowRecoveryCodesWarning(left: number): string | null {
  if (left > LOW_RECOVERY_CODES) return null;
  const what =
    left === 0
      ? "You have no recovery codes left."
      : `You have only ${left} recovery ${left === 1 ? "code" : "codes"} left.`;
  return `${what} Replace them, so that you can still log in if you lose your phone.`;
}

type Action = "replace" | "disable";

const FIELDS = ["password", "code", "understood"] as const;

type FieldName = (typeof FIELDS)[number];
type FieldErrors = Partial<Record<FieldName, string>>;

function focusFirstInvalid(form: HTMLFormElement, errors: FieldErrors): boolean {
  const field = FIELDS.find((name) => errors[name]);
  if (!field) return false;

  const control = form.elements.namedItem(field);
  if (control instanceof HTMLElement) control.focus();
  return true;
}

const TEXT = {
  replace: {
    title: "Replace recovery codes",
    intro:
      "You'll get a new set of recovery codes, and the ones you have now will stop working. It also logs you out of all your other sessions.",
    submit: "Replace codes",
    pending: "Replacing…",
  },
  disable: {
    title: "Turn off two-factor login",
    intro:
      "Logging in will need only your password again, and your recovery codes will stop working. It also logs you out of all your other sessions.",
    submit: "Turn off two-factor login",
    pending: "Turning off…",
  },
} as const;

type TwoFactorManageDialogProps = {
  recoveryCodesLeft: number;
  onReplaced: (recoveryCodes: string[]) => void;
  onDisabled: () => void;
  onClose: () => void;
  /** Turned off elsewhere meanwhile. */
  onOutOfDate: () => void;
};

export function TwoFactorManageDialog({
  recoveryCodesLeft,
  onReplaced,
  onDisabled,
  onClose,
  onOutOfDate,
}: TwoFactorManageDialogProps) {
  const { expireSession } = useAuth();
  const [action, setAction] = useState<Action | null>(null);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [understood, setUnderstood] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // A ref: `submitting` only changes on the next render.
  const inFlight = useRef(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const lastAction = useRef<Action | null>(null);
  const formId = useId();
  const warning = lowRecoveryCodesWarning(recoveryCodesLeft);

  useEffect(() => {
    if (action) {
      lastAction.current = action;
      passwordRef.current?.focus();
    } else if (lastAction.current) {
      // Back on the row it came from.
      const rows = dialogRef.current?.querySelectorAll<HTMLElement>("button[aria-haspopup]");
      rows?.[lastAction.current === "replace" ? 0 : 1]?.focus();
    }
  }, [action]);

  function back() {
    setAction(null);
    setPassword("");
    setCode("");
    setUnderstood(false);
    setErrors({});
    setFormError(null);
  }

  function clearError(field: FieldName) {
    setErrors((current) => ({ ...current, [field]: undefined }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || !action) return;

    // event.currentTarget is cleared after an await.
    const form = event.currentTarget;
    const disabling = action === "disable";
    const found: FieldErrors = {};
    if (password === "") found.password = "Enter your password.";
    // Replacing takes a code from the app only.
    const codeError = disabling ? validateAppOrRecoveryCode(code) : validateAppCode(code);
    if (codeError) found.code = codeError;
    if (disabling && !understood) {
      found.understood = "Confirm that you want to turn off two-factor login.";
    }
    setErrors(found);
    setFormError(null);
    if (focusFirstInvalid(form, found)) return;

    inFlight.current = true;
    setSubmitting(true);
    try {
      // Both sent as typed.
      if (disabling) {
        await disableTwoFactor(password, code);
        onDisabled();
      } else {
        onReplaced(await replaceRecoveryCodes(password, code));
      }
    } catch (error) {
      inFlight.current = false;
      setSubmitting(false);
      if (isApiError(error) && error.kind === "unauthenticated") {
        expireSession();
        return;
      }
      if (isTwoFactorOffError(error)) {
        onOutOfDate();
        return;
      }
      const rejected: FieldErrors = isWrongCurrentPasswordError(error)
        ? { password: "Your password is incorrect." }
        : isInvalidCodeError(error)
          ? { code: "That code didn't work. Check it and try again." }
          : isApiError(error) && error.kind === "validation" && error.fieldErrors.password
            ? { password: error.fieldErrors.password }
            : {};
      setErrors(rejected);
      if (!focusFirstInvalid(form, rejected)) {
        setFormError(unexpectedErrorMessage(error));
      }
    }
  }

  return (
    <Dialog
      ref={dialogRef}
      title={action ? TEXT[action].title : "Two-factor login"}
      onClose={action ? back : onClose}
      dismissible={!submitting}
      headerStart={
        action && (
          <IconButton
            label="Back"
            icon={<IconArrowLeft />}
            size="sm"
            onClick={back}
            disabled={submitting}
            className="ml-2"
          />
        )
      }
      footer={
        action && (
          <Button
            type="submit"
            form={formId}
            variant={action === "disable" ? "danger" : "primary"}
            disabled={submitting}
          >
            {submitting ? TEXT[action].pending : TEXT[action].submit}
          </Button>
        )
      }
    >
      {action === null ? (
        <div className="flex flex-col gap-4">
          <p className="text-body text-secondary">
            Logging in asks for a code from your authenticator app, as well as your password.
          </p>
          {warning && <Notice tone="warning">{warning}</Notice>}
          <div className="rounded-field surface-well">
            <SettingsRow
              icon={<IconKey />}
              title="Replace recovery codes"
              detail={
                recoveryCodesLeft === 1
                  ? "1 recovery code left"
                  : `${recoveryCodesLeft} recovery codes left`
              }
              onOpen={() => setAction("replace")}
              divided
            />
            <SettingsRow
              icon={<IconShieldCheck />}
              tone="danger"
              title="Turn off two-factor login"
              detail="Logging in will need only your password"
              onOpen={() => setAction("disable")}
            />
          </div>
        </div>
      ) : (
        // method="post": before JS loads, GET would put the password in the URL.
        <form
          key={action}
          id={formId}
          method="post"
          noValidate
          onSubmit={handleSubmit}
          aria-label={TEXT[action].title}
          className="flex flex-col gap-4"
        >
          <p className="text-body text-secondary">{TEXT[action].intro}</p>
          {formError && <Notice tone="error">{formError}</Notice>}
          <PasswordField
            ref={passwordRef}
            label="Password"
            name="password"
            hint="Enter your password to confirm it's you."
            value={password}
            error={errors.password}
            onChange={(event) => {
              setPassword(event.target.value);
              clearError("password");
            }}
            autoComplete="current-password"
            required
          />
          {action === "replace" ? (
            <CodeInput
              label="Code from your authenticator app"
              name="code"
              value={code}
              error={errors.code}
              readOnly={submitting}
              onChange={(value) => {
                setCode(value);
                clearError("code");
              }}
            />
          ) : (
            <>
              {/* No inputMode: a numeric keypad couldn't type a recovery code. */}
              <Field
                label="Code"
                name="code"
                hint="From your authenticator app, or one of your recovery codes."
                value={code}
                error={errors.code}
                onChange={(event) => {
                  setCode(event.target.value);
                  clearError("code");
                }}
                autoComplete="one-time-code"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                required
              />
              <Checkbox
                name="understood"
                label="I understand that logging in will need only my password."
                checked={understood}
                error={errors.understood}
                onChange={(event) => {
                  setUnderstood(event.target.checked);
                  clearError("understood");
                }}
              />
            </>
          )}
        </form>
      )}
    </Dialog>
  );
}
