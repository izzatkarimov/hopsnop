"use client";

import { useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { PasswordField } from "@/components/auth/password-field";
import { TwoFactorCodeField } from "@/components/auth/two-factor-code-field";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { IconDownload } from "@/components/ui/icons";
import { Notice } from "@/components/ui/notice";
import { isApiError, unexpectedErrorMessage } from "@/lib/api";
import { isWrongCurrentPasswordError } from "@/lib/auth";
import { useStepUpCode } from "./use-step-up-code";
import { downloadAccountExport } from "@/lib/export";
import type { AccountExportFile } from "@/lib/export";
import { saveFile } from "@/lib/save-file";

/** Keep in step with the backend (app/services/export.py). */
const CONTENTS = [
  "Your account details, including your email address and your profile picture",
  "Your posts and replies",
  "Your likes and reposts",
  "The accounts you follow and the accounts that follow you",
  "Your stories and their pictures, with how many people viewed each, and the stories you viewed",
  "When you signed in, and when verification and password reset emails were requested",
];

type ExportDialogProps = {
  /** Then a code is asked for as well. */
  twoFactorOn: boolean;
  onSaved: (filename: string) => void;
  onClose: () => void;
};

/** Password held only while typed; the export only in memory until saved. */
export function ExportDialog({ twoFactorOn, onSaved, onClose }: ExportDialogProps) {
  const { expireSession } = useAuth();
  const [password, setPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // A ref: `submitting` only changes on the next render.
  const inFlight = useRef(false);
  const passwordRef = useRef<HTMLInputElement>(null);
  const stepUp = useStepUpCode(twoFactorOn);
  const formId = useId();

  function showPasswordError(message: string) {
    setPasswordError(message);
    passwordRef.current?.focus();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;

    setFormError(null);
    const missingPassword = password === "";
    setPasswordError(missingPassword ? "Enter your password." : null);
    const codeInvalid = stepUp.check();
    if (missingPassword) {
      passwordRef.current?.focus();
      return;
    }
    if (codeInvalid) {
      stepUp.focus();
      return;
    }

    inFlight.current = true;
    setSubmitting(true);
    let file: AccountExportFile;
    try {
      // Sent exactly as typed.
      file = await downloadAccountExport(password, stepUp.sent());
    } catch (error) {
      inFlight.current = false;
      setSubmitting(false);
      if (isApiError(error) && error.kind === "unauthenticated") {
        expireSession();
        return;
      }
      if (stepUp.refused(error)) return;
      const rejected = isWrongCurrentPasswordError(error)
        ? "Your password is incorrect."
        : isApiError(error) && error.kind === "validation"
          ? error.fieldErrors.password
          : undefined;
      if (rejected) {
        showPasswordError(rejected);
      } else {
        setFormError(unexpectedErrorMessage(error));
      }
      return;
    }

    saveFile(file.blob, file.filename);
    onSaved(file.filename);
  }

  return (
    <Dialog
      title="Download your data"
      onClose={onClose}
      dismissible={!submitting}
      initialFocus={passwordRef}
      size="form"
      footer={
        <Button
          type="submit"
          form={formId}
          variant="primary"
          icon={<IconDownload />}
          disabled={submitting}
        >
          {submitting ? "Preparing download…" : "Download"}
        </Button>
      }
    >
      {/* method="post": before JS loads, GET would put the password in the URL. */}
      <form
        id={formId}
        method="post"
        noValidate
        onSubmit={handleSubmit}
        className="flex flex-col gap-4"
      >
        <p className="text-body text-secondary">
          A copy of what Hopsnop holds that is yours, as a ZIP file with your data in JSON and your
          pictures. It includes:
        </p>
        <ul className="flex list-disc flex-col gap-1 pl-5 text-body text-secondary">
          {CONTENTS.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <p className="text-body text-secondary">
          It doesn&apos;t include your password, anything that would let someone sign in as you, or
          posts you&apos;ve deleted.
        </p>
        {formError && <Notice tone="error">{formError}</Notice>}
        <PasswordField
          ref={passwordRef}
          label="Password"
          name="exportPassword"
          hint="Enter your password to confirm it's you."
          value={password}
          error={passwordError}
          onChange={(event) => {
            setPassword(event.target.value);
            setPasswordError(null);
          }}
          autoComplete="current-password"
          required
        />
        {stepUp.shown && <TwoFactorCodeField name="exportCode" {...stepUp.fieldProps} />}
      </form>
    </Dialog>
  );
}
