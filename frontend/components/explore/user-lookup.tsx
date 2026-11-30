"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import Link from "next/link";
import { useAuth } from "@/components/auth/auth-provider";
import { profileHref } from "@/components/posts/links";
import { FollowButton } from "@/components/profile/follow-button";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/field";
import { IconSearch } from "@/components/ui/icons";
import { unexpectedErrorMessage } from "@/lib/api";
import { isUsername } from "@/lib/auth-validation";
import { getPublicProfile } from "@/lib/profiles";
import type { PublicProfile } from "@/lib/types";
import { SearchTips } from "./search-tips";

const LOOKUP_DELAY_MS = 400;

type Lookup =
  | { status: "idle" }
  | { status: "loading"; username: string }
  | { status: "found"; profile: PublicProfile }
  | { status: "missing"; username: string }
  | { status: "error"; username: string; message: string };

type Query =
  | { username: string }
  | { username: null; problem: string | null };

/** Backend rules (app/schemas/auth.py): ignores case, spaces; a leading @ is fine. */
function queryFrom(text: string, { submitted }: { submitted: boolean }): Query {
  const value = text.trim().replace(/^@/, "");
  if (value === "") return { username: null, problem: null };
  if (/[^A-Za-z0-9_]/.test(value)) {
    return {
      username: null,
      problem:
        "Usernames have only letters, numbers and underscores. Searching by name isn't available yet.",
    };
  }
  if (value.length > 30) {
    return { username: null, problem: "Usernames have at most 30 characters." };
  }
  if (!isUsername(value)) {
    // Too short for any account; only said on submit.
    return {
      username: null,
      problem: submitted ? "Usernames have at least 3 characters." : null,
    };
  }
  return { username: value.toLowerCase() };
}

/** The backend has no search: this looks up exact usernames only. */
export function UserLookup() {
  const auth = useAuth();
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [lookup, setLookup] = useState<Lookup>({ status: "idle" });
  const [announcement, setAnnouncement] = useState("");
  // An answer is shown only if nothing was started or typed after its lookup.
  const latest = useRef(0);
  const current = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  async function lookUp(username: string) {
    clearTimeout(timer.current);
    const lookupId = ++latest.current;
    current.current = username;
    setLookup({ status: "loading", username });
    setAnnouncement("");

    try {
      const profile = await getPublicProfile(username);
      if (lookupId !== latest.current) return;
      if (profile) {
        setLookup({ status: "found", profile });
        setAnnouncement(`Found ${profile.displayName}, @${profile.username}.`);
      } else {
        setLookup({ status: "missing", username });
        setAnnouncement(`No account is called @${username}.`);
      }
    } catch (error) {
      if (lookupId !== latest.current) return;
      // Not an answer for this username, so it may be asked for again.
      current.current = null;
      setLookup({ status: "error", username, message: unexpectedErrorMessage(error) });
    }
  }

  function handleChange(value: string) {
    setText(value);
    clearTimeout(timer.current);
    const query = queryFrom(value, { submitted: false });

    if (query.username === null) {
      // Whatever was on its way doesn't answer what's there now.
      latest.current++;
      current.current = null;
      setProblem(query.problem);
      setLookup({ status: "idle" });
      setAnnouncement("");
      return;
    }

    setProblem(null);
    // E.g. only the case or a space changed.
    if (query.username === current.current) return;

    latest.current++;
    current.current = null;
    setLookup({ status: "loading", username: query.username });
    setAnnouncement("");
    const { username } = query;
    timer.current = setTimeout(() => lookUp(username), LOOKUP_DELAY_MS);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = queryFrom(text, { submitted: true });
    if (query.username === null) {
      setProblem(query.problem);
      return;
    }
    if (query.username !== current.current) lookUp(query.username);
  }

  function handleFollowChange(id: string, followedByViewer: boolean) {
    setLookup((current) =>
      // Another account may have been looked up since.
      current.status === "found" && current.profile.id === id
        ? { ...current, profile: { ...current.profile, followedByViewer } }
        : current,
    );
  }

  let result: ReactNode = null;
  if (lookup.status === "loading") {
    result = <LookupSkeleton />;
  } else if (lookup.status === "found") {
    const { profile } = lookup;
    const isViewer = auth.status === "authenticated" && auth.user.id === profile.id;
    result = (
      <AccountCard
        profile={profile}
        isViewer={isViewer}
        onFollowChange={(following) => handleFollowChange(profile.id, following)}
      />
    );
  } else if (lookup.status === "missing") {
    result = (
      <Card>
        <EmptyState
          title={`No account is called @${lookup.username}`}
          description="Check the spelling. The whole username is needed, not just the start of it."
        />
      </Card>
    );
  } else if (lookup.status === "error") {
    const { username, message } = lookup;
    result = (
      <Card role="alert">
        <EmptyState
          title={`Couldn't look up @${username}`}
          description={message}
          action={
            <Button variant="primary" onClick={() => lookUp(username)}>
              Try again
            </Button>
          }
        />
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <form role="search" aria-label="Find people" noValidate onSubmit={handleSubmit}>
        <Field
          label="Username"
          labelHidden
          appearance="pill"
          prefix={<IconSearch />}
          type="search"
          name="username"
          placeholder="Search by exact username"
          value={text}
          onChange={(event) => handleChange(event.target.value)}
          error={problem}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
        />
      </form>

      <div aria-busy={lookup.status === "loading"}>
        {result ? (
          <Card surface="shell">{result}</Card>
        ) : (
          // From 1100px the panel on the right says it.
          <Card className="wide:hidden">
            <SearchTips />
          </Card>
        )}
      </div>
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}

type AccountCardProps = {
  profile: PublicProfile;
  isViewer: boolean;
  onFollowChange: (following: boolean) => void;
};

function AccountCard({ profile, isViewer, onFollowChange }: AccountCardProps) {
  const href = profileHref(profile.username);

  return (
    <Card className="flex gap-3 p-4">
      {/* Pointer only: keyboard and screen readers reach the profile by name. */}
      <Link
        href={href}
        tabIndex={-1}
        aria-hidden="true"
        className="shrink-0 self-start rounded-full"
      >
        <Avatar user={profile} size="post" />
      </Link>

      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex items-start justify-between gap-3">
          <Link href={href} className="group flex min-w-0 flex-col">
            <span className="truncate text-control font-semibold text-primary group-hover:underline">
              {profile.displayName}
            </span>
            <span className="truncate text-meta text-muted">@{profile.username}</span>
          </Link>
          {isViewer ? (
            <span className="shrink-0 rounded-full bg-ink/12 px-2 py-1 text-meta font-semibold text-ink">
              You
            </span>
          ) : (
            <FollowButton
              username={profile.username}
              following={profile.followedByViewer}
              onChange={onFollowChange}
            />
          )}
        </div>

        {profile.bio && (
          // User-written: only ever rendered as text.
          <p className="text-body whitespace-pre-wrap text-secondary wrap-break-word">
            {profile.bio}
          </p>
        )}
      </div>
    </Card>
  );
}

function LookupSkeleton() {
  return (
    <Card aria-hidden="true" className="flex gap-3 p-4 motion-safe:animate-pulse">
      <div className="size-12 shrink-0 rounded-full bg-edge/6" />
      <div className="flex flex-1 flex-col gap-3 pt-2">
        <div className="h-3 w-1/3 rounded-full bg-edge/6" />
        <div className="h-3 w-1/4 rounded-full bg-edge/6" />
      </div>
    </Card>
  );
}
