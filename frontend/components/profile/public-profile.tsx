"use client";

import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { IconPencil } from "@/components/ui/icons";
import { unexpectedErrorMessage } from "@/lib/api";
import { getPublicProfile } from "@/lib/profiles";
import type { PublicProfile as PublicProfileData } from "@/lib/types";
import { FollowButton } from "./follow-button";
import { ProfileHeader } from "./profile-header";
import { ProfilePosts } from "./profile-posts";
import { ProfileSkeleton } from "./profile-skeleton";

type State =
  | { status: "loading" }
  | { status: "not_found" }
  | { status: "error"; message: string }
  | { status: "ready"; profile: PublicProfileData };

export function PublicProfile({ username }: { username: string }) {
  const auth = useAuth();
  const [state, setState] = useState<State>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const latestFollowChange = useRef(0);

  useEffect(() => {
    let ignore = false;

    getPublicProfile(username).then(
      (profile) => {
        if (ignore) return;
        setState(
          profile ? { status: "ready", profile } : { status: "not_found" },
        );
      },
      (error: unknown) => {
        if (ignore) return;
        setState({ status: "error", message: unexpectedErrorMessage(error) });
      },
    );

    return () => {
      ignore = true;
    };
  }, [username, attempt]);

  function retry() {
    setState({ status: "loading" });
    setAttempt((current) => current + 1);
  }

  async function handleFollowChange(followedByViewer: boolean) {
    const change = ++latestFollowChange.current;
    setState((current) =>
      current.status === "ready"
        ? { ...current, profile: { ...current.profile, followedByViewer } }
        : current,
    );
    try {
      const profile = await getPublicProfile(username);
      if (!profile || latestFollowChange.current !== change) return;
      setState((current) =>
        current.status === "ready" ? { status: "ready", profile } : current,
      );
    } catch (error) {
      console.warn("Could not refresh the profile after a follow change.", error);
    }
  }

  if (state.status === "loading") {
    return <ProfileSkeleton />;
  }

  if (state.status === "not_found") {
    return (
      <Card>
        <EmptyState
          title="Profile not found"
          description="This account doesn't exist or isn't available."
        />
      </Card>
    );
  }

  if (state.status === "error") {
    return (
      <Card role="alert">
        <EmptyState
          title="Couldn't load this profile"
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

  const { profile } = state;
  const isOwnProfile =
    auth.status === "authenticated" && auth.user.id === profile.id;

  return (
    <Card surface="shell">
      <ProfileHeader
        profile={profile}
        action={
          isOwnProfile ? (
            <ButtonLink href="/profile" icon={<IconPencil size={16} />}>
              Edit profile
            </ButtonLink>
          ) : (
            auth.status === "authenticated" && (
              <FollowButton
                username={profile.username}
                following={profile.followedByViewer}
                onChange={handleFollowChange}
              />
            )
          )
        }
      />
      <ProfilePosts
        username={profile.username}
        displayName={profile.displayName}
      />
    </Card>
  );
}
