"use client";

import { useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { PasswordField } from "@/components/auth/password-field";
import { TwoFactorCodeField } from "@/components/auth/two-factor-code-field";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Notice } from "@/components/ui/notice";
import { isApiError, unexpectedErrorMessage } from "@/lib/api";
import { changePassword, isWrongCurrentPasswordError } from "@/lib/auth";
import {
  PASSWORD_ADVICE,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  validateNewPassword,
} from "@/lib/auth-validation";
import { useStepUpCode } from "./use-step-up-code";

const FIELDS = ["currentPassword", "newPassword", "confirmPassword"] as const;

type FieldName = (typeof FIELDS)[number];
type Values = Record<FieldName, string>;
type FieldErrors = Partial<Record<FieldName, string>>;

const EMPTY: Values = { currentPassword: "", newPassword: "", confirmPassword: "" };

const API_FIELDS: Record<string, FieldName> = {
  current_password: "currentPassword",
  new_password: "newPassword",
};

/** Checked exactly as typed; never trimmed. */
function validate(values: Values): FieldErrors {
  const errors: FieldErrors = {};
  if (values.currentPassword === "") {
    errors.currentPassword = "Enter your current password.";
  }
  const newPasswordError = validateNewPassword(values.newPassword);
  if (newPasswordError) errors.newPassword = newPasswordError;
  if (values.confirmPassword === "") {
    errors.confirmPassword = "Enter the new password again.";
  } else if (values.confirmPassword !== values.newPassword) {
    errors.confirmPassword = "The passwords don't match.";
  }
  return errors;
}

function fieldErrorsFrom(error: unknown): FieldErrors {
  if (isWrongCurrentPasswordError(error)) {
    return { currentPassword: "Your current password is incorrect." };
  }
  const errors: FieldErrors = {};
  if (isApiError(error) && error.kind === "validation") {
    for (const [apiField, message] of Object.entries(error.fieldErrors)) {
      const field = API_FIELDS[apiField];
      if (field) errors[field] = message;
    }
  }
  return errors;
}

function focusFirstInvalid(form: HTMLFormElement, errors: FieldErrors): boolean {
  const field = FIELDS.find((name) => errors[name]);
  if (!field) return false;

  const control = form.elements.namedItem(field);
  if (control instanceof HTMLElement) control.focus();
  return true;
}

type PasswordDialogProps = {
  /** Then a code is asked for as well. */
  twoFactorOn: boolean;
  onChanged: () => void;
  onClose: () => void;
};

/** The backend sets a new cookie for this session and ends the others. */
export function PasswordDialog({ twoFactorOn, onChanged, onClose }: PasswordDialogProps) {
  const { expireSession } = useAuth();
  const [values, setValues] = useState<Values>(EMPTY);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // A ref: `submitting` only changes on the next render, too late for a second submit.
  const inFlight = useRef(false);
  const currentRef = useRef<HTMLInputElement>(null);
  const stepUp = useStepUpCode(twoFactorOn);
  const formId = useId();

  function fieldProps(field: FieldName) {
    return {
      name: field,
      value: values[field],
      error: errors[field],
      required: true,
      onChange: (event: { target: { value: string } }) => {
        setValues((current) => ({ ...current, [field]: event.target.value }));
        // Also, "don't match" goes stale once the new password changes.
        setErrors((current) => ({
          ...current,
          [field]: undefined,
          ...(field === "newPassword" && { confirmPassword: undefined }),
        }));
      },
    };
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;

    // event.currentTarget is cleared after an await.
    const form = event.currentTarget;
    const found = validate(values);
    setErrors(found);
    setFormError(null);
    const codeInvalid = stepUp.check();
    // In the order shown: the code comes right after the current password.
    if (found.currentPassword) {
      currentRef.current?.focus();
      return;
    }
    if (codeInvalid) {
      stepUp.focus();
      return;
    }
    if (focusFirstInvalid(form, found)) return;

    inFlight.current = true;
    setSubmitting(true);
    try {
      await changePassword(values.currentPassword, values.newPassword, stepUp.sent());
    } catch (error) {
      inFlight.current = false;
      setSubmitting(false);
      if (isApiError(error) && error.kind === "unauthenticated") {
        expireSession();
        return;
      }
      if (stepUp.refused(error)) return;
      const rejected = fieldErrorsFrom(error);
      setErrors(rejected);
      if (!focusFirstInvalid(form, rejected)) {
        setFormError(
          isApiError(error) && error.kind === "validation"
            ? "Some details were not accepted. Check them and try again."
            : unexpectedErrorMessage(error),
        );
      }
      return;
    }
    onChanged();
  }

  return (
    <Dialog
      title="Change password"
      onClose={onClose}
      dismissible={!submitting}
      initialFocus={currentRef}
      footer={
        <Button type="submit" form={formId} variant="primary" disabled={submitting}>
          {submitting ? "Changing password…" : "Change password"}
        </Button>
      }
    >
      {/* method="post": before JS loads, GET would put the passwords in the URL. */}
      <form
        id={formId}
        method="post"
        noValidate
        onSubmit={handleSubmit}
        className="flex flex-col gap-4"
      >
        <p className="text-body text-secondary">
          Changing your password logs you out of all your other sessions. You stay logged in in
          this browser.
        </p>
        {formError && <Notice tone="error">{formError}</Notice>}
        <PasswordField
          ref={currentRef}
          label="Current password"
          autoComplete="current-password"
          {...fieldProps("currentPassword")}
        />
        {stepUp.shown && <TwoFactorCodeField name="code" {...stepUp.fieldProps} />}
        <PasswordField
          label="New password"
          autoComplete="new-password"
          hint={`Use ${PASSWORD_MIN_LENGTH} to ${PASSWORD_MAX_LENGTH} characters. ${PASSWORD_ADVICE}`}
          {...fieldProps("newPassword")}
        />
        <PasswordField
          label="Confirm new password"
          autoComplete="new-password"
          {...fieldProps("confirmPassword")}
        />
      </form>
    </Dialog>
  );
}
