"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { IconPencil } from "@/components/ui/icons";
import { isApiError, unexpectedErrorMessage } from "@/lib/api";
import { getCurrentProfile } from "@/lib/profiles";
import type { Profile } from "@/lib/types";
import { EditProfileDialog } from "./edit-profile-dialog";
import { ProfileHeader } from "./profile-header";
import { ProfilePosts } from "./profile-posts";
import { ProfileSkeleton } from "./profile-skeleton";

type State =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; profile: Profile };

export function OwnProfile() {
  const { updateUser, expireSession } = useAuth();
  const [state, setState] = useState<State>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [editing, setEditing] = useState(false);
  const [announcement, setAnnouncement] = useState("");

  useEffect(() => {
    // Set by the cleanup, so a stale request can't change the state.
    let ignore = false;

    getCurrentProfile().then(
      (profile) => {
        if (!ignore) setState({ status: "ready", profile });
      },
      (error: unknown) => {
        if (ignore) return;
        if (isApiError(error) && error.kind === "unauthenticated") {
          expireSession();
          return;
        }
        setState({ status: "error", message: unexpectedErrorMessage(error) });
      },
    );

    return () => {
      ignore = true;
    };
  }, [attempt, expireSession]);

  function retry() {
    setState({ status: "loading" });
    setAttempt((current) => current + 1);
  }

  function handleSaved(profile: Profile) {
    // The response is the saved profile, so nothing needs fetching again.
    setState({ status: "ready", profile });
    setEditing(false);
    setAnnouncement("Profile updated.");
    // The sidebar and the composer show the same name and picture.
    updateUser({
      displayName: profile.displayName,
      avatarUrl: profile.avatarUrl,
    });
  }

  /** Saved on its own, whatever becomes of the text being edited. */
  function handlePhotoChange(avatarUrl: string | null) {
    setState((current) =>
      current.status === "ready"
        ? { ...current, profile: { ...current.profile, avatarUrl } }
        : current,
    );
    updateUser({ avatarUrl });
  }

  if (state.status === "loading") {
    return <ProfileSkeleton />;
  }

  if (state.status === "error") {
    return (
      <Card role="alert">
        <EmptyState
          title="Couldn't load your profile"
          description={state.message}
          action={
            <Button variant="primary" onClick={retry}>
              Try again
            </Button>
          }
        />
      </Card>
    );
  }

  return (
    <>
      <Card surface="shell">
        <ProfileHeader
          profile={state.profile}
          action={
            <Button
              icon={<IconPencil size={16} />}
              aria-haspopup="dialog"
              onClick={() => {
                setAnnouncement("");
                setEditing(true);
              }}
            >
              Edit profile
            </Button>
          }
        />
        <ProfilePosts
          username={state.profile.username}
          displayName={state.profile.displayName}
        />
      </Card>
      <p role="status" className="sr-only">
        {announcement}
      </p>
      {editing && (
        <EditProfileDialog
          profile={state.profile}
          onSaved={handleSaved}
          onPhotoChange={handlePhotoChange}
          onClose={() => setEditing(false)}
        />
      )}
    </>
  );
}
