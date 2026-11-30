"use client";

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { copyToClipboard, profileUrl } from "@/components/posts/links";
import { Avatar } from "@/components/ui/avatar";
import { Card } from "@/components/ui/card";
import { IconButton } from "@/components/ui/icon-button";
import { IconCalendar, IconShare } from "@/components/ui/icons";
import { formatCount, formatMonth } from "@/lib/format";
import type { Profile } from "@/lib/types";

const STATUS_MS = 4000;

type ProfileHeaderProps = {
  profile: Profile;
  /** Before Share, e.g. a follow button. */
  action?: ReactNode;
};

export function ProfileHeader({ profile, action }: ProfileHeaderProps) {
  const [status, setStatus] = useState("");

  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => setStatus(""), STATUS_MS);
    return () => clearTimeout(timer);
  }, [status]);

  async function share() {
    setStatus(
      (await copyToClipboard(profileUrl(profile.username)))
        ? "Link copied."
        : "Couldn't copy the link: this browser didn't allow it.",
    );
  }

  return (
    <Card as="section" aria-label="Profile details" className="relative overflow-clip">
      <div aria-hidden="true" className="h-24 profile-cover" />
      <span className="absolute top-12 left-4 inline-flex rounded-full bg-tile p-1 shadow-[0_8px_24px] shadow-black/40">
        <Avatar user={profile} size="profile" />
      </span>

      <div className="flex flex-col gap-4 px-4 pt-3 pb-5">
        <div className="flex min-h-12 flex-col items-end pl-28">
          <div className="flex items-start justify-end gap-2">
            {action}
            <IconButton
              label="Copy profile link"
              icon={<IconShare />}
              variant="secondary"
              onClick={share}
            />
          </div>
          <p
            role="status"
            className="text-right text-meta font-medium text-secondary not-empty:pt-2"
          >
            {status}
          </p>
        </div>

        <div className="flex flex-col gap-1">
          <h2 className="text-display font-bold text-primary wrap-break-word">
            {profile.displayName}
          </h2>
          <p className="text-body text-muted wrap-break-word">@{profile.username}</p>
        </div>

        {profile.bio && (
          // User-written: only ever rendered as text.
          <p className="text-body whitespace-pre-wrap text-primary wrap-break-word">
            {profile.bio}
          </p>
        )}

        <p className="flex items-center gap-2 text-meta font-medium text-muted">
          <IconCalendar size={16} />
          <span>
            Joined <time dateTime={profile.createdAt}>{formatMonth(profile.createdAt)}</time>
          </span>
        </p>

        <p className="flex flex-wrap gap-x-2 text-body text-muted">
          <Count
            value={profile.followersCount}
            label={profile.followersCount === 1 ? "follower" : "followers"}
          />
          <span aria-hidden="true">·</span>
          <Count value={profile.followingCount} label="following" />
        </p>
      </div>
    </Card>
  );
}

function Count({ value, label }: { value: number; label: string }) {
  return (
    <span>
      <span className="font-semibold text-primary tabular-nums">{formatCount(value)}</span> {label}
    </span>
  );
}
