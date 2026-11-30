"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog } from "@/components/ui/dialog";
import { IconBadge } from "@/components/ui/icon-badge";
import { IconCopy, IconDownload, IconInfo, IconShieldCheck } from "@/components/ui/icons";
import { saveFile } from "@/lib/save-file";
import { useCopy } from "./use-copy";

export const RECOVERY_CODES_FILENAME = "hopsnop-recovery-codes.txt";

type RecoveryCodesDialogProps = {
  codes: string[];
  /** A new set for an account that had two-factor login on already. */
  replaced: boolean;
  /** The codes go with this dialog; the backend keeps only their hashes. */
  onClose: () => void;
};

export function RecoveryCodesDialog({ codes, replaced, onClose }: RecoveryCodesDialogProps) {
  const auth = useAuth();
  const { copy, status } = useCopy(codes.join("\n"));
  const [saved, setSaved] = useState(false);
  const [savedError, setSavedError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const savedRef = useRef<HTMLInputElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const focusSaved = useRef(false);
  const formId = useId();
  const confirmId = useId();

  useEffect(() => {
    if (confirming) {
      backRef.current?.focus();
    } else if (focusSaved.current) {
      focusSaved.current = false;
      savedRef.current?.focus();
    }
  }, [confirming]);

  function goBack() {
    focusSaved.current = true;
    setConfirming(false);
  }

  function requestClose() {
    if (confirming) goBack();
    else if (saved) onClose();
    else setConfirming(true);
  }

  function download() {
    const text = [
      auth.status === "authenticated"
        ? `Hopsnop recovery codes for @${auth.user.username}`
        : "Hopsnop recovery codes",
      "",
      "Each code works once, in place of a code from your authenticator app.",
      "",
      ...codes,
      "",
    ].join("\n");
    // Made here and saved straight to disk; nothing is sent anywhere.
    saveFile(new Blob([text], { type: "text/plain;charset=utf-8" }), RECOVERY_CODES_FILENAME);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!saved) {
      setSavedError("Confirm that you've saved your recovery codes.");
      savedRef.current?.focus();
      return;
    }
    onClose();
  }

  return (
    <Dialog
      title="Recovery codes"
      onClose={requestClose}
      size="form"
      // No Cancel: the codes are already in use.
      headerStart={false}
      headerEnd={!replaced && "Step 3 of 3"}
      footer={
        !confirming && (
          <Button type="submit" form={formId} variant="primary">
            Done
          </Button>
        )
      }
    >
      {confirming && (
        <div role="group" aria-labelledby={confirmId} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <p id={confirmId} className="text-body font-semibold text-primary">
              Close without saving your codes?
            </p>
            <p className="text-body text-secondary">
              They won&apos;t be shown again. You can replace them later with a code from your app.
            </p>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button ref={backRef} onClick={goBack}>
              Go back
            </Button>
            <Button variant="danger" onClick={onClose}>
              Close anyway
            </Button>
          </div>
        </div>
      )}

      <form
        id={formId}
        hidden={confirming}
        noValidate
        onSubmit={handleSubmit}
        className="flex flex-col gap-5"
      >
        <div className="flex items-center gap-4">
          <IconBadge tone="success" size="md" icon={<IconShieldCheck size={24} />} />
          <div className="flex min-w-0 flex-col gap-1">
            <p className="text-body font-semibold text-primary">
              {replaced ? "Your recovery codes are replaced" : "Two-factor login is on"}
            </p>
            <p className="text-body text-secondary">
              {replaced && "The old ones no longer work. "}
              If you lose your phone, each code below works once, in place of a code from your app.
            </p>
          </div>
        </div>

        {/* translate="no": page translation would send them to a third party. */}
        <div className="rounded-field surface-well p-4">
          <ol
            translate="no"
            aria-label="Recovery codes"
            className="-mb-2 font-mono font-medium sm:columns-2 sm:gap-4"
          >
            {codes.map((code, index) => (
              <li key={index} className="flex break-inside-avoid items-center gap-3 pb-2">
                <span aria-hidden="true" className="text-meta text-muted">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <span className="text-body whitespace-nowrap text-primary">{code}</span>
              </li>
            ))}
          </ol>
        </div>

        <div className="flex flex-col gap-2">
          <div className="grid gap-2 sm:grid-cols-2">
            <Button icon={<IconCopy />} onClick={copy}>
              Copy all
            </Button>
            <Button icon={<IconDownload />} onClick={download}>
              Download .txt
            </Button>
          </div>
          <p role="status" className="text-meta font-medium text-secondary">
            {status}
          </p>
        </div>

        <Checkbox
          ref={savedRef}
          label="I saved these codes somewhere safe"
          checked={saved}
          error={savedError}
          onChange={(event) => {
            setSaved(event.target.checked);
            setSavedError(null);
          }}
        />
        <p className="flex items-center gap-2 text-meta font-medium text-muted">
          <IconInfo size={16} className="shrink-0" />
          We&apos;ll only show these once.
        </p>
      </form>
    </Dialog>
  );
}
