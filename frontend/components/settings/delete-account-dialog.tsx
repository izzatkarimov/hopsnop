"use client";

import { useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { PasswordField } from "@/components/auth/password-field";
import { TwoFactorCodeField } from "@/components/auth/two-factor-code-field";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { IconBadge } from "@/components/ui/icon-badge";
import {
  IconBubble,
  IconChevronRight,
  IconDownload,
  IconImage,
  IconPerson,
  IconTrash,
  IconWarning,
} from "@/components/ui/icons";
import { Notice } from "@/components/ui/notice";
import { isApiError, unexpectedErrorMessage } from "@/lib/api";
import { deleteAccount, isWrongCurrentPasswordError } from "@/lib/auth";
import { useStepUpCode } from "./use-step-up-code";

const ERASED = [
  { icon: IconBubble, text: "Your posts, replies and stories" },
  { icon: IconImage, text: "Your photos and profile details" },
  { icon: IconPerson, text: "Your followers and who you follow" },
];

type DeleteAccountDialogProps = {
  /** Then a code is asked for as well. */
  twoFactorOn: boolean;
  onDownloadFirst: () => void;
  onClose: () => void;
};

/** What it says happens is what the backend does (app/services/erasure.py). */
export function DeleteAccountDialog({
  twoFactorOn,
  onDownloadFirst,
  onClose,
}: DeleteAccountDialogProps) {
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
    try {
      // Sent exactly as typed.
      await deleteAccount(password, stepUp.sent());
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

    // Account gone, cookie cleared by the backend; RequireAuth leads on from here.
    setPassword("");
    expireSession();
  }

  return (
    <Dialog
      title="Delete your account?"
      header={false}
      onClose={onClose}
      dismissible={!submitting}
      initialFocus={passwordRef}
      footer={
        <>
          <Button onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="danger"
            icon={<IconTrash />}
            disabled={submitting}
          >
            {submitting ? "Deleting account…" : "Delete account"}
          </Button>
        </>
      }
    >
      {/* method="post": before JS loads, GET would put the password in the URL. */}
      <form
        id={formId}
        method="post"
        noValidate
        onSubmit={handleSubmit}
        className="flex flex-col gap-5"
      >
        <IconBadge tone="danger" size="md" icon={<IconWarning size={24} />} />
        <div className="flex flex-col gap-2">
          <h2 className="text-title font-bold text-primary">Delete your account?</h2>
          <p className="text-body text-secondary">
            This erases everything for good. You can&apos;t undo it.
          </p>
        </div>

        <ul className="flex flex-col gap-3 rounded-field surface-well p-4">
          {ERASED.map(({ icon: Icon, text }) => (
            <li key={text} className="flex items-center gap-3 text-body text-secondary">
              <Icon className="shrink-0" />
              {text}
            </li>
          ))}
        </ul>

        <ul className="flex flex-col gap-1 text-meta text-muted">
          <li>Replies by others stay, under an empty placeholder without your name.</li>
          <li>Your username becomes available to others right away.</li>
          <li>Copies in backups are deleted when those backups expire.</li>
        </ul>

        <button
          type="button"
          aria-haspopup="dialog"
          onClick={onDownloadFirst}
          disabled={submitting}
          className="flex items-center gap-3 rounded-field bg-accent/16 py-3 pr-3 pl-4 text-left text-ink inset-ring inset-ring-ink/24 focus-ring hover:bg-accent/24 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <IconDownload className="shrink-0" />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-body font-semibold">Download your data first</span>
            <span className="text-meta font-medium text-secondary">
              A ZIP with your profile, posts and pictures
            </span>
          </span>
          <IconChevronRight size={16} className="shrink-0" />
        </button>

        {formError && <Notice tone="error">{formError}</Notice>}
        <PasswordField
          ref={passwordRef}
          label="Enter your password to confirm"
          name="deletePassword"
          value={password}
          error={passwordError}
          onChange={(event) => {
            setPassword(event.target.value);
            setPasswordError(null);
          }}
          autoComplete="current-password"
          required
        />
        {stepUp.shown && <TwoFactorCodeField name="deleteCode" {...stepUp.fieldProps} />}
      </form>
    </Dialog>
  );
}
