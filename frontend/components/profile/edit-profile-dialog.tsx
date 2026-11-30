"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, TextAreaField } from "@/components/ui/field";
import { IconButton } from "@/components/ui/icon-button";
import { IconCamera, IconLock } from "@/components/ui/icons";
import { Notice } from "@/components/ui/notice";
import { isApiError, unexpectedErrorMessage } from "@/lib/api";
import { validateDisplayName } from "@/lib/auth-validation";
import { countCharacters } from "@/lib/posts";
import { BIO_MAX_LENGTH, validateBio } from "@/lib/profile-validation";
import { updateCurrentProfile } from "@/lib/profiles";
import type { UpdateProfileRequest } from "@/lib/profiles";
import type { Profile } from "@/lib/types";
import { ProfilePhotoDialog } from "./profile-photo-dialog";

const TEXT_FIELDS = ["displayName", "bio"] as const;
type TextFieldName = (typeof TEXT_FIELDS)[number];

type Values = Record<TextFieldName, string>;
type FieldErrors = Partial<Record<TextFieldName, string>>;

const API_FIELDS: Record<string, TextFieldName> = {
  display_name: "displayName",
  bio: "bio",
};

function validate(values: Values): FieldErrors {
  const errors: FieldErrors = {};
  const results: Record<TextFieldName, string | null> = {
    displayName: validateDisplayName(values.displayName),
    bio: validateBio(values.bio),
  };
  for (const field of TEXT_FIELDS) {
    const error = results[field];
    if (error) errors[field] = error;
  }
  return errors;
}

/** PATCH changes exactly what it's sent; an emptied bio is sent as null to clear it. */
function changesFrom(profile: Profile, values: Values): UpdateProfileRequest {
  const changes: UpdateProfileRequest = {};
  const displayName = values.displayName.trim();
  const bio = values.bio.trim() || null;
  if (displayName !== profile.displayName) changes.display_name = displayName;
  if (bio !== profile.bio) changes.bio = bio;
  return changes;
}

function fieldErrorsFrom(error: unknown): FieldErrors {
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
  const field = TEXT_FIELDS.find((name) => errors[name]);
  if (!field) return false;
  const control = form.elements.namedItem(field);
  if (control instanceof HTMLElement) control.focus();
  return true;
}

type EditProfileDialogProps = {
  profile: Profile;
  onSaved: (profile: Profile) => void;
  onPhotoChange: (avatarUrl: string | null) => void;
  onClose: () => void;
};

export function EditProfileDialog({
  profile,
  onSaved,
  onPhotoChange,
  onClose,
}: EditProfileDialogProps) {
  const { expireSession } = useAuth();
  const [values, setValues] = useState<Values>({
    displayName: profile.displayName,
    bio: profile.bio ?? "",
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [photoOpen, setPhotoOpen] = useState(false);
  // Already saved: closing doesn't take it back.
  const [photoChange, setPhotoChange] = useState<"saved" | "removed" | null>(null);
  // A ref: `submitting` only changes on the next render, too late for a second submit.
  const inFlight = useRef(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const keepEditingRef = useRef<HTMLButtonElement>(null);
  const focusName = useRef(false);
  const formId = useId();
  const confirmId = useId();

  const hasChanges = Object.keys(changesFrom(profile, values)).length > 0;

  useEffect(() => {
    if (confirming) {
      keepEditingRef.current?.focus();
    } else if (focusName.current) {
      focusName.current = false;
      nameRef.current?.focus();
    }
  }, [confirming]);

  function keepEditing() {
    focusName.current = true;
    setConfirming(false);
  }

  function requestClose() {
    if (confirming) keepEditing();
    else if (hasChanges) setConfirming(true);
    else onClose();
  }

  function textProps(field: TextFieldName) {
    return {
      name: field,
      value: values[field],
      error: errors[field],
      readOnly: submitting,
      onChange: (event: { target: { value: string } }) => {
        setValues((current) => ({ ...current, [field]: event.target.value }));
        setErrors((current) => ({ ...current, [field]: undefined }));
      },
    };
  }

  function handlePhotoSaved(avatarUrl: string | null) {
    onPhotoChange(avatarUrl);
    setPhotoChange(avatarUrl === null ? "removed" : "saved");
    setPhotoOpen(false);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    // event.currentTarget is cleared after an await.
    const form = event.currentTarget;

    const found = validate(values);
    setErrors(found);
    setFormError(null);
    if (focusFirstInvalid(form, found)) return;

    const changes = changesFrom(profile, values);
    if (Object.keys(changes).length === 0) {
      // The backend rejects an empty update.
      onClose();
      return;
    }

    inFlight.current = true;
    setSubmitting(true);
    try {
      onSaved(await updateCurrentProfile(changes));
    } catch (error) {
      if (isApiError(error) && error.kind === "unauthenticated") {
        expireSession();
        return;
      }
      const rejected = fieldErrorsFrom(error);
      setErrors(rejected);
      if (!focusFirstInvalid(form, rejected)) {
        setFormError(
          isApiError(error) && error.kind === "validation"
            ? "Some details were not accepted. Check them and try again."
            : unexpectedErrorMessage(error),
        );
      }
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  return (
    <>
      <Dialog
        title="Edit profile"
        onClose={requestClose}
        dismissible={!submitting}
        initialFocus={nameRef}
        size="form"
        flush={!confirming}
        headerStart={
          <Button variant="ghost" onClick={requestClose} disabled={submitting}>
            {photoChange ? "Close" : "Cancel"}
          </Button>
        }
        headerEnd={
          !confirming && (
            <Button
              type="submit"
              form={formId}
              variant="link"
              disabled={submitting || !hasChanges}
              className="-mr-4"
            >
              {submitting ? "Saving…" : "Save"}
            </Button>
          )
        }
      >
        {confirming && (
          <div role="group" aria-labelledby={confirmId} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <p id={confirmId} className="text-body font-semibold text-primary">
                Discard your changes?
              </p>
              <p className="text-body text-secondary">
                Your name and bio stay as they were.
                {photoChange === "saved" && " Your new photo is already saved."}
                {photoChange === "removed" && " Your photo is already removed."}
              </p>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Button ref={keepEditingRef} onClick={keepEditing}>
                Keep editing
              </Button>
              <Button variant="danger" onClick={onClose}>
                Discard
              </Button>
            </div>
          </div>
        )}

        <div hidden={confirming}>
          <div aria-hidden="true" className="h-24 profile-cover sm:h-40" />
          <div className="-mt-12 flex items-end gap-3 px-5">
            <div className="relative shrink-0 rounded-full bg-tile p-1">
              <Avatar user={profile} size="xl" />
              <IconButton
                label="Change profile photo"
                icon={<IconCamera size={16} />}
                variant="secondary"
                size="sm"
                aria-haspopup="dialog"
                onClick={() => setPhotoOpen(true)}
                disabled={submitting}
                className="absolute right-0 bottom-0 ring-2 ring-tile"
              />
            </div>
            <p role="status" className="pb-2 text-meta font-medium text-secondary">
              {!photoOpen && photoChange && `Photo ${photoChange}.`}
            </p>
          </div>

          <form
            id={formId}
            method="post"
            noValidate
            onSubmit={handleSubmit}
            aria-label="Edit profile"
            className="flex flex-col gap-4 px-5 pt-4 pb-5"
          >
            {formError && <Notice tone="error">{formError}</Notice>}
            <div className="grid items-start gap-x-3 gap-y-4 sm:grid-cols-2">
              <Field
                ref={nameRef}
                label="Display name"
                autoComplete="name"
                required
                {...textProps("displayName")}
              />
              <Field
                label="Username"
                prefix="@"
                value={profile.username}
                readOnly
                hint="Your username can't be changed."
              />
            </div>
            <TextAreaField
              label="Bio"
              rows={3}
              counter={`${countCharacters(values.bio.trim())}/${BIO_MAX_LENGTH}`}
              {...textProps("bio")}
            />
            <p className="flex items-center gap-2 text-meta font-medium text-muted">
              <IconLock size={16} className="shrink-0" />
              Your email is never shown on your profile.
            </p>
          </form>
        </div>
      </Dialog>

      {/* Beside it, not inside: its keys must not reach the dialog below. */}
      {photoOpen && (
        <ProfilePhotoDialog
          profile={profile}
          onSaved={handlePhotoSaved}
          onClose={() => setPhotoOpen(false)}
        />
      )}
    </>
  );
}
