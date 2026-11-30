"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { IconShieldCheck } from "@/components/ui/icons";
import { Notice } from "@/components/ui/notice";
import { PhotoInput } from "@/components/ui/photo-input";
import { isApiError, unexpectedErrorMessage } from "@/lib/api";
import { CanvasBlockedError, cropPicture, initialCrop } from "@/lib/crop";
import type { Crop, Size } from "@/lib/crop";
import { validatePictureFile } from "@/lib/profile-validation";
import { removeCurrentAvatar, setCurrentAvatar } from "@/lib/profiles";
import type { Profile } from "@/lib/types";
import { PhotoCrop } from "./photo-crop";

type Choice = { file: File; previewUrl: string };
type Picture = { size: Size; crop: Crop };

function pictureErrorFrom(error: unknown): string | null {
  if (!isApiError(error)) return null;
  if (error.status === 413) return "The file is too large.";
  if (error.kind === "forbidden") {
    return "Verify your email address before adding a picture.";
  }
  // Not a picture it can read; its own words.
  if (error.kind === "validation") return error.fieldErrors.image ?? error.message;
  return null;
}

type ProfilePhotoDialogProps = {
  profile: Profile;
  /** The photo is saved or removed on the server by then. */
  onSaved: (avatarUrl: string | null) => void;
  onClose: () => void;
};

/** Saves on its own, apart from the rest of the profile. */
export function ProfilePhotoDialog({ profile, onSaved, onClose }: ProfilePhotoDialogProps) {
  const { expireSession } = useAuth();
  const [choice, setChoice] = useState<Choice | null>(null);
  const [picture, setPicture] = useState<Picture | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [pictureError, setPictureError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // A ref: `submitting` only changes on the next render, too late for a second click.
  const inFlight = useRef(false);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  // Disabled or replaced meanwhile; takes focus once it can.
  const focusPhotoNext = useRef(false);
  const messageId = useId();
  const confirmId = useId();

  // Given back when replaced, saved or closed.
  const previewUrl = choice?.previewUrl ?? null;
  useEffect(() => {
    if (!previewUrl) return;
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  useEffect(() => {
    if (confirming) keepRef.current?.focus();
  }, [confirming]);

  useEffect(() => {
    if (submitting || confirming || !focusPhotoNext.current) return;
    focusPhotoNext.current = false;
    photoInputRef.current?.focus();
  }, [submitting, confirming, choice]);

  function choose(file: File) {
    const problem = validatePictureFile(file);
    setPictureError(problem);
    setFormError(null);
    if (problem) return;
    // Choosing moves on to the crop, where the input is another one.
    focusPhotoNext.current = true;
    setPicture(null);
    setChoice({ file, previewUrl: URL.createObjectURL(file) });
  }

  function handleUnreadable() {
    focusPhotoNext.current = true;
    setChoice(null);
    setPicture(null);
    setPictureError("This file isn't a picture that can be read.");
  }

  function keepPhoto() {
    focusPhotoNext.current = true;
    setConfirming(false);
    setFormError(null);
  }

  async function send(request: () => Promise<Profile>, errorFor: (error: unknown) => string | null) {
    if (inFlight.current) return;
    inFlight.current = true;
    setSubmitting(true);
    setPictureError(null);
    setFormError(null);
    try {
      onSaved((await request()).avatarUrl);
    } catch (error) {
      if (isApiError(error) && error.kind === "unauthenticated") {
        expireSession();
        return;
      }
      const message = errorFor(error);
      if (error instanceof CanvasBlockedError) {
        setFormError(
          "This browser's privacy settings block cropping. Allow canvas for this site, or use another browser.",
        );
      } else if (message) {
        focusPhotoNext.current = true;
        setPictureError(message);
      } else {
        setFormError(unexpectedErrorMessage(error));
      }
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  function save() {
    const image = imageRef.current;
    if (!choice || !picture || !image) return;
    send(
      async () => setCurrentAvatar(await cropPicture(image, picture.crop, choice.file.type)),
      pictureErrorFrom,
    );
  }

  const formErrorNotice = formError && <Notice tone="error">{formError}</Notice>;
  const pictureMessage = pictureError && (
    <p id={messageId} role="alert" className="text-meta font-medium text-danger">
      {pictureError}
    </p>
  );

  if (confirming) {
    return (
      <Dialog
        title="Profile photo"
        onClose={keepPhoto}
        dismissible={!submitting}
        initialFocus={photoInputRef}
      >
        <div role="group" aria-labelledby={confirmId} className="flex flex-col gap-4">
          {formErrorNotice}
          <div className="flex flex-col gap-1">
            <p id={confirmId} className="text-body font-semibold text-primary">
              Remove your photo?
            </p>
            <p className="text-body text-secondary">
              Your initials are shown instead. This can&apos;t be undone.
            </p>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button ref={keepRef} onClick={keepPhoto} disabled={submitting}>
              Keep photo
            </Button>
            <Button
              variant="danger"
              onClick={() => send(removeCurrentAvatar, () => null)}
              disabled={submitting}
            >
              {submitting ? "Removing…" : "Remove"}
            </Button>
          </div>
        </div>
      </Dialog>
    );
  }

  if (!choice) {
    return (
      <Dialog
        title="Profile photo"
        onClose={onClose}
        initialFocus={photoInputRef}
        footer={
          profile.avatarUrl !== null && (
            <Button
              variant="danger-ghost"
              onClick={() => {
                setPictureError(null);
                setConfirming(true);
              }}
              className="mr-auto -ml-2"
            >
              Remove photo
            </Button>
          )
        }
      >
        <div className="flex flex-col items-center gap-4 py-6 text-center">
          <Avatar user={profile} size="xl" />
          <PhotoInput
            label="Choose photo"
            inputRef={photoInputRef}
            onFile={choose}
            invalid={pictureError !== null}
            describedBy={messageId}
          />
          {pictureMessage || (
            <p id={messageId} className="text-meta font-medium text-muted">
              JPG, PNG or WebP, up to 10 MB
            </p>
          )}
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog
      title="Profile photo"
      onClose={onClose}
      dismissible={!submitting}
      // The same as the first step's, so the dialog isn't opened again.
      initialFocus={photoInputRef}
      footer={
        <>
          <div className="mr-auto -ml-2">
            <PhotoInput
              label="Choose another"
              inputRef={photoInputRef}
              onFile={choose}
              variant="ghost"
              disabled={submitting}
              invalid={pictureError !== null}
              describedBy={pictureError ? messageId : undefined}
            />
          </div>
          <Button variant="primary" onClick={save} disabled={submitting || !picture}>
            {submitting ? "Saving…" : "Save"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        {formErrorNotice}
        {pictureMessage}
        <PhotoCrop
          src={choice.previewUrl}
          imageRef={imageRef}
          picture={picture}
          onLoad={(size) => setPicture({ size, crop: initialCrop(size) })}
          onUnreadable={handleUnreadable}
          onChange={(change) =>
            setPicture(
              (current) => current && { ...current, crop: change(current.size, current.crop) },
            )
          }
          disabled={submitting}
        />
        <p className="flex items-center gap-2 text-meta font-medium text-muted">
          <IconShieldCheck size={16} className="shrink-0 text-success" />
          Drag to reposition. We remove location and camera details when you save.
        </p>
      </div>
    </Dialog>
  );
}
